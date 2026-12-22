import "server-only";
import { db } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { getSiteFeatures } from "@/lib/site-features";
import { hasAdminPermission, hasAdminSectionAccess } from "@/lib/admin-permissions";
import { cleanupOldMixSessions } from "@/server/mix/cleanup-old-sessions";
import { canSelfServeMix, getMixManagingAdminName } from "@/server/mix/mix-access";
import {
  getTeamSizesFourThree,
  getTeamSizesVersus,
  getTeamSizesWarzoneRanked,
  versusTeamSizeFromLock,
} from "@/server/mix/mix-logic";
import { sortTeamsMineFirst } from "@/lib/mix-teams";
import { getTeamDisplayName } from "@/lib/team-names";
import {
  MIX_GAMES,
  MIX_USER_QUEUE_FIELD,
  mixGameFromSlug,
  type MixGameInfo,
  type MixGameKey,
} from "@/lib/mix-games";

/**
 * Tout ce qu'il faut pour afficher le mix d'un jeu (accueil, page Équipes) :
 * jeux actifs, sessions du jour, équipes de la session choisie, file
 * d'attente, situation du joueur connecté et, pour un admin, l'état du
 * générateur. Une seule fonction pour que l'accueil et /equipes montrent
 * exactement la même chose.
 */

export type OverviewViewer = {
  id: string;
  role: string;
  adminPermissions: string[];
} | null;

export type OverviewTeamMember = {
  id: string;
  name: string;
  /** Pseudo en jeu (à ajouter en ami) : seulement pour un visiteur connecté. */
  gameName: string | null;
  isGuest: boolean;
  isHost: boolean;
  isMe: boolean;
};

export type OverviewTeam = {
  id: string;
  number: number;
  name: string;
  result: "WIN" | "LOSS" | null;
  isMine: boolean;
  members: OverviewTeamMember[];
};

export type MixOverview = {
  games: (MixGameInfo & { hasSessionToday: boolean })[];
  game: MixGameInfo | null;
  session: { id: string; createdAt: Date } | null;
  sessionsToday: { id: string; createdAt: Date }[];
  teams: OverviewTeam[];
  pool: { id: string; kind: "USER" | "TEMP"; name: string; isMe: boolean }[];
  /** Répartition prévue avec la file actuelle ("2×4 + 1×3"), null si impossible. */
  distribution: string | null;
  me: {
    inQueue: boolean;
    canGenerate: boolean;
    managingAdminName: string | null;
  } | null;
  admin: {
    canManage: boolean;
    generatorName: string | null;
    generatorIsMe: boolean;
    /** Inscrits hors de la file de ce jeu, pour l'ajout manuel (vide sans "Gérer les mix"). */
    addablePlayers: { id: string; name: string }[];
  } | null;
};

function formatSizes(sizes: number[] | null): string | null {
  if (!sizes || sizes.length === 0) return null;
  const counts = new Map<number, number>();
  for (const size of sizes) counts.set(size, (counts.get(size) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([size, count]) => `${count} équipe${count > 1 ? "s" : ""} de ${size}`)
    .join(" + ");
}

function distributionFor(
  game: MixGameKey,
  total: number,
  lock: { versusTeamSize: string | null; rocketLeagueTeamSize: string | null } | null,
): string | null {
  if (game === "WARZONE" || game === "BO7") return formatSizes(getTeamSizesFourThree(total));
  if (game === "WARZONE_RANKED") return formatSizes(getTeamSizesWarzoneRanked(total));
  if (game === "VERSUS") {
    const size = versusTeamSizeFromLock(lock?.versusTeamSize as never);
    return size ? formatSizes(getTeamSizesVersus(total, size)) : null;
  }
  const rlSize = lock?.rocketLeagueTeamSize === "TWO" ? 2 : lock?.rocketLeagueTeamSize === "THREE" ? 3 : null;
  if (!rlSize || total < rlSize || total % rlSize !== 0) return null;
  return formatSizes(Array(total / rlSize).fill(rlSize));
}

export async function getMixOverview(params: {
  viewer: OverviewViewer;
  gameSlug?: string | null;
  sessionId?: string | null;
}): Promise<MixOverview> {
  const { viewer } = params;
  const features = await getSiteFeatures();
  const visibleGames = MIX_GAMES.filter((g) => features.mix[g.key]);

  await cleanupOldMixSessions();

  const sessionsToday = visibleGames.length
    ? await db.mixSession.findMany({
        where: { game: { in: visibleGames.map((g) => g.key) } },
        orderBy: { createdAt: "desc" },
        select: { id: true, game: true, createdAt: true },
      })
    : [];

  const games = visibleGames.map((g) => ({
    ...g,
    hasSessionToday: sessionsToday.some((s) => s.game === g.key),
  }));

  // Jeu affiché : celui demandé, sinon celui du dernier mix, sinon le premier.
  const requested = mixGameFromSlug(params.gameSlug);
  const game =
    (requested && visibleGames.find((g) => g.key === requested.key)) ||
    (sessionsToday[0] && visibleGames.find((g) => g.key === sessionsToday[0].game)) ||
    visibleGames[0] ||
    null;

  const empty: MixOverview = {
    games,
    game,
    session: null,
    sessionsToday: [],
    teams: [],
    pool: [],
    distribution: null,
    me: null,
    admin: null,
  };
  if (!game) return empty;

  const gameSessions = sessionsToday.filter((s) => s.game === game.key);
  const selected =
    (params.sessionId && gameSessions.find((s) => s.id === params.sessionId)) || gameSessions[0] || null;

  const queueField = MIX_USER_QUEUE_FIELD[game.key];
  const isAdmin = viewer?.role === "ADMIN" || viewer?.role === "SUPER_ADMIN";
  const canSeeMixAdmin = Boolean(viewer && isAdmin && hasAdminSectionAccess(viewer.role, viewer.adminPermissions, "mix"));

  const [session, queueUsers, queueGuests, lock] = await Promise.all([
    selected
      ? db.mixSession.findUnique({
          where: { id: selected.id },
          select: {
            id: true,
            createdAt: true,
            teams: {
              orderBy: { teamNumber: "asc" },
              select: {
                id: true,
                teamNumber: true,
                result: true,
                members: {
                  orderBy: { addedAt: "asc" },
                  select: {
                    id: true,
                    userId: true,
                    isHost: true,
                    user: { select: { displayName: true, warzoneUsername: true } },
                    tempPlayer: { select: { nickname: true } },
                  },
                },
              },
            },
          },
        })
      : null,
    viewer
      ? db.user.findMany({
          where: { status: "ACTIVE", registrationStatus: "APPROVED", ...({ [queueField]: true } as Prisma.UserWhereInput) },
          select: { id: true, displayName: true },
          orderBy: { displayName: "asc" },
        })
      : Promise.resolve([]),
    viewer
      ? db.tempPlayer.findMany({
          where: { game: game.key, isAvailableForMix: true },
          select: { id: true, nickname: true },
          orderBy: { nickname: "asc" },
        })
      : Promise.resolve([]),
    db.mixGenerationLock.findUnique({
      where: { game: game.key },
      select: {
        selectedUserId: true,
        versusTeamSize: true,
        rocketLeagueTeamSize: true,
        selectedUser: { select: { displayName: true } },
      },
    }),
  ]);

  const viewerId = viewer?.id ?? "";
  const teams: OverviewTeam[] = session
    ? sortTeamsMineFirst(session.teams, viewerId).map((team) => ({
        id: team.id,
        number: team.teamNumber,
        name: getTeamDisplayName({ game: game.key, sessionId: session.id, teamNumber: team.teamNumber }),
        result: team.result,
        isMine: Boolean(viewer) && team.members.some((m) => m.userId === viewerId),
        members: team.members.map((m) => ({
          id: m.id,
          name: m.user?.displayName ?? m.tempPlayer?.nickname ?? "Joueur",
          gameName: viewer ? (m.user?.warzoneUsername ?? m.tempPlayer?.nickname ?? null) : null,
          isGuest: !m.user,
          isHost: m.isHost,
          isMe: Boolean(viewer) && m.userId === viewerId,
        })),
      }))
    : [];

  const pool = [
    ...queueUsers.map((u) => ({ id: u.id, kind: "USER" as const, name: u.displayName, isMe: u.id === viewerId })),
    ...queueGuests.map((t) => ({ id: t.id, kind: "TEMP" as const, name: t.nickname, isMe: false })),
  ];

  let me: MixOverview["me"] = null;
  if (viewer) {
    const inQueue = queueUsers.some((u) => u.id === viewer.id);
    const [selfServe, managingAdminName] = await Promise.all([
      canSelfServeMix(game.key, viewer.id),
      getMixManagingAdminName(game.key),
    ]);
    me = { inQueue, canGenerate: inQueue && selfServe, managingAdminName };
  }

  let admin: MixOverview["admin"] = null;
  if (canSeeMixAdmin) {
    const canManage = hasAdminPermission(viewer!.role, viewer!.adminPermissions, "mix.manage");
    const inQueueIds = new Set(queueUsers.map((u) => u.id));
    const addablePlayers = canManage
      ? (
          await db.user.findMany({
            where: { status: "ACTIVE", registrationStatus: "APPROVED" },
            select: { id: true, displayName: true, username: true },
            orderBy: { displayName: "asc" },
          })
        )
          .filter((u) => !inQueueIds.has(u.id))
          .map((u) => ({ id: u.id, name: u.displayName === u.username ? u.displayName : `${u.displayName} (@${u.username})` }))
      : [];
    admin = {
      canManage,
      generatorName: lock?.selectedUser?.displayName ?? null,
      generatorIsMe: lock?.selectedUserId === viewerId,
      addablePlayers,
    };
  }

  return {
    games,
    game,
    session: session ? { id: session.id, createdAt: session.createdAt } : null,
    sessionsToday: gameSessions.map((s) => ({ id: s.id, createdAt: s.createdAt })),
    teams,
    pool,
    distribution: distributionFor(game.key, pool.length, lock),
    me,
    admin,
  };
}
