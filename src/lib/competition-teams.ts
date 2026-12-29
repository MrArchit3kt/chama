/**
 * Composition des équipes d'un match / tournoi (module pur, testé).
 *
 * - Tirage au sort : les inscrits sont mélangés puis répartis en équipes
 *   équilibrées (ex. 10 joueurs en quatuor => 4 + 3 + 3, pas 4 + 4 + 2).
 * - Équipes libres : les équipes déjà formées par les joueurs sont
 *   gardées ; les inscrits seuls complètent d'abord les équipes
 *   incomplètes, puis forment de nouvelles équipes avec les restants.
 */

export const TEAM_SIZE_LABELS: Record<number, string> = { 1: "Solo", 2: "Duo", 3: "Trio", 4: "Quatuor" };

export function teamSizeLabel(size: number): string {
  return TEAM_SIZE_LABELS[size] ?? `${size} joueurs`;
}

export function shuffle<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Répartit `items` en ceil(n / teamSize) équipes dont les tailles diffèrent d'au plus 1. */
export function splitBalanced<T>(items: readonly T[], teamSize: number): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, Math.floor(teamSize));
  const count = Math.ceil(items.length / size);
  const teams: T[][] = Array.from({ length: count }, () => []);
  items.forEach((item, i) => teams[i % count].push(item));
  return teams;
}

export function buildRandomTeams<T>(players: readonly T[], teamSize: number, rand: () => number = Math.random): T[][] {
  return splitBalanced(shuffle(players, rand), teamSize);
}

/**
 * Complète les équipes existantes avec les joueurs seuls, puis regroupe
 * le reste en nouvelles équipes équilibrées.
 */
export function planTeamCompletion<T>(
  existing: readonly { id: string; size: number }[],
  solos: readonly T[],
  teamSize: number,
  rand: () => number = Math.random,
): { additions: { teamId: string; players: T[] }[]; newTeams: T[][] } {
  const pool = shuffle(solos, rand);
  const additions: { teamId: string; players: T[] }[] = [];

  // Les équipes les moins remplies d'abord, ordre aléatoire à égalité.
  const open = shuffle(existing.filter((t) => t.size < teamSize), rand).sort((a, b) => a.size - b.size);
  for (const team of open) {
    if (pool.length === 0) break;
    const players = pool.splice(0, teamSize - team.size);
    additions.push({ teamId: team.id, players });
  }

  return { additions, newTeams: splitBalanced(pool, teamSize) };
}

/** Noms « Équipe N » qui ne sont pas déjà pris dans l'événement. */
export function nextTeamNames(taken: readonly string[], count: number): string[] {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  const names: string[] = [];
  for (let i = 1; names.length < count; i += 1) {
    const name = `Équipe ${i}`;
    if (!used.has(name.toLowerCase())) {
      names.push(name);
      used.add(name.toLowerCase());
    }
  }
  return names;
}

/** Rend un nom unique en ajoutant « (2) », « (3) »… si besoin. */
export function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i += 1) name = `${base} (${i})`;
  taken.add(name.toLowerCase());
  return name;
}
