import { Crown } from "lucide-react";
import type { OverviewTeam } from "@/server/mix/mix-overview";

/**
 * Équipes d'un mix, en cartes simples : la sienne en premier et mise en
 * avant, l'hôte (celui qu'on rejoint) signalé par une couronne.
 */
export function TeamsGrid({ teams, compact = false }: { teams: OverviewTeam[]; compact?: boolean }) {
  return (
    <div className={`grid grid-cols-1 gap-3 ${compact ? "" : "sm:grid-cols-2 2xl:grid-cols-3"}`}>
      {teams.map((team) => (
        <article
          key={team.id}
          className={`min-w-0 rounded-2xl border p-4 ${
            team.isMine
              ? "border-[rgba(var(--theme-2-rgb),0.45)] bg-[rgba(var(--theme-1-rgb),0.10)]"
              : "border-white/[0.08] bg-white/[0.03]"
          }`}
        >
          <header className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white/45">Équipe {team.number}</p>
              <h3 className="truncate font-bold text-white">{team.name}</h3>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {team.isMine ? <span className="neon-badge">Ton équipe</span> : null}
              {team.result ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    team.result === "WIN" ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-300"
                  }`}
                >
                  {team.result === "WIN" ? "Victoire" : "Défaite"}
                </span>
              ) : null}
            </div>
          </header>

          <ul className="mt-3 grid grid-cols-1 gap-1.5">
            {team.members.map((member) => (
              <li key={member.id} className="flex items-center gap-2.5 rounded-xl bg-black/20 px-2.5 py-2">
                <span className="avatar h-8 w-8 text-xs">{member.name.slice(0, 1)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className={`truncate text-sm font-semibold ${member.isMe ? "accent-text" : "text-white"}`}>
                      {member.name}
                      {member.isMe ? " (toi)" : ""}
                    </span>
                    {member.isHost ? (
                      <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-label="Hôte de la partie" />
                    ) : null}
                  </span>
                  {member.gameName && member.gameName !== member.name ? (
                    <span className="block truncate text-xs text-white/45">{member.gameName}</span>
                  ) : null}
                </span>
                {member.isGuest ? (
                  <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-white/55">
                    Invité
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
