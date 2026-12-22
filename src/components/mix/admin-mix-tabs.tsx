import Link from "next/link";
import { UsersRound } from "lucide-react";
import { getSiteFeatures } from "@/lib/site-features";
import { MIX_GAMES, mixGameFromKey, type MixGameKey } from "@/lib/mix-games";

/**
 * Haut des pages de réglages du mix (admin) : choix du mode de jeu sur la
 * page elle-même — un seul lien "Mix" dans le menu admin au lieu d'un lien
 * par jeu — et raccourci vers la préparation du mix du jour.
 */
export async function AdminMixGameTabs({ current }: { current: MixGameKey }) {
  const features = await getSiteFeatures();
  const games = MIX_GAMES.filter((g) => features.mix[g.key] || g.key === current);
  const { slug } = mixGameFromKey(current);

  return (
    <div className="neon-card p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Admin · Mix</p>
          <p className="mt-0.5 text-sm text-white/60">Choisis le mode de jeu à régler.</p>
        </div>
        <Link href={`/equipes?jeu=${slug}#photo`} className="neon-button-secondary px-4 py-2.5 text-sm">
          <UsersRound className="h-4 w-4" /> Photo du groupe et génération
        </Link>
      </div>
      <nav className="no-scrollbar mt-3 flex gap-2 overflow-x-auto" aria-label="Mode de jeu">
        {games.map((g) => (
          <Link
            key={g.key}
            href={g.adminPath}
            className="chip shrink-0"
            data-active={g.key === current}
            aria-current={g.key === current ? "page" : undefined}
          >
            {g.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
