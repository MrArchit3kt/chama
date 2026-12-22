export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { SiteShell } from "@/components/layout/site-shell";
import { AdminMixGameTabs } from "@/components/mix/admin-mix-tabs";
import { requireAdmin } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { generateMix } from "@/server/mix/generate-mix";
import { removePlayerFromPool } from "@/server/mix/remove-player-from-pool";
import { addPlayerToPool } from "@/server/mix/add-player-to-pool";
import { createTempPlayer } from "@/server/mix/create-temp-player";
import { setMixGenerator } from "@/server/mix/set-mix-generator";
import { cleanupOldMixSessions } from "@/server/mix/cleanup-old-sessions";
import { PlayerSearchFilter } from "@/components/admin/player-search-filter";
import { getBadgeIcon, getBadgeColorClasses } from "@/lib/badges";

function getErrorMessage(error?: string) {
  switch (error) {
    case "forbidden":
      return "Tu n’as pas les droits pour effectuer cette action.";
    case "invalid_count":
      return "Nombre de joueurs invalide pour le format Versus choisi (doit être divisible par la taille d’équipe).";
    case "no_team_size":
      return "Choisis d’abord le format 1v1, 2v2, 3v3 ou 4v4 pour Versus.";
    case "locked":
      return "Un autre admin est actuellement sélectionné pour générer le mix Versus.";
    case "no_mix_admin":
      return "Sélectionne d’abord un admin autorisé à générer le mix Versus.";
    case "server":
      return "Erreur serveur pendant l’action demandée.";
    default:
      return null;
  }
}

function versusTeamSizeNumber(
  size?: "ONE" | "TWO" | "THREE" | "FOUR" | null,
): 1 | 2 | 3 | 4 | null {
  if (size === "ONE") return 1;
  if (size === "TWO") return 2;
  if (size === "THREE") return 3;
  if (size === "FOUR") return 4;
  return null;
}

function formatVersusPreview(total: number, size: 1 | 2 | 3 | 4 | null) {
  if (!size) return "Format ?";
  if (total < size) return "Impossible";
  if (total % size !== 0) return "Impossible";
  return `${total / size}x${size}`;
}

export default async function AdminMixVersusPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    success?: string;
    removed?: string;
    added?: string;
    lock_set?: string;
    lock_cleared?: string;
    session?: string;
  }>;
}) {
  const admin = await requireAdmin("mix");
  if (!admin) redirect("/");

  const sp = (await searchParams) ?? {};
  const errorMessage = getErrorMessage(sp.error);
  const isSuccess = sp.success === "1";
  const isRemoved = sp.removed === "1";
  const isAdded = sp.added === "1";
  const isLockSet = sp.lock_set === "1";
  const isLockCleared = sp.lock_cleared === "1";
  const sessionId = sp.session;

  // ✅ Pool USERS Versus
  const availableUsers = await db.user.findMany({
    where: {
      status: "ACTIVE",
      registrationStatus: "APPROVED",
      isAvailableForVersusMix: true,
    },
    select: {
      id: true,
      displayName: true,
      username: true,
      warzoneUsername: true,
      platform: true,
      badges: {
        select: {
          badge: { select: { id: true, name: true, description: true, icon: true, color: true } },
        },
      },
    },
    orderBy: { displayName: "asc" },
  });

  // ✅ Pool INVITÉS Versus
  const availableTempPlayers = await db.tempPlayer.findMany({
    where: { game: "VERSUS", isAvailableForMix: true },
    select: {
      id: true,
      nickname: true,
      note: true,
      createdAt: true,
    },
    orderBy: { nickname: "asc" },
  });

  const availableUserIds = availableUsers.map((p) => p.id);

  // ✅ Candidats = pas dans versus
  const poolCandidates = await db.user.findMany({
    where: {
      status: "ACTIVE",
      registrationStatus: "APPROVED",
      isAvailableForVersusMix: false,
      id: {
        notIn: availableUserIds.length > 0 ? availableUserIds : undefined,
      },
    },
    select: {
      id: true,
      displayName: true,
      username: true,
      warzoneUsername: true,
      platform: true,
      badges: {
        select: {
          badge: { select: { id: true, name: true, description: true, icon: true, color: true } },
        },
      },
    },
    orderBy: { displayName: "asc" },
  });

  // ✅ Admins online (pour sélectionner le générateur)
  const onlineAdmins = await db.user.findMany({
    where: {
      isOnline: true,
      status: "ACTIVE",
      registrationStatus: "APPROVED",
      role: { in: ["ADMIN", "SUPER_ADMIN"] },
    },
    select: { id: true, displayName: true, username: true, role: true },
    orderBy: { displayName: "asc" },
  });

  // ✅ Lock séparé Versus
  const mixLock = await db.mixGenerationLock.findUnique({
    where: { game: "VERSUS" },
    select: {
      game: true,
      selectedUserId: true,
      versusTeamSize: true,
      selectedUser: {
        select: { id: true, displayName: true, username: true, role: true },
      },
    },
  });

  const versusTeamSize = versusTeamSizeNumber(mixLock?.versusTeamSize);
  const totalPoolCount = availableUsers.length + availableTempPlayers.length;
  const poolDistribution = formatVersusPreview(totalPoolCount, versusTeamSize);
  const canGenerateByCount = !!versusTeamSize && poolDistribution !== "Impossible";

  const canCurrentAdminGenerate =
    !!mixLock?.selectedUserId && mixLock.selectedUserId === admin.id;

  const canGenerate = canGenerateByCount && canCurrentAdminGenerate;

  // ✅ Dernière session (filtrée game = VERSUS)
  await cleanupOldMixSessions();

  const teamsInclude = {
    teams: {
      orderBy: { teamNumber: "asc" as const },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                displayName: true,
                username: true,
                warzoneUsername: true,
                platform: true,
                badges: {
                  select: {
                    badge: {
                      select: { id: true, name: true, description: true, icon: true, color: true },
                    },
                  },
                },
              },
            },
            tempPlayer: { select: { id: true, nickname: true, note: true } },
          },
        },
      },
    },
  };

  const latestSession = sessionId
    ? await db.mixSession.findUnique({ where: { id: sessionId }, include: teamsInclude })
    : await db.mixSession.findFirst({
        where: { game: "VERSUS" },
        orderBy: { createdAt: "desc" },
        include: teamsInclude,
      });

  return (
    <SiteShell>
      <div className="grid gap-5">
        <AdminMixGameTabs current="VERSUS" />

        {/* HEADER */}
        <div className="neon-card p-5 md:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-pink-300/75">
            Versus Mix (Admin)
          </p>
          <h2 className="neon-title neon-gradient-text mt-2 text-2xl font-black md:text-3xl">
            Mix Versus — 1v1 / 2v2 / 3v3 / 4v4
          </h2>
          <p className="neon-text-muted mt-3 max-w-3xl text-sm leading-6 md:text-base">
            Le Versus est strict : génération uniquement dans le format choisi ci-dessous
            (aucun banc, aucun mélange de tailles). Les pools, locks et invités sont séparés
            des autres jeux — sert à composer les teams face à une team partenaire.
          </p>
        </div>

        {/* FEEDBACK */}
        {errorMessage ? (
          <div className="neon-card p-5">
            <p className="text-sm font-medium text-rose-400">{errorMessage}</p>
          </div>
        ) : null}

        {isSuccess ? (
          <div className="neon-card p-5">
            <p className="text-sm font-medium text-emerald-400">
              Équipes Versus générées avec succès.
            </p>
          </div>
        ) : null}

        {isRemoved ? (
          <div className="neon-card p-5">
            <p className="text-sm font-medium text-amber-300">
              Joueur retiré du pool Versus.
            </p>
          </div>
        ) : null}

        {isAdded ? (
          <div className="neon-card p-5">
            <p className="text-sm font-medium text-emerald-300">
              Joueur ajouté au pool Versus.
            </p>
          </div>
        ) : null}

        {isLockSet ? (
          <div className="neon-card p-5">
            <p className="text-sm font-medium text-cyan-300">
              Admin générateur Versus mis à jour.
            </p>
          </div>
        ) : null}

        {isLockCleared ? (
          <div className="neon-card p-5">
            <p className="text-sm font-medium text-amber-300">
              Sélection du générateur Versus retirée.
            </p>
          </div>
        ) : null}

        {/* CONTROLS */}
        <div className="grid gap-4 xl:grid-cols-2">
          {/* Lock / admin générateur */}
          <div className="neon-card p-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
                    Admin autorisé à générer
                  </p>
                  <h3 className="mt-1 text-base font-bold text-white">
                    Contrôle du générateur (Versus)
                  </h3>
                  <p className="neon-text-muted mt-1 text-xs leading-5">
                    Un seul admin peut générer le mix Versus à la fois. Choisis aussi le format.
                  </p>
                </div>

                <div className="rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2 lg:min-w-[240px]">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/50">
                    Sélectionné
                  </p>
                  <p className="mt-1 truncate text-xs font-medium text-white">
                    {mixLock?.selectedUser
                      ? `${mixLock.selectedUser.displayName} (@${mixLock.selectedUser.username})`
                      : "Aucun admin"}
                  </p>
                  <p className="mt-1 text-[11px] text-white/60">
                    Format :{" "}
                    <span className="text-white">
                      {versusTeamSize ? `${versusTeamSize}v${versusTeamSize}` : "Non défini"}
                    </span>
                  </p>
                </div>
              </div>

              <form
                action={setMixGenerator}
                className="grid gap-2 sm:grid-cols-[1fr_140px_auto]"
              >
                <input type="hidden" name="game" value="VERSUS" />

                <select
                  name="selectedAdminId"
                  defaultValue={mixLock?.selectedUserId ?? ""}
                  className="w-full px-3 py-2.5 text-sm"
                >
                  <option value="">Aucun admin</option>
                  {onlineAdmins.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.displayName} (@{item.username}) — {item.role}
                    </option>
                  ))}
                </select>

                <select
                  name="versusTeamSize"
                  defaultValue={mixLock?.versusTeamSize ?? ""}
                  className="w-full px-3 py-2.5 text-sm"
                >
                  <option value="">Format ?</option>
                  <option value="ONE">1v1</option>
                  <option value="TWO">2v2</option>
                  <option value="THREE">3v3</option>
                  <option value="FOUR">4v4</option>
                </select>

                <button
                  type="submit"
                  className="neon-button px-4 py-2.5 text-sm sm:min-w-[220px]"
                >
                  Enregistrer la sélection
                </button>
              </form>
            </div>
          </div>

          {/* Invité */}
          <div className="neon-card p-4">
            <div className="flex flex-col gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
                  Ajouter un joueur temporaire
                </p>
                <h3 className="mt-1 text-base font-bold text-white">
                  Invité Versus (sans compte)
                </h3>
                <p className="neon-text-muted mt-1 text-xs leading-5">
                  Ajoute un pseudo temporaire dans le pool Versus (séparé des autres jeux).
                </p>
              </div>

              <form
                action={createTempPlayer}
                className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
              >
                <input type="hidden" name="game" value="VERSUS" />

                <input
                  name="nickname"
                  type="text"
                  required
                  placeholder="Pseudo Warzone"
                  className="w-full px-3 py-2.5 text-sm"
                />
                <input
                  name="note"
                  type="text"
                  placeholder="Note optionnelle"
                  className="w-full px-3 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  className="neon-button px-4 py-2.5 text-sm sm:min-w-[220px]"
                >
                  Ajouter
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* POOL */}
        <div className="neon-card p-5 md:p-6">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
                Pool Versus
              </p>
              <h3 className="mt-2 text-xl font-bold text-white md:text-2xl">
                {totalPoolCount} joueur{totalPoolCount > 1 ? "s" : ""} dans le pool
              </h3>
              <p className="neon-text-muted mt-2 text-sm">
                {versusTeamSize
                  ? `Répartition Versus : format ${versusTeamSize}v${versusTeamSize}. Total doit être divisible par ${versusTeamSize}.`
                  : "Choisis d’abord un format (1v1/2v2/3v3/4v4) ci-dessus pour pouvoir générer."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="neon-card-soft px-4 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
                  Total pool
                </p>
                <p className="neon-title neon-gradient-text mt-1 text-lg font-black md:text-xl">
                  {totalPoolCount}
                </p>
              </div>

              <div className="neon-card-soft px-4 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-pink-300/75">
                  Répartition
                </p>
                <p className="mt-1 text-lg font-black text-white md:text-xl">
                  {poolDistribution}
                </p>
              </div>

              <form action={generateMix}>
                <input type="hidden" name="game" value="VERSUS" />
                <button
                  type="submit"
                  className={`px-5 py-3 ${
                    canGenerate ? "neon-button" : "neon-button-secondary opacity-60"
                  }`}
                  disabled={!canGenerate}
                >
                  Générer (Versus)
                </button>
              </form>
            </div>
          </div>

          {mixLock?.selectedUser ? (
            <p className="mt-4 text-sm text-white/80">
              Admin autorisé :{" "}
              <span className="font-semibold text-white">
                {mixLock.selectedUser.displayName}
              </span>
              {mixLock.selectedUser.username ? ` (@${mixLock.selectedUser.username})` : ""}.
              {!canCurrentAdminGenerate
                ? " Tu ne peux pas générer tant que cette sélection est active."
                : " Tu peux générer le mix Versus."}
            </p>
          ) : (
            <p className="mt-4 text-sm text-amber-300">
              Aucun admin n’est sélectionné pour générer le Versus.
            </p>
          )}

          <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {totalPoolCount === 0 ? (
              <div className="neon-card-soft p-4">
                <p className="neon-text-muted text-sm">
                  Aucun joueur disponible pour le Versus.
                </p>
              </div>
            ) : (
              <>
                {availableUsers.map((player) => (
                  <div key={`user-${player.id}`} className="neon-card-soft p-3">
                    <h4 className="truncate text-sm font-bold text-white">
                      {player.displayName}
                    </h4>
                    <p className="neon-text-muted mt-1 truncate text-[11px]">
                      @{player.username}
                    </p>
                    <p className="neon-text-muted mt-2 truncate text-[11px]">
                      Warzone : <span className="text-white">{player.warzoneUsername}</span>
                    </p>
                    <p className="neon-text-muted mt-1 truncate text-[11px]">
                      Plateforme :{" "}
                      <span className="text-white">{player.platform ?? "Non renseignée"}</span>
                    </p>

                    {player.badges.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {player.badges.map(({ badge }) => {
                          const Icon = getBadgeIcon(badge.icon);
                          const colorClasses = getBadgeColorClasses(badge.color);

                          return (
                            <span
                              key={badge.id}
                              title={badge.description}
                              className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${colorClasses}`}
                            >
                              <Icon className="h-2.5 w-2.5" />
                              {badge.name}
                            </span>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="mt-2.5">
                      <form action={removePlayerFromPool}>
                        <input type="hidden" name="userId" value={player.id} />
                        <input type="hidden" name="game" value="VERSUS" />
                        <button
                          type="submit"
                          className="neon-button-secondary w-full px-3 py-2 text-xs"
                        >
                          Retirer du pool
                        </button>
                      </form>
                    </div>
                  </div>
                ))}

                {availableTempPlayers.map((player) => (
                  <div key={`temp-${player.id}`} className="neon-card-soft p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="truncate text-sm font-bold text-white">
                        {player.nickname}
                      </h4>
                      <span className="neon-badge text-[10px]">INVITÉ</span>
                    </div>

                    <p className="neon-text-muted mt-2 text-[11px]">
                      Joueur temporaire (Versus)
                    </p>

                    {player.note ? (
                      <p className="neon-text-muted mt-1 truncate text-[11px]">
                        Note : <span className="text-white">{player.note}</span>
                      </p>
                    ) : null}

                    <div className="mt-2.5">
                      <form action={removePlayerFromPool}>
                        <input type="hidden" name="tempPlayerId" value={player.id} />
                        <input type="hidden" name="game" value="VERSUS" />
                        <button
                          type="submit"
                          className="neon-button-secondary w-full px-3 py-2 text-xs"
                        >
                          Retirer du pool
                        </button>
                      </form>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        {/* ADD EXISTING */}
        <div className="neon-card p-5 md:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
            Ajouter un joueur existant
          </p>
          <h3 className="mt-2 text-lg font-bold text-white md:text-xl">
            Ajouter un joueur inscrit au pool Versus
          </h3>

          {poolCandidates.length === 0 ? (
            <div className="neon-card-soft mt-4 p-4">
              <p className="neon-text-muted text-sm">
                Aucun joueur éligible à ajouter.
              </p>
            </div>
          ) : (
            <PlayerSearchFilter>
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {poolCandidates.map((player) => (
                  <div
                    key={player.id}
                    data-player-search={player.displayName.toLowerCase()}
                    className="neon-card-soft p-3"
                  >
                    <h4 className="truncate text-sm font-bold text-white">
                      {player.displayName}
                    </h4>
                    <p className="neon-text-muted mt-1 truncate text-[11px]">
                      @{player.username}
                    </p>
                    <p className="neon-text-muted mt-2 truncate text-[11px]">
                      Warzone : <span className="text-white">{player.warzoneUsername}</span>
                    </p>
                    <p className="neon-text-muted mt-1 truncate text-[11px]">
                      Plateforme :{" "}
                      <span className="text-white">{player.platform ?? "Non renseignée"}</span>
                    </p>

                    {player.badges.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {player.badges.map(({ badge }) => {
                          const Icon = getBadgeIcon(badge.icon);
                          const colorClasses = getBadgeColorClasses(badge.color);

                          return (
                            <span
                              key={badge.id}
                              title={badge.description}
                              className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${colorClasses}`}
                            >
                              <Icon className="h-2.5 w-2.5" />
                              {badge.name}
                            </span>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="mt-2.5">
                      <form action={addPlayerToPool}>
                        <input type="hidden" name="userId" value={player.id} />
                        <input type="hidden" name="game" value="VERSUS" />
                        <button
                          type="submit"
                          className="neon-button w-full px-3 py-2 text-xs"
                        >
                          Ajouter au pool
                        </button>
                      </form>
                    </div>
                  </div>
                ))}
              </div>
            </PlayerSearchFilter>
          )}
        </div>

        {/* LAST SESSION */}
        {latestSession ? (
          <div className="neon-card p-5 md:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300/75">
                  Dernier mix Versus
                </p>
                <h3 className="mt-2 text-lg font-bold text-white md:text-2xl">
                  Session {latestSession.id.slice(-6).toUpperCase()}
                </h3>
              </div>

              <span className="neon-badge">
                {latestSession.teams.length} team{latestSession.teams.length > 1 ? "s" : ""}
              </span>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {latestSession.teams.map((team) => (
                <div key={team.id} className="neon-card-soft p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-white md:text-base">
                      Team {team.teamNumber}
                    </h4>
                    <span className="neon-badge text-[10px]">
                      {team.members.length} joueur{team.members.length > 1 ? "s" : ""}
                    </span>
                  </div>

                  <div className="mt-2.5 grid gap-2">
                    {team.members.map((member) => {
                      const label = member.user
                        ? member.user.displayName
                        : member.tempPlayer?.nickname ?? "Invité";

                      const subLabel = member.user
                        ? `@${member.user.username}`
                        : "Joueur temporaire";

                      const wz = member.user
                        ? member.user.warzoneUsername
                        : member.tempPlayer?.note ?? "Invité";

                      const badges = member.user?.badges ?? [];

                      return (
                        <div
                          key={member.id}
                          className={
                            member.isHost
                              ? "rounded-xl border border-amber-400/30 bg-amber-400/6 p-2.5"
                              : "rounded-xl border border-white/8 bg-white/2 p-2.5"
                          }
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <p className="truncate text-xs font-semibold text-white md:text-sm">
                                {label}
                              </p>
                              {member.isHost ? (
                                <span
                                  title="Hôte de la partie : c’est chez lui qu’il faut rejoindre"
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-amber-300"
                                >
                                  👑 Hôte à rejoindre
                                </span>
                              ) : null}
                            </div>
                            {!member.user ? (
                              <span className="neon-badge text-[10px]">INVITÉ</span>
                            ) : null}
                          </div>

                          <p className="neon-text-muted mt-0.5 truncate text-[11px]">
                            {subLabel}
                          </p>
                          <p className="neon-text-muted mt-1 truncate text-[11px]">
                            {wz}
                          </p>

                          {badges.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {badges.map(({ badge }) => {
                                const Icon = getBadgeIcon(badge.icon);
                                const colorClasses = getBadgeColorClasses(badge.color);

                                return (
                                  <span
                                    key={badge.id}
                                    title={badge.description}
                                    className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${colorClasses}`}
                                  >
                                    <Icon className="h-2.5 w-2.5" />
                                    {badge.name}
                                  </span>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </SiteShell>
  );
}
