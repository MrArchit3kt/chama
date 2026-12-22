/**
 * Infos d'affichage des jeux de mix, sans accès DB : importable aussi bien
 * côté serveur que depuis un composant client (accueil, synchro photo).
 *
 * `slug` sert de valeur au paramètre `?jeu=` de l'accueil (lisible et
 * stable), `playerPath` / `adminPath` sont les pages historiques de chaque
 * jeu, toujours en place pour le détail (stats, gestion avancée).
 */

export type MixGameKey = "WARZONE" | "WARZONE_RANKED" | "BO7" | "ROCKET_LEAGUE" | "VERSUS";

export type MixGameInfo = {
  key: MixGameKey;
  slug: string;
  label: string;
  playerPath: string;
  adminPath: string;
};

export const MIX_GAMES: MixGameInfo[] = [
  {
    key: "WARZONE",
    slug: "warzone",
    label: "Décontracté",
    playerPath: "/warzone",
    adminPath: "/admin/mix/warzone",
  },
  {
    key: "WARZONE_RANKED",
    slug: "ranked",
    label: "Ranked",
    playerPath: "/ranked",
    adminPath: "/admin/mix/warzone-ranked",
  },
  {
    key: "VERSUS",
    slug: "versus",
    label: "Versus",
    playerPath: "/versus",
    adminPath: "/admin/mix/versus",
  },
  {
    key: "BO7",
    slug: "bo7",
    label: "BO7",
    playerPath: "/bo7",
    adminPath: "/admin/mix/bo7",
  },
  {
    key: "ROCKET_LEAGUE",
    slug: "rocket-league",
    label: "Rocket League",
    playerPath: "/rocket-league",
    adminPath: "/admin/mix/rocket-league",
  },
];

export function isMixGameKey(value: unknown): value is MixGameKey {
  return typeof value === "string" && MIX_GAMES.some((g) => g.key === value);
}

export function mixGameFromKey(key: MixGameKey): MixGameInfo {
  return MIX_GAMES.find((g) => g.key === key) ?? MIX_GAMES[0];
}

export function mixGameFromSlug(slug: string | null | undefined): MixGameInfo | null {
  if (!slug) return null;
  return MIX_GAMES.find((g) => g.slug === slug) ?? null;
}

/** Champ booléen de User qui indique la présence dans la file du jeu. */
export const MIX_USER_QUEUE_FIELD = {
  WARZONE: "isAvailableForWarzoneMix",
  WARZONE_RANKED: "isAvailableForWarzoneRankedMix",
  BO7: "isAvailableForBO7Mix",
  ROCKET_LEAGUE: "isAvailableForRocketLeagueMix",
  VERSUS: "isAvailableForVersusMix",
} as const satisfies Record<MixGameKey, string>;

/**
 * Les 5 drapeaux de file, à étaler dans un `select` Prisma : une clé
 * calculée (`[champ]: true`) ferait perdre son typage au résultat.
 */
export const MIX_QUEUE_FLAGS_SELECT = {
  isAvailableForWarzoneMix: true,
  isAvailableForWarzoneRankedMix: true,
  isAvailableForBO7Mix: true,
  isAvailableForRocketLeagueMix: true,
  isAvailableForVersusMix: true,
} as const;

export type MixQueueFlags = { [K in keyof typeof MIX_QUEUE_FLAGS_SELECT]: boolean };

export function isInGameQueue(user: MixQueueFlags, game: MixGameKey): boolean {
  return user[MIX_USER_QUEUE_FIELD[game]];
}

/**
 * URL de retour d'une action admin sur la file (ajout, retrait, invité) :
 * la page Équipes si l'action vient de là (`returnTo=equipes`), sinon la
 * page admin historique du jeu. `query` sans "?" ni "&" (ex. "added=1").
 */
export function mixQueueReturnUrl(game: MixGameKey, returnTo: unknown, query: string): string {
  const info = mixGameFromKey(game);
  if (returnTo === "equipes") return `/equipes?jeu=${info.slug}&${query}`;
  return `${info.adminPath}?${query}`;
}
