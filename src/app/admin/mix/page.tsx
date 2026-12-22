export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { MIX_GAMES } from "@/lib/mix-games";

/**
 * Entrée unique "Mix" du menu admin : ouvre les réglages du jeu demandé
 * (?jeu=slug) ou du premier jeu proposé. Le changement de jeu se fait
 * ensuite sur la page (barre AdminMixGameTabs).
 */
export default async function AdminMixPage({ searchParams }: { searchParams: Promise<{ jeu?: string }> }) {
  const admin = await requireAdmin("mix");
  if (!admin) redirect("/");

  const { jeu } = await searchParams;
  const features = await getSiteFeatures();
  const enabled = MIX_GAMES.filter((g) => features.mix[g.key]);
  const target = enabled.find((g) => g.slug === jeu) ?? enabled[0] ?? MIX_GAMES[0];
  redirect(target.adminPath);
}
