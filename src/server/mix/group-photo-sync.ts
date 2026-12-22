"use server";

import { db } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { logServerError } from "@/lib/log-error";
import { logActivity } from "@/lib/activity-log";
import { rateLimit } from "@/lib/rate-limit";
import { claimMixGeneratorIfFree } from "@/server/mix/mix-generator-claim";
import {
  isMixGameKey,
  mixGameFromKey,
  MIX_GAMES,
  MIX_USER_QUEUE_FIELD,
  MIX_QUEUE_FLAGS_SELECT,
  isInGameQueue,
  type MixGameKey,
} from "@/lib/mix-games";
import { matchDetectedNames, nameSimilarity, normalizeName, splitPastedNames } from "@/lib/group-photo-matching";
import { ocrLineCandidates, ocrNicknameFromLine } from "@/lib/ocr-names";
import {
  GROUP_PHOTO_MAX_BYTES,
  isAcceptedGroupPhotoType,
  readPlayerNamesFromPhoto,
} from "@/lib/group-photo-vision";

/**
 * Photo du groupe -> file du mix à jour, en une étape :
 * - les inscrits reconnus sur la photo sont mis dans la file ;
 * - les pseudos non inscrits y entrent comme invités ;
 * - ceux qui étaient dans la file mais ne sont plus sur la photo en sortent.
 *
 * Rien n'est généré ici : l'admin vérifie ensuite la file sur la page
 * Équipes (ajoute / retire à la main si besoin) puis clique sur Générer.
 */

const MAX_NAMES = 60;
const MAX_PHOTO_ANALYSES = 20;
const PHOTO_ANALYSIS_WINDOW_MS = 10 * 60 * 1000;

export type GroupSyncResult =
  | {
      ok: true;
      source: "photo" | "text";
      /** Taille de la file après la mise à jour. */
      total: number;
      /** Inscrits entrés dans la file. */
      added: string[];
      /** Sortis de la file (inscrits et invités absents de la photo). */
      removed: string[];
      /** Invités entrés dans la file (créés ou déjà connus). */
      guests: string[];
      /** Reconnaissances approximatives à vérifier : pseudo lu -> joueur choisi. */
      toCheck: { raw: string; name: string }[];
      /** Rocket League : pseudos non inscrits, à ajouter en invités avec leur rang. */
      needRank: string[];
      /** Un autre admin est désigné générateur : c'est lui qui lancera la génération. */
      generatorNote: string | null;
    }
  | { ok: false; message: string };

const PHOTO_ERROR_MESSAGES = {
  not_configured:
    "La lecture de photo n’est pas encore activée sur le site (clé ANTHROPIC_API_KEY manquante). Colle la liste des pseudos à la place.",
  not_a_list: "Aucune liste de joueurs trouvée sur cette photo. Cadre bien l’écran du groupe et réessaie.",
  unreadable: "Photo illisible. Reprends-la de plus près, sans reflet, ou colle la liste des pseudos.",
  api_error: "La lecture de la photo a échoué (service indisponible). Réessaie ou colle la liste des pseudos.",
} as const;

async function requireMixManager() {
  const admin = await requireAdmin("mix");
  if (!admin) return null;
  if (!hasAdminPermission(admin.role, admin.adminPermissions, "mix.manage")) return null;
  return admin;
}

async function readNames(
  adminId: string,
  formData: FormData,
): Promise<{ ok: true; names: string[]; source: "photo" | "text" } | { ok: false; message: string }> {
  const photo = formData.get("photo");
  const pastedText = String(formData.get("names") ?? "").trim();

  if (photo instanceof File && photo.size > 0) {
    if (!isAcceptedGroupPhotoType(photo.type)) {
      return { ok: false, message: "Format non pris en charge : envoie une photo JPEG, PNG ou WebP." };
    }
    if (photo.size > GROUP_PHOTO_MAX_BYTES) return { ok: false, message: "Photo trop lourde (5 Mo maximum)." };
    if (!rateLimit(`group-photo:${adminId}`, MAX_PHOTO_ANALYSES, PHOTO_ANALYSIS_WINDOW_MS)) {
      return { ok: false, message: "Trop de photos envoyées d’affilée. Réessaie dans quelques minutes." };
    }
    const result = await readPlayerNamesFromPhoto({
      data: Buffer.from(await photo.arrayBuffer()),
      mediaType: photo.type,
    });
    if (!result.ok) return { ok: false, message: PHOTO_ERROR_MESSAGES[result.reason] };
    return { ok: true, names: result.names, source: "photo" };
  }

  if (pastedText) return { ok: true, names: splitPastedNames(pastedText), source: "text" };
  return { ok: false, message: "Prends une photo du groupe ou colle la liste des pseudos." };
}

async function loadMatchables(game: MixGameKey) {
  return Promise.all([
    db.user.findMany({
      where: { status: "ACTIVE", registrationStatus: "APPROVED" },
      select: {
        id: true,
        displayName: true,
        username: true,
        warzoneUsername: true,
        activisionId: true,
        discordUsername: true,
        ...MIX_QUEUE_FLAGS_SELECT,
      },
    }),
    db.tempPlayer.findMany({
      where: { game },
      select: { id: true, nickname: true, isAvailableForMix: true },
      orderBy: { updatedAt: "desc" },
      take: 500,
    }),
  ]);
}

/** Sélection validée par l'admin après la lecture gratuite (voir previewGroupNames). */
type GroupSelection = { playerIds: string[]; guestIds: string[]; newGuests: string[] };

function parseSelection(raw: FormDataEntryValue | null): GroupSelection | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof GroupSelection, unknown>>;
    const strings = (list: unknown, max: number) =>
      Array.isArray(list)
        ? list.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 60).slice(0, max)
        : [];
    return {
      playerIds: strings(value.playerIds, 200),
      guestIds: strings(value.guestIds, 200),
      newGuests: strings(value.newGuests, MAX_NAMES),
    };
  } catch {
    return null;
  }
}

export type GroupPreview =
  | {
      ok: true;
      /** Inscrits reconnus sur la photo (read = texte lu, sure = lecture exacte). */
      players: { id: string; name: string; read: string; sure: boolean }[];
      /** Invités déjà connus pour ce jeu, reconnus sur la photo. */
      guests: { id: string; nickname: string }[];
      /** Texte qui ressemble à un pseudo mais ne correspond à personne. */
      unknown: string[];
      /** Dans la file actuelle mais pas lus sur la photo (sortiront sauf si l'admin les garde). */
      absent: { kind: "player" | "guest"; id: string; name: string }[];
    }
  | { ok: false; message: string };

const MAX_OCR_LINES = 300;
const OCR_GUEST_MIN_CONFIDENCE = 55;

/**
 * Lecture gratuite (OCR dans le navigateur) : le texte lu est bruité, donc
 * rien n'est appliqué ici. On renvoie un aperçu (reconnus, inconnus,
 * absents) que l'admin coche / décoche avant de mettre la file à jour.
 */
export async function previewGroupNames(
  rawGame: string,
  rawLines: { text: string; confidence: number }[],
): Promise<GroupPreview> {
  const admin = await requireMixManager();
  if (!admin) return { ok: false, message: "Tu n’as pas les droits pour gérer les mix." };
  if (!isMixGameKey(rawGame)) return { ok: false, message: "Jeu inconnu." };
  const game: MixGameKey = rawGame;

  if (!rateLimit(`group-photo:${admin.id}`, MAX_PHOTO_ANALYSES, PHOTO_ANALYSIS_WINDOW_MS)) {
    return { ok: false, message: "Trop de photos envoyées d’affilée. Réessaie dans quelques minutes." };
  }

  const lines = (Array.isArray(rawLines) ? rawLines : [])
    .filter((line) => line && typeof line.text === "string")
    .slice(0, MAX_OCR_LINES)
    .map((line) => ({
      text: line.text.slice(0, 120),
      confidence: typeof line.confidence === "number" ? line.confidence : 0,
      candidates: ocrLineCandidates(line.text.slice(0, 120)),
    }));

  try {
    const [users, knownGuests] = await loadMatchables(game);

    const allCandidates = [...new Set(lines.flatMap((line) => line.candidates))];
    const matchByKey = new Map<string, ReturnType<typeof matchDetectedNames>[number]>();
    for (const match of matchDetectedNames(allCandidates, users, knownGuests)) {
      matchByKey.set(normalizeName(match.raw), match);
    }

    const userById = new Map(users.map((u) => [u.id, u]));
    const guestById = new Map(knownGuests.map((g) => [g.id, g]));
    const players = new Map<string, { id: string; name: string; read: string; sure: boolean }>();
    const guests = new Map<string, { id: string; nickname: string }>();
    const unknown: string[] = [];

    for (const line of lines) {
      let recognized = false;
      for (const candidate of line.candidates) {
        const match = matchByKey.get(normalizeName(candidate));
        if (!match) continue;
        if (match.kind === "PLAYER") {
          recognized = true;
          if (!players.has(match.playerId)) {
            players.set(match.playerId, {
              id: match.playerId,
              name: userById.get(match.playerId)?.displayName ?? match.raw,
              read: match.raw,
              sure: match.confidence === "SURE",
            });
          }
        } else if (match.guestId) {
          recognized = true;
          if (!guests.has(match.guestId)) {
            guests.set(match.guestId, { id: match.guestId, nickname: guestById.get(match.guestId)?.nickname ?? match.nickname });
          }
        }
      }
      if (recognized || line.confidence < OCR_GUEST_MIN_CONFIDENCE) continue;
      const nickname = ocrNicknameFromLine(line.text);
      if (nickname && !unknown.some((known) => nameSimilarity(known, nickname) >= 0.97)) unknown.push(nickname);
    }

    // Un pseudo inconnu qui est en fait un reconnu mal découpé n'est pas reproposé.
    const recognizedNames = [...players.values()].map((p) => p.read).concat([...guests.values()].map((g) => g.nickname));
    const unknownFiltered = unknown
      .filter((nickname) => !recognizedNames.some((name) => nameSimilarity(name, nickname) >= 0.9))
      .slice(0, 30);

    if (players.size === 0 && guests.size === 0 && unknownFiltered.length === 0) {
      return { ok: false, message: PHOTO_ERROR_MESSAGES.not_a_list };
    }

    const absent = [
      ...users
        .filter((u) => isInGameQueue(u, game) && !players.has(u.id))
        .map((u) => ({ kind: "player" as const, id: u.id, name: u.displayName })),
      ...knownGuests
        .filter((g) => g.isAvailableForMix && !guests.has(g.id))
        .map((g) => ({ kind: "guest" as const, id: g.id, name: g.nickname })),
    ];

    return { ok: true, players: [...players.values()], guests: [...guests.values()], unknown: unknownFiltered, absent };
  } catch (error) {
    await logServerError("GROUP_PREVIEW_ERROR", error, { userId: admin.id });
    return { ok: false, message: "Erreur serveur pendant la lecture. Réessaie." };
  }
}

export async function syncQueueFromGroupList(formData: FormData): Promise<GroupSyncResult> {
  const admin = await requireMixManager();
  if (!admin) return { ok: false, message: "Tu n’as pas les droits pour gérer les mix." };

  const rawGame = String(formData.get("game") ?? "");
  if (!isMixGameKey(rawGame)) return { ok: false, message: "Jeu inconnu." };
  const game: MixGameKey = rawGame;
  const queueField = MIX_USER_QUEUE_FIELD[game];
  const inQueue = { [queueField]: true } as Prisma.UserWhereInput;

  try {
    const selection = parseSelection(formData.get("selection"));
    const read: { ok: true; names: string[]; source: "photo" | "text" } | { ok: false; message: string } = selection
      ? { ok: true, names: [], source: "photo" }
      : await readNames(admin.id, formData);
    if (!read.ok) return read;

    const names = read.names.slice(0, MAX_NAMES);
    // Garde-fou : une lecture vide viderait toute la file.
    if (!selection && names.length === 0) {
      return {
        ok: false,
        message: read.source === "photo" ? PHOTO_ERROR_MESSAGES.not_a_list : "Aucun pseudo trouvé dans la liste collée.",
      };
    }
    if (selection && selection.playerIds.length + selection.guestIds.length + selection.newGuests.length === 0) {
      return { ok: false, message: "Coche au moins un joueur avant de mettre la file à jour." };
    }

    const [users, knownGuests] = await loadMatchables(game);

    const userById = new Map(users.map((u) => [u.id, u]));
    const presentUserIds = new Set<string>();
    const keptGuestIds = new Set<string>();
    const toCheck: { raw: string; name: string }[] = [];
    const needRank: string[] = [];
    const nicknamesToCreate: string[] = [];
    const seenNicknames = new Set<string>();

    const addNewGuest = (rawNickname: string) => {
      const nickname = rawNickname.replace(/\s+/g, " ").trim().slice(0, 40);
      const key = normalizeName(nickname);
      if (nickname.length < 2 || key.length < 2 || seenNicknames.has(key)) return;
      seenNicknames.add(key);
      // Rocket League : un invité sans rang bloquerait la génération.
      if (game === "ROCKET_LEAGUE") needRank.push(nickname);
      else nicknamesToCreate.push(nickname);
    };

    if (selection) {
      // Choix déjà vérifiés par l'admin : on applique tel quel.
      for (const id of selection.playerIds) if (userById.has(id)) presentUserIds.add(id);
      for (const id of selection.guestIds) if (knownGuests.some((g) => g.id === id)) keptGuestIds.add(id);
      for (const nickname of selection.newGuests) {
        const existing = knownGuests.find((g) => nameSimilarity(g.nickname, nickname) >= 0.97);
        if (existing) keptGuestIds.add(existing.id);
        else addNewGuest(nickname);
      }
    } else {
      for (const match of matchDetectedNames(names, users, knownGuests)) {
        if (match.kind === "PLAYER") {
          presentUserIds.add(match.playerId);
          if (match.confidence === "PROBABLE") {
            toCheck.push({ raw: match.raw, name: userById.get(match.playerId)?.displayName ?? match.raw });
          }
          continue;
        }
        if (match.guestId) {
          keptGuestIds.add(match.guestId);
          continue;
        }
        addNewGuest(match.nickname);
      }
    }

    const userIds = [...presentUserIds];
    const addedUsers = userIds.map((id) => userById.get(id)!).filter((u) => !isInGameQueue(u, game));
    const removedUsers = users.filter((u) => isInGameQueue(u, game) && !presentUserIds.has(u.id));
    const removedGuests = knownGuests.filter((g) => g.isAvailableForMix && !keptGuestIds.has(g.id));
    const returningGuests = knownGuests.filter((g) => keptGuestIds.has(g.id) && !g.isAvailableForMix);

    // Un joueur n'est que dans une seule file à la fois (même règle que
    // toggleGameQueue / addPlayerToPool) : les autres jeux sont coupés.
    const otherQueuesOff = Object.fromEntries(
      MIX_GAMES.filter((g) => g.key !== game).map((g) => [MIX_USER_QUEUE_FIELD[g.key], false]),
    );

    await db.$transaction([
      db.user.updateMany({
        where: { ...inQueue, id: { notIn: userIds } },
        data: { [queueField]: false } as Prisma.UserUpdateManyMutationInput,
      }),
      db.user.updateMany({
        where: { id: { in: userIds } },
        data: { ...otherQueuesOff, [queueField]: true, isAvailableForMix: true } as Prisma.UserUpdateManyMutationInput,
      }),
      db.tempPlayer.updateMany({
        where: { game, isAvailableForMix: true, id: { notIn: [...keptGuestIds] } },
        data: { isAvailableForMix: false },
      }),
      db.tempPlayer.updateMany({
        where: { game, id: { in: [...keptGuestIds] } },
        data: { isAvailableForMix: true },
      }),
      db.tempPlayer.createMany({
        data: nicknamesToCreate.map((nickname) => ({
          game,
          nickname,
          note: "Ajouté depuis la photo du groupe",
          isAvailableForMix: true,
          createdById: admin.id,
        })),
      }),
    ]);

    const generatorName = await claimMixGeneratorIfFree(game, admin.id);
    const total = userIds.length + keptGuestIds.size + nicknamesToCreate.length;
    const guests = [...returningGuests.map((g) => g.nickname), ...nicknamesToCreate];
    const removed = [...removedUsers.map((u) => u.displayName), ...removedGuests.map((g) => g.nickname)];

    await logActivity({
      action: "MIX_POOL_SYNCED",
      actorId: admin.id,
      actorLabel: `${admin.name} (@${admin.username})`,
      metadata: {
        game: mixGameFromKey(game).label,
        source: selection ? "photo (lecture gratuite)" : read.source === "photo" ? "photo" : "liste collée",
        total,
        ajoutés: [...addedUsers.map((u) => u.displayName), ...guests].join(", ") || "—",
        retirés: removed.join(", ") || "—",
      },
    });

    return {
      ok: true,
      source: read.source,
      total,
      added: addedUsers.map((u) => u.displayName),
      removed,
      guests,
      toCheck,
      needRank,
      generatorNote: generatorName
        ? `${generatorName} est désigné générateur pour ce jeu : c’est lui qui lance la génération.`
        : null,
    };
  } catch (error) {
    await logServerError("GROUP_SYNC_ERROR", error, { userId: admin.id });
    return { ok: false, message: "Erreur serveur pendant la mise à jour de la file. Réessaie." };
  }
}
