/**
 * Logique pure de répartition des équipes de mix : aucun accès DB, aucun
 * import Next/Prisma. Isolée ici pour être testable unitairement (voir
 * mix-logic.test.ts) sans base de données ni requête HTTP — c'est la partie
 * la plus critique de l'app (une régression ici = des équipes déséquilibrées
 * ou une génération qui plante pour tout le monde).
 */

export type RocketLeagueTeamSizeLock = "TWO" | "THREE";
export type VersusTeamSizeLock = "ONE" | "TWO" | "THREE" | "FOUR";

export function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** WARZONE / BO7 : équipes de 4, complétées par des équipes de 3. */
export function getTeamSizesFourThree(total: number): number[] | null {
  if (total < 3) return null;
  if (total === 5) return null;

  for (let teamsOf4 = Math.floor(total / 4); teamsOf4 >= 0; teamsOf4 -= 1) {
    const remainder = total - teamsOf4 * 4;
    if (remainder % 3 === 0) {
      const teamsOf3 = remainder / 3;
      return [...Array(teamsOf4).fill(4), ...Array(teamsOf3).fill(3)];
    }
  }
  return null;
}

/** WARZONE ranked : strictement des équipes de 3. */
export function getTeamSizesWarzoneRanked(total: number): number[] | null {
  if (total < 3) return null;
  if (total % 3 !== 0) return null;
  return Array(total / 3).fill(3);
}

/**
 * VERSUS : strictement des équipes de taille fixe (format 1v1/2v2/3v3/4v4
 * choisi par un admin, comme Rocket League) — teams contre une team
 * partenaire, aucun banc.
 */
export function getTeamSizesVersus(total: number, teamSize: 1 | 2 | 3 | 4): number[] | null {
  if (total < teamSize) return null;
  if (total % teamSize !== 0) return null;
  return Array(total / teamSize).fill(teamSize);
}

// =======================
// Rocket League ranks
// =======================
export const RL_RANK_ORDER = [
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "DIAMOND",
  "CHAMPION",
  "GRAND_CHAMPION",
  "SSL",
] as const;

export type RLRank = (typeof RL_RANK_ORDER)[number];

export function rankIndex(rank: string): number {
  const idx = RL_RANK_ORDER.indexOf(rank as RLRank);
  return idx === -1 ? -1 : idx;
}

function isValidTeam(team: { rocketLeagueRank: string }[]): boolean {
  const indices = team
    .map((p) => rankIndex(p.rocketLeagueRank))
    .filter((x) => x >= 0);

  if (indices.length !== team.length) return false;

  const min = Math.min(...indices);
  const max = Math.max(...indices);
  return max - min <= 1;
}

function findPair(players: { key: string; rocketLeagueRank: string }[]) {
  for (let a = 0; a < players.length; a += 1) {
    for (let b = a + 1; b < players.length; b += 1) {
      const team = [players[a], players[b]];
      if (isValidTeam(team)) return team;
    }
  }
  return null;
}

function findTrio(players: { key: string; rocketLeagueRank: string }[]) {
  for (let a = 0; a < players.length; a += 1) {
    for (let b = a + 1; b < players.length; b += 1) {
      for (let c = b + 1; c < players.length; c += 1) {
        const team = [players[a], players[b], players[c]];
        if (isValidTeam(team)) return team;
      }
    }
  }
  return null;
}

/**
 * Construit les équipes Rocket League (strict) :
 * - taille d'équipe imposée (2 ou 3) via le lock admin
 * - écart max de 1 palier de rang dans une équipe
 * - le nombre de joueurs doit être divisible par la taille d'équipe
 */
export function buildRocketLeagueTeams(
  players: { key: string; rocketLeagueRank: string }[],
  teamSize: 2 | 3,
): { key: string; rocketLeagueRank: string }[][] | null {
  const sorted = [...players].sort(
    (a, b) => rankIndex(a.rocketLeagueRank) - rankIndex(b.rocketLeagueRank),
  );

  if (sorted.some((p) => rankIndex(p.rocketLeagueRank) === -1)) return null;
  if (sorted.length % teamSize !== 0) return null;

  const teams: { key: string; rocketLeagueRank: string }[][] = [];

  let i = 0;
  while (i < sorted.length) {
    const slice = sorted.slice(i, i + teamSize);
    if (slice.length < teamSize) return null;

    const min = rankIndex(slice[0].rocketLeagueRank);
    const max = rankIndex(slice[slice.length - 1].rocketLeagueRank);

    if (max - min > 1) {
      const window = sorted.slice(i, i + teamSize + 2);
      const candidates = shuffle(window);

      const pick = teamSize === 2 ? findPair(candidates) : findTrio(candidates);

      if (!pick) return null;

      const pickKeys = new Set(pick.map((p) => p.key));
      const remaining = sorted.filter((p) => !pickKeys.has(p.key));

      sorted.length = 0;
      sorted.push(...remaining);

      i = 0;
      teams.length = 0;
      continue;
    }

    teams.push(slice);
    i += teamSize;
  }

  return teams;
}

export function teamSizeFromLock(
  v: RocketLeagueTeamSizeLock | null | undefined,
): 2 | 3 | null {
  if (v === "TWO") return 2;
  if (v === "THREE") return 3;
  return null;
}

export function versusTeamSizeFromLock(
  v: VersusTeamSizeLock | null | undefined,
): 1 | 2 | 3 | 4 | null {
  if (v === "ONE") return 1;
  if (v === "TWO") return 2;
  if (v === "THREE") return 3;
  if (v === "FOUR") return 4;
  return null;
}

// =======================
// Mélange anti-répétition (Warzone, BO7, Ranked, Versus)
// =======================

/**
 * Poids d'une partie selon son ancienneté : la partie précédente compte
 * énormément (on veut éviter de retomber avec les mêmes coéquipiers deux
 * parties d'affilée), les plus anciennes de moins en moins.
 */
export const ANTI_REPEAT_WEIGHTS = [100, 35, 12, 5, 2, 1, 1, 1, 1, 1] as const;

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Historique des coéquipiers : `sessions[0]` = partie la plus récente,
 * chaque partie = liste d'équipes, chaque équipe = clés des joueurs.
 * Renvoie, pour chaque paire de joueurs, la somme des poids des parties
 * où ils étaient dans la même équipe.
 */
export function buildPairHistory(sessions: string[][][], weights: readonly number[] = ANTI_REPEAT_WEIGHTS): Map<string, number> {
  const history = new Map<string, number>();
  sessions.forEach((teams, index) => {
    const weight = weights[index] ?? weights[weights.length - 1] ?? 1;
    for (const team of teams) {
      for (let i = 0; i < team.length; i += 1) {
        for (let j = i + 1; j < team.length; j += 1) {
          const key = pairKey(team[i], team[j]);
          history.set(key, (history.get(key) ?? 0) + weight);
        }
      }
    }
  });
  return history;
}

function pairWeight(history: Map<string, number>, a: string, b: string) {
  return history.get(pairKey(a, b)) ?? 0;
}

/** Coût d'une répartition : somme des poids des paires de coéquipiers déjà vues. */
export function mixCost(teams: string[][], history: Map<string, number>): number {
  let cost = 0;
  for (const team of teams) {
    for (let i = 0; i < team.length; i += 1) {
      for (let j = i + 1; j < team.length; j += 1) cost += pairWeight(history, team[i], team[j]);
    }
  }
  return cost;
}

/** Nombre de paires de coéquipiers qui étaient déjà ensemble dans `previous`. */
export function countRepeatedPairs(teams: string[][], previous: string[][] | undefined): number {
  if (!previous || previous.length === 0) return 0;
  const before = buildPairHistory([previous], [1]);
  let repeats = 0;
  for (const team of teams) {
    for (let i = 0; i < team.length; i += 1) {
      for (let j = i + 1; j < team.length; j += 1) if (before.has(pairKey(team[i], team[j]))) repeats += 1;
    }
  }
  return repeats;
}

function shuffleWith<T>(items: readonly T[], rand: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function chunkBySizes<T>(items: T[], sizes: number[]): T[][] {
  const teams: T[][] = [];
  let cursor = 0;
  for (const size of sizes) {
    teams.push(items.slice(cursor, cursor + size));
    cursor += size;
  }
  return teams;
}

/**
 * Améliore une répartition par échanges de joueurs entre équipes tant
 * qu'un échange fait baisser le coût (les tailles d'équipes ne bougent pas).
 */
function improveBySwaps(teams: string[][], history: Map<string, number>, rand: () => number) {
  const sumWith = (player: string, team: string[], except: string) => {
    let s = 0;
    for (const other of team) if (other !== except && other !== player) s += pairWeight(history, player, other);
    return s;
  };
  for (let pass = 0; pass < 60; pass += 1) {
    let improved = false;
    const order = shuffleWith(
      teams.flatMap((_, i) => teams.map((__, j) => [i, j] as const)).filter(([i, j]) => i < j),
      rand,
    );
    for (const [i, j] of order) {
      for (let x = 0; x < teams[i].length; x += 1) {
        for (let y = 0; y < teams[j].length; y += 1) {
          const a = teams[i][x];
          const b = teams[j][y];
          const delta =
            sumWith(b, teams[i], a) - sumWith(a, teams[i], a) + (sumWith(a, teams[j], b) - sumWith(b, teams[j], b));
          if (delta < 0) {
            teams[i][x] = b;
            teams[j][y] = a;
            improved = true;
          }
        }
      }
    }
    if (!improved) break;
  }
}

/**
 * Répartit `players` en équipes de tailles `sizes` (dans cet ordre) en
 * évitant au maximum de remettre ensemble des joueurs qui étaient
 * coéquipiers récemment. Sans historique : simple tirage au sort.
 * Plusieurs départs aléatoires + échanges : à coût égal, le hasard
 * décide, donc deux générations de suite ne donnent pas les mêmes équipes.
 */
export function buildMixedTeams(
  players: string[],
  sizes: number[],
  history: Map<string, number>,
  options: { restarts?: number; rand?: () => number } = {},
): string[][] {
  const rand = options.rand ?? Math.random;
  if (history.size === 0) return chunkBySizes(shuffleWith(players, rand), sizes);

  const restarts = options.restarts ?? 40;
  let best: string[][] | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let r = 0; r < restarts; r += 1) {
    const teams = chunkBySizes(shuffleWith(players, rand), sizes);
    improveBySwaps(teams, history, rand);
    const cost = mixCost(teams, history);
    if (cost < bestCost) {
      best = teams;
      bestCost = cost;
      if (cost === 0) break;
    }
  }
  return best ?? chunkBySizes(shuffleWith(players, rand), sizes);
}

/** Hôte de l'équipe : de préférence quelqu'un qui n'était pas hôte à la partie précédente. */
export function pickHostIndex(team: string[], previousHosts: Set<string>, rand: () => number = Math.random): number {
  if (team.length === 0) return 0;
  const candidates = team.map((key, i) => ({ key, i })).filter((p) => !previousHosts.has(p.key));
  const pool = candidates.length > 0 ? candidates : team.map((key, i) => ({ key, i }));
  return pool[Math.floor(rand() * pool.length)].i;
}

/**
 * Regroupe les générations récentes (triées de la plus récente à la plus
 * ancienne) en « parties » : une génération refaite moins de
 * `rerollMinutes` après la précédente (nouveau joueur, reroll…) n'a pas
 * été jouée, elle compte donc dans la même partie que celle qui l'a remplacée.
 */
export function groupRecentGames<T extends { createdAt: Date }>(sessions: T[], rerollMinutes = 15): T[][] {
  const groups: T[][] = [];
  let newer: Date | null = null;
  for (const session of sessions) {
    const sameGame = newer !== null && newer.getTime() - session.createdAt.getTime() < rerollMinutes * 60_000;
    if (sameGame && groups.length > 0) groups[groups.length - 1].push(session);
    else groups.push([session]);
    newer = session.createdAt;
  }
  return groups;
}

/** Heures pendant lesquelles une session de la veille reste gardée (soirée qui passe minuit). */
export const MIX_OVERNIGHT_GRACE_HOURS = 6;

/**
 * Date avant laquelle les sessions de mix sont purgées : minuit (heure du
 * serveur), sauf pendant les premières heures de la journée où l'on garde
 * encore les sessions de moins de MIX_OVERNIGHT_GRACE_HOURS.
 */
export function mixCleanupCutoff(now: Date, graceHours = MIX_OVERNIGHT_GRACE_HOURS): Date {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const graceLimit = new Date(now.getTime() - graceHours * 3_600_000);
  return graceLimit < startOfToday ? graceLimit : startOfToday;
}
