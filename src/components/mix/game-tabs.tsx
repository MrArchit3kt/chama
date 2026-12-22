import Link from "next/link";
import type { MixOverview } from "@/server/mix/mix-overview";

/** Choix du jeu (une pastille par jeu actif, point vert = mix généré aujourd'hui). */
export function GameTabs({ overview, basePath }: { overview: MixOverview; basePath: string }) {
  if (overview.games.length <= 1) return null;

  return (
    <nav className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" aria-label="Jeu">
      {overview.games.map((game) => (
        <Link
          key={game.key}
          href={`${basePath}?jeu=${game.slug}`}
          className="chip"
          data-active={overview.game?.key === game.key}
          scroll={false}
        >
          {game.label}
          {game.hasSessionToday ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-label="mix du jour" /> : null}
        </Link>
      ))}
    </nav>
  );
}
