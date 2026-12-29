import { MIX_PATH_VISIBILITY_KEY, type MixVisibility } from "@/lib/nav-links";

/**
 * Modules activés sur le site. Type sans dépendance serveur : passé tel
 * quel (objet de booléens, sérialisable) aux composants clients comme la
 * navigation. La lecture en base vit dans site-features.ts (server-only).
 */
export type SiteFeatures = {
  feed: boolean;
  ratings: boolean;
  ranking: boolean;
  points: boolean;
  lives: boolean;
  gta6: boolean;
  badges: boolean;
  discord: boolean;
  socials: boolean;
  contact: boolean;
  competitions: boolean;
  registrations: boolean;
  requireApproval: boolean;
  mix: MixVisibility;
};

/** Page -> module qui la conditionne (navigation et garde-fous). */
export const PATH_FEATURE: Record<string, keyof Omit<SiteFeatures, "mix" | "requireApproval" | "registrations">> = {
  "/classement": "ranking",
  "/points": "points",
  "/admin/points": "points",
  "/admin/tournaments": "points",
  "/lives": "lives",
  "/gta6": "gta6",
  "/admin/badges": "badges",
  "/admin/discord": "discord",
  "/socials": "socials",
  "/contact": "contact",
  "/admin/contact": "contact",
  "/tournois": "competitions",
  "/admin/tournois": "competitions",
};

/**
 * Lien de menu visible si son module est activé et, pour une page de jeu
 * (ou son admin), si ce jeu est proposé. Utilisé par la barre latérale,
 * le menu mobile et l'en-tête : un module désactivé disparaît partout.
 */
export function isNavLinkVisible(href: string, features: SiteFeatures): boolean {
  const path = href.split(/[?#]/)[0];
  const feature = PATH_FEATURE[path];
  if (feature && !features[feature]) return false;
  // "/admin/mix/bo7" suit la même règle que "/bo7" (ranked : "/ranked").
  const playerPath = path === "/admin/mix/warzone-ranked" ? "/ranked" : path.replace(/^\/admin\/mix/, "");
  const mixKey = MIX_PATH_VISIBILITY_KEY[playerPath];
  if (mixKey && !features.mix[mixKey]) return false;
  return true;
}
