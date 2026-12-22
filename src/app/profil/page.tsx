export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Link from "next/link";
import { SiDiscord } from "react-icons/si";
import { SiteShell } from "@/components/layout/site-shell";
import { requireAuth } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { updateProfile } from "@/server/profil/update-profile";
import { updatePassword } from "@/server/profil/update-password";
import { disconnectDiscord } from "@/server/profil/disconnect-discord";
import { getBadgeIcon, getBadgeColorClasses } from "@/lib/badges";
import { isDiscordOAuthConfigured } from "@/lib/discord";
import { PushOptIn } from "@/components/notifications/push-opt-in";
import { getVapidPublicKey } from "@/lib/push";
import { InstallAppButton } from "@/components/pwa/install-app-button";

function getErrorMessage(error?: string) {
  switch (error) {
    case "validation":
      return "Le formulaire est invalide. Vérifie les champs.";
    case "server":
      return "Erreur serveur pendant l’action demandée. Réessaie.";
    case "banned":
      return "Compte banni. Action impossible.";
    case "email_taken":
      return "Cet email est déjà utilisé par un autre compte.";
    case "twitch_invalid":
      return "Pseudo Twitch invalide. Colle juste ton pseudo ou le lien de ta chaîne.";
    case "tiktok_invalid":
      return "Pseudo TikTok invalide. Colle juste ton pseudo ou le lien de ton profil.";
    case "instagram_invalid":
      return "Pseudo Instagram invalide. Colle juste ton pseudo ou le lien de ton profil.";
    case "password_validation":
      return "Mot de passe invalide (minimum 8 caractères, confirmation identique).";
    case "password_mismatch":
      return "Le mot de passe actuel est incorrect.";
    case "discord_not_configured":
      return "La connexion Discord n’est pas encore configurée côté admin.";
    case "discord_denied":
      return "Connexion Discord annulée.";
    case "discord_state":
      return "Session Discord expirée, réessaie.";
    case "discord_exchange":
      return "Erreur pendant la connexion à Discord. Réessaie.";
    case "discord_taken":
      return "Ce compte Discord est déjà lié à un autre profil CHAMA.";
    default:
      return null;
  }
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}

function mixGameLabel(game: string) {
  switch (game) {
    case "WARZONE":
      return "Warzone";
    case "WARZONE_RANKED":
      return "Ranked";
    case "BO7":
      return "BO7";
    case "ROCKET_LEAGUE":
      return "Rocket League";
    default:
      return game;
  }
}

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    success?: string;
    password_success?: string;
    discord?: string;
  }>;
}) {
  const sessionUser = await requireAuth();
  if (!sessionUser) redirect("/");

  const user = await db.user.findUnique({
    where: { id: sessionUser.id },
    include: {
      badges: {
        orderBy: { earnedAt: "desc" },
        select: { badge: { select: { id: true, name: true, description: true, icon: true, color: true } } },
      },
    },
  });
  if (!user) redirect("/");

  const recentMixHistory = await db.teamMember.findMany({
    where: { userId: user.id },
    orderBy: { addedAt: "desc" },
    take: 10,
    select: {
      isHost: true,
      addedAt: true,
      kills: true,
      deaths: true,
      team: {
        select: {
          teamNumber: true,
          result: true,
          session: { select: { game: true } },
        },
      },
    },
  });

  const sp = (await searchParams) ?? {};
  const errorMessage = getErrorMessage(sp.error);
  const isSuccess = sp.success === "1";
  const isPasswordSuccess = sp.password_success === "1";
  const isDiscordConnected = sp.discord === "connected";
  const isDiscordDisconnected = sp.discord === "disconnected";
  const discordConfigured = isDiscordOAuthConfigured();

  return (
    <SiteShell>
      <div className="grid gap-4 md:gap-6">
        {/* HEADER */}
        <div className="neon-card p-5 md:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
            Profil
          </p>
          <h2 className="neon-title neon-gradient-text mt-3 text-2xl font-black md:text-3xl">
            Mon profil joueur
          </h2>
          <p className="neon-text-muted mt-3 max-w-3xl text-sm leading-6 md:mt-4 md:text-base md:leading-7">
            Consulte et modifie tes informations : nom, email, mot de passe et
            infos de jeu. Pour rejoindre une file de mix et voir les équipes,
            rends-toi sur l’onglet du jeu concerné.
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
              Profil mis à jour avec succès.
            </p>
          </div>
        ) : null}

        {isPasswordSuccess ? (
          <div className="neon-card p-5">
            <p className="text-sm font-medium text-emerald-400">
              Mot de passe mis à jour avec succès.
            </p>
          </div>
        ) : null}

        {/* ===================== */}
        {/* BADGES */}
        {/* ===================== */}
        {user.badges.length > 0 ? (
          <div className="neon-card p-6 md:p-8">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pink-300/75">
              Récompenses
            </p>
            <h3 className="mt-2 text-xl font-bold text-white">Mes badges</h3>

            <div className="mt-4 flex flex-wrap gap-2">
              {user.badges.map(({ badge }) => {
                const Icon = getBadgeIcon(badge.icon);
                const colorClasses = getBadgeColorClasses(badge.color);

                return (
                  <span
                    key={badge.id}
                    title={badge.description}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${colorClasses}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {badge.name}
                  </span>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* ===================== */}
        {/* HISTORIQUE DE MIX */}
        {/* ===================== */}
        {recentMixHistory.length > 0 ? (
          <div className="neon-card p-6 md:p-8">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
              Activité
            </p>
            <h3 className="mt-2 text-xl font-bold text-white">Mon historique de mix</h3>
            <p className="neon-text-muted mt-2 text-sm">
              Tes 10 dernières équipes, tous jeux confondus.
            </p>

            <div className="mt-4 grid gap-2">
              {recentMixHistory.map((entry, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/8 bg-white/2 px-4 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="neon-badge text-[10px]">{mixGameLabel(entry.team.session.game)}</span>
                    <span className="text-sm text-white/80">Équipe #{entry.team.teamNumber}</span>
                    {entry.isHost ? (
                      <span className="text-xs" title="Tu étais l’hôte">
                        👑
                      </span>
                    ) : null}
                    {entry.team.result ? (
                      <span
                        className={
                          entry.team.result === "WIN"
                            ? "rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-emerald-300"
                            : "rounded-full border border-rose-400/30 bg-rose-400/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-rose-300"
                        }
                      >
                        {entry.team.result === "WIN" ? "Victoire" : "Défaite"}
                      </span>
                    ) : null}
                    {entry.kills !== null || entry.deaths !== null ? (
                      <span className="neon-text-muted text-[11px]">
                        {entry.kills ?? 0} kills / {entry.deaths ?? 0} morts
                      </span>
                    ) : null}
                  </div>
                  <span className="neon-text-muted text-xs">{formatDate(entry.addedAt)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* ===================== */}
        {/* INFOS JOUEUR */}
        {/* ===================== */}
        <div className="neon-card p-6 md:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
            Informations
          </p>
          <h3 className="mt-2 text-xl font-bold text-white">Mes informations joueur</h3>
          <p className="neon-text-muted mt-2 text-sm">
            Nom, email et infos de jeu utilisées pour te reconnaître et te
            contacter.
          </p>

          <form action={updateProfile} className="mt-6 grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Nom affiché
              </label>
              <input
                name="displayName"
                type="text"
                required
                defaultValue={user.displayName}
                className="w-full px-4 py-3"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Email
              </label>
              <input
                name="email"
                type="email"
                required
                defaultValue={user.email}
                className="w-full px-4 py-3"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Pseudo Warzone
              </label>
              <input
                name="warzoneUsername"
                type="text"
                required
                defaultValue={user.warzoneUsername}
                className="w-full px-4 py-3"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Activision ID
              </label>
              <input
                name="activisionId"
                type="text"
                defaultValue={user.activisionId ?? ""}
                placeholder="Pseudo#1234567"
                className="w-full px-4 py-3"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Plateforme
              </label>
              <select
                name="platform"
                defaultValue={user.platform ?? ""}
                className="w-full px-4 py-3"
              >
                <option value="">Choisir</option>
                <option value="PC">PC</option>
                <option value="PS5">PS5</option>
                <option value="PS4">PS4</option>
                <option value="XBOX_SERIES">Xbox Series</option>
                <option value="XBOX_ONE">Xbox One</option>
                <option value="OTHER">Autre</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Rôle préféré (Warzone / BO7)
              </label>
              <select
                name="preferredRole"
                defaultValue={user.preferredRole ?? "NONE"}
                className="w-full px-4 py-3"
              >
                <option value="NONE">Aucun</option>
                <option value="RUSH">Rush</option>
                <option value="SUPPORT">Support</option>
                <option value="SNIPE">Snipe</option>
                <option value="FLEX">Flex</option>
                <option value="IGL">IGL</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Rang Rocket League
              </label>
              <select
                name="rocketLeagueRank"
                defaultValue={user.rocketLeagueRank ?? ""}
                className="w-full px-4 py-3"
              >
                <option value="">Non renseigné</option>
                <option value="BRONZE">Bronze</option>
                <option value="SILVER">Argent</option>
                <option value="GOLD">Or</option>
                <option value="PLATINUM">Platine</option>
                <option value="DIAMOND">Diamant</option>
                <option value="CHAMPION">Champion</option>
                <option value="GRAND_CHAMPION">Grand Champion</option>
                <option value="SSL">SSL</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Rang Warzone Ranked
              </label>
              <select
                name="warzoneRankTier"
                defaultValue={user.warzoneRankTier ?? ""}
                className="w-full px-4 py-3"
              >
                <option value="">Non renseigné</option>
                <option value="BRONZE">Bronze</option>
                <option value="SILVER">Argent</option>
                <option value="GOLD">Or</option>
                <option value="PLATINUM">Platine</option>
                <option value="DIAMOND">Diamant</option>
                <option value="CRIMSON">Écarlate</option>
                <option value="IRIDESCENT">Iridescent</option>
                <option value="TOP_250">Top 250</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                WhatsApp
              </label>
              <input
                name="whatsappNumber"
                type="text"
                defaultValue={user.whatsappNumber ?? ""}
                placeholder="+33600000000"
                className="w-full px-4 py-3"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Twitch
              </label>
              <input
                name="twitchUsername"
                type="text"
                defaultValue={user.twitchUsername ?? ""}
                placeholder="pseudo_twitch"
                className="w-full px-4 py-3"
              />
              <p className="neon-text-muted mt-2 text-xs leading-5">
                Renseigne ton pseudo (ou le lien de ta chaîne) pour apparaître
                dans l’onglet Lives dès que tu es en direct.
              </p>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                TikTok
              </label>
              <input
                name="tiktokUsername"
                type="text"
                defaultValue={user.tiktokUsername ?? ""}
                placeholder="pseudo_tiktok"
                className="w-full px-4 py-3"
              />
              <p className="neon-text-muted mt-2 text-xs leading-5">
                Renseigne ton pseudo (ou le lien de ton profil) pour apparaître
                dans l’onglet Lives.
              </p>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Instagram
              </label>
              <input
                name="instagramUsername"
                type="text"
                defaultValue={user.instagramUsername ?? ""}
                placeholder="pseudo_insta"
                className="w-full px-4 py-3"
              />
              <p className="neon-text-muted mt-2 text-xs leading-5">
                Renseigne ton pseudo (ou le lien de ton profil) pour apparaître
                dans l’onglet Lives.
              </p>
            </div>

            <div className="md:col-span-2 grid gap-3 md:grid-cols-2">
              <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                <input
                  name="micAvailable"
                  type="checkbox"
                  defaultChecked={user.micAvailable}
                  className="h-4 w-4"
                />
                <span className="text-sm text-white">Micro disponible</span>
              </label>

              <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                <input
                  name="whatsappOptIn"
                  type="checkbox"
                  defaultChecked={user.whatsappOptIn}
                  className="h-4 w-4"
                />
                <span className="text-sm text-white">
                  J’accepte les notifications WhatsApp
                </span>
              </label>
            </div>

            <div className="md:col-span-2">
              <button type="submit" className="neon-button w-full px-4 py-3">
                Enregistrer les modifications
              </button>
            </div>
          </form>
        </div>

        {/* ===================== */}
        {/* NOTIFICATIONS PUSH */}
        {/* ===================== */}
        <div className="neon-card p-6 md:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pink-300/75">
            Notifications
          </p>
          <h3 className="mt-2 text-xl font-bold text-white">Notifications push</h3>
          <p className="neon-text-muted mt-2 text-sm leading-6">
            En plus des alertes visibles dans l’appli (🔔), reçois une
            notification directement sur ton appareil quand les équipes sont
            générées, qu’un tournoi est publié ou qu’un admin fait une annonce.
          </p>
          <div className="mt-4">
            <PushOptIn vapidPublicKey={getVapidPublicKey()} />
          </div>
        </div>

        {/* ===================== */}
        {/* INSTALLER L'APPLICATION */}
        {/* ===================== */}
        <div className="neon-card p-6 md:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300/75">
            Application
          </p>
          <h3 className="mt-2 text-xl font-bold text-white">Installer l’application</h3>
          <p className="neon-text-muted mt-2 text-sm leading-6">
            Ajoute CHAMA sur ton écran d’accueil pour l’ouvrir comme une
            application, sans passer par le navigateur.
          </p>
          <div className="mt-4">
            <InstallAppButton />
          </div>
        </div>

        {/* ===================== */}
        {/* DISCORD */}
        {/* ===================== */}
        <div className="neon-card p-6 md:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-300/75">
            Discord
          </p>
          <h3 className="mt-2 text-xl font-bold text-white">Connexion Discord</h3>
          <p className="neon-text-muted mt-2 text-sm leading-6">
            Connecte ton compte Discord pour être reconnu automatiquement et
            placé dans le bon vocal quand un admin génère les équipes.
          </p>

          {isDiscordConnected ? (
            <p className="mt-4 text-sm font-medium text-emerald-400">
              Discord connecté avec succès.
            </p>
          ) : null}

          {isDiscordDisconnected ? (
            <p className="mt-4 text-sm font-medium text-amber-300">
              Discord déconnecté.
            </p>
          ) : null}

          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-white/8 bg-white/2 p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/20 bg-indigo-400/10">
              <SiDiscord className="h-5 w-5 text-indigo-300" />
            </span>

            <div className="min-w-0 flex-1">
              {user.discordUserId ? (
                <>
                  <p className="truncate text-sm font-semibold text-white">
                    Connecté : {user.discordUsername ?? "Compte Discord"}
                  </p>
                  <p className="neon-text-muted mt-0.5 text-xs">
                    ID Discord vérifié
                  </p>
                </>
              ) : (
                <p className="truncate text-sm font-semibold text-white/70">
                  Aucun compte Discord connecté
                </p>
              )}
            </div>

            {user.discordUserId ? (
              <form action={disconnectDiscord}>
                <button type="submit" className="neon-button-secondary px-4 py-2.5 text-sm">
                  Déconnecter
                </button>
              </form>
            ) : discordConfigured ? (
              <Link href="/api/discord/connect" className="neon-button px-4 py-2.5 text-sm">
                Connecter
              </Link>
            ) : (
              <span className="text-xs text-white/40">Indisponible</span>
            )}
          </div>
        </div>

        {/* ===================== */}
        {/* MOT DE PASSE */}
        {/* ===================== */}
        <div className="neon-card p-6 md:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pink-300/75">
            Sécurité
          </p>
          <h3 className="mt-2 text-xl font-bold text-white">Changer mon mot de passe</h3>
          <p className="neon-text-muted mt-2 text-sm">
            Saisis ton mot de passe actuel puis le nouveau (minimum 8 caractères).
          </p>

          <form action={updatePassword} className="mt-6 grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Mot de passe actuel
              </label>
              <input
                name="currentPassword"
                type="password"
                required
                className="w-full px-4 py-3"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Nouveau mot de passe
              </label>
              <input
                name="newPassword"
                type="password"
                required
                minLength={8}
                className="w-full px-4 py-3"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-white">
                Confirmer le nouveau mot de passe
              </label>
              <input
                name="confirmPassword"
                type="password"
                required
                minLength={8}
                className="w-full px-4 py-3"
              />
            </div>

            <div className="md:col-span-3">
              <button type="submit" className="neon-button-secondary w-full px-4 py-3">
                Mettre à jour le mot de passe
              </button>
            </div>
          </form>
        </div>
      </div>
    </SiteShell>
  );
}
