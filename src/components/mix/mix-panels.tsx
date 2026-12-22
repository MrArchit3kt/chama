import Link from "next/link";
import { Settings2, Sparkles, UserPlus, UserRoundPlus, X } from "lucide-react";
import { toggleGameQueue } from "@/server/mix/toggle-game-queue";
import { generateMix, generateMixFromAdminPanel } from "@/server/mix/generate-mix";
import { addPlayerToPool } from "@/server/mix/add-player-to-pool";
import { removePlayerFromPool } from "@/server/mix/remove-player-from-pool";
import { createTempPlayer } from "@/server/mix/create-temp-player";
import { GroupPhotoSync } from "@/components/mix/group-photo-sync";
import type { MixOverview } from "@/server/mix/mix-overview";

/**
 * Carte "Ma file" : le joueur voit s'il est dans la file du jeu affiché et
 * la rejoint / la quitte d'un seul bouton. Retour sur la page d'origine.
 */
export function QueuePanel({
  overview,
  returnTo,
  nested = false,
}: {
  overview: MixOverview;
  returnTo: "home" | "equipes";
  /** Affiché à l'intérieur d'une autre carte (accueil) : cadre plus discret. */
  nested?: boolean;
}) {
  const { game, me, pool } = overview;
  if (!game || !me) return null;

  return (
    <section className={nested ? "neon-card-soft p-4" : "neon-card p-4 md:p-5"}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">{game.label}</p>
          <p className="mt-0.5 font-bold text-white">
            {me.inQueue ? "Tu es dans la file ✅" : "Tu joues ce soir ?"}
          </p>
          <p className="neon-text-muted text-sm">
            {pool.length} joueur{pool.length > 1 ? "s" : ""} dans la file
            {me.managingAdminName ? ` · géré par ${me.managingAdminName}` : ""}
          </p>
        </div>
        <form action={toggleGameQueue} className="shrink-0">
          <input type="hidden" name="game" value={game.key} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <button type="submit" className={`${me.inQueue ? "neon-button-secondary" : "neon-button"} px-4 py-3 text-sm`}>
            {me.inQueue ? "Quitter" : "Je suis prêt"}
          </button>
        </form>
      </div>

      {me.canGenerate ? (
        <form action={generateMix} className="mt-3">
          <input type="hidden" name="game" value={game.key} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <button type="submit" className="neon-button-secondary w-full px-4 py-3 text-sm">
            <Sparkles className="h-4 w-4" /> Générer les équipes (aucun admin en ligne)
          </button>
        </form>
      ) : null}
    </section>
  );
}

const RL_RANKS = [
  ["BRONZE", "Bronze"],
  ["SILVER", "Argent"],
  ["GOLD", "Or"],
  ["PLATINUM", "Platine"],
  ["DIAMOND", "Diamant"],
  ["CHAMPION", "Champion"],
  ["GRAND_CHAMPION", "Grand Champion"],
  ["SSL", "SSL"],
] as const;

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-sm font-bold text-white">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-400/15 text-xs font-extrabold text-amber-300">
          {n}
        </span>
        {title}
      </p>
      {children}
    </div>
  );
}

/**
 * Panneau admin du mix, en 3 étapes :
 * 1. photo du groupe -> la file est mise à jour (présents dedans, absents dehors) ;
 * 2. vérification de la file : retirer, ajouter un inscrit ou un invité ;
 * 3. génération, uniquement quand l'admin clique.
 */
export function AdminMixPanel({ overview, aiPhotoReading }: { overview: MixOverview; aiPhotoReading: boolean }) {
  const { game, admin, pool, distribution } = overview;
  if (!game || !admin) return null;

  const blockedBy = admin.generatorName && !admin.generatorIsMe ? admin.generatorName : null;
  const needsFormat = game.key === "VERSUS" || game.key === "ROCKET_LEAGUE";

  return (
    <section className="neon-card p-4 md:p-5" id="photo">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Admin · {game.label}</p>
          <h2 className="mt-0.5 text-lg font-extrabold text-white">Préparer le mix</h2>
        </div>
        <Link href={game.adminPath} className="btn-ghost shrink-0 px-3 py-2 text-xs">
          <Settings2 className="h-4 w-4" /> Réglages
        </Link>
      </div>

      {admin.canManage ? (
        <div className="mt-4">
          <Step n={1} title="Photo du groupe" />
          <div className="mt-2.5">
            <GroupPhotoSync key={game.key} game={game.key} gameLabel={game.label} aiPhotoReading={aiPhotoReading} />
          </div>
        </div>
      ) : null}

      <div className={admin.canManage ? "mt-4 border-t border-white/[0.07] pt-4" : "mt-4"}>
        <Step n={admin.canManage ? 2 : 1} title="Vérifier la file">
          <span className="text-xs font-semibold text-white/55">
            {pool.length} joueur{pool.length > 1 ? "s" : ""}
          </span>
        </Step>

        {pool.length === 0 ? (
          <p className="neon-text-muted mt-2 text-sm">Personne dans la file pour le moment.</p>
        ) : (
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {pool.map((p) => (
              <li
                key={`${p.kind}-${p.id}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.05] py-0.5 pl-3 pr-0.5 text-sm text-white/90"
              >
                <span className="truncate">{p.name}</span>
                {p.kind === "TEMP" ? (
                  <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-sky-300/80">invité</span>
                ) : null}
                {admin.canManage ? (
                  <form action={removePlayerFromPool} className="shrink-0">
                    <input type="hidden" name="game" value={game.key} />
                    <input type="hidden" name="returnTo" value="equipes" />
                    <input type="hidden" name={p.kind === "USER" ? "userId" : "tempPlayerId"} value={p.id} />
                    <button
                      type="submit"
                      aria-label={`Retirer ${p.name} de la file`}
                      title="Retirer de la file"
                      className="grid h-7 w-7 place-items-center rounded-full text-white/45 transition hover:bg-rose-500/20 hover:text-rose-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <span className="w-2" />
                )}
              </li>
            ))}
          </ul>
        )}

        {admin.canManage ? (
          <div className="mt-3 grid gap-2">
            <form action={addPlayerToPool} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <input type="hidden" name="game" value={game.key} />
              <input type="hidden" name="returnTo" value="equipes" />
              <select
                name="userId"
                required
                defaultValue=""
                className="w-full px-3 py-2.5 text-sm"
                aria-label="Joueur inscrit à ajouter à la file"
              >
                <option value="" disabled>
                  Ajouter un joueur inscrit…
                </option>
                {admin.addablePlayers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
              <button type="submit" className="neon-button-secondary shrink-0 px-3.5 py-2.5 text-sm">
                <UserPlus className="h-4 w-4" /> Ajouter
              </button>
            </form>

            <form action={createTempPlayer} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <input type="hidden" name="game" value={game.key} />
              <input type="hidden" name="returnTo" value="equipes" />
              <input
                name="nickname"
                required
                minLength={2}
                maxLength={40}
                placeholder="Pseudo d’un invité (sans compte)"
                className={`w-full px-3 py-2.5 text-sm ${game.key === "ROCKET_LEAGUE" ? "col-span-2" : ""}`}
                aria-label="Pseudo de l’invité à ajouter"
              />
              {game.key === "ROCKET_LEAGUE" ? (
                <select name="rocketLeagueRank" required defaultValue="" className="w-full px-3 py-2.5 text-sm" aria-label="Rang Rocket League">
                  <option value="" disabled>
                    Rang…
                  </option>
                  {RL_RANKS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              ) : null}
              <button type="submit" className="neon-button-secondary shrink-0 px-3.5 py-2.5 text-sm">
                <UserRoundPlus className="h-4 w-4" /> Invité
              </button>
            </form>
          </div>
        ) : (
          <p className="neon-text-muted mt-3 text-sm">Tu peux voir la file, mais pas la modifier (permission « Gérer les mix »).</p>
        )}
      </div>

      {admin.canManage ? (
        <form action={generateMixFromAdminPanel} className="mt-4 border-t border-white/[0.07] pt-4">
          <Step n={3} title="Générer" />
          <input type="hidden" name="game" value={game.key} />
          <button
            type="submit"
            disabled={!distribution || Boolean(blockedBy)}
            className="neon-button mt-2.5 w-full px-4 py-3.5 text-base"
          >
            <Sparkles className="h-5 w-5" /> Générer les équipes
          </button>
          <p className={`mt-1.5 text-xs ${distribution ? "text-white/55" : "text-amber-300"}`}>
            {distribution
              ? `${pool.length} joueurs → ${distribution}`
              : pool.length === 0
                ? "La file est vide."
                : needsFormat
                  ? "Impossible avec ce nombre de joueurs, ou format pas encore choisi (Réglages)."
                  : "Nombre de joueurs impossible à répartir : ajoute ou retire quelqu’un."}
          </p>
          {blockedBy ? (
            <p className="mt-1 text-xs text-amber-300">{blockedBy} est désigné générateur pour ce jeu : c’est lui qui lance la génération.</p>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
