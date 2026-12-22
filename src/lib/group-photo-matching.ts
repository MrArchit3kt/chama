/**
 * Rapprochement entre les pseudos lus sur une photo du groupe (ou collés à
 * la main) et les joueurs inscrits / invités existants. Module pur (aucun
 * accès DB, aucune dépendance serveur) : testé dans group-photo-matching.test.ts
 * et utilisé par la synchro de file côté serveur.
 *
 * Principe : chaque pseudo détecté est comparé à TOUS les pseudos connus de
 * chaque joueur (nom affiché, @, pseudo Warzone, Activision ID, Discord),
 * après normalisation (casse, accents, tag de clan, suffixe #1234567...).
 * Les correspondances sont ensuite attribuées de la meilleure à la moins
 * bonne, un joueur ne pouvant être reconnu qu'une seule fois. Ce qui ne
 * correspond à personne devient un invité (réutilisé s'il existe déjà).
 */

export type MatchablePlayer = {
  id: string;
  displayName: string;
  username: string;
  warzoneUsername?: string | null;
  activisionId?: string | null;
  discordUsername?: string | null;
};

export type MatchableGuest = {
  id: string;
  nickname: string;
};

export type DetectedName =
  | {
      raw: string;
      kind: "PLAYER";
      playerId: string;
      /** SURE = même pseudo (à la casse/aux accents près), PROBABLE = très proche. */
      confidence: "SURE" | "PROBABLE";
      score: number;
    }
  | {
      raw: string;
      kind: "GUEST";
      /** Pseudo nettoyé, prêt à être utilisé comme nom d'invité. */
      nickname: string;
      /** Invité déjà connu pour ce jeu (à remettre dans la file plutôt qu'à recréer). */
      guestId: string | null;
    };

/** Score à partir duquel une correspondance est considérée comme certaine. */
export const SURE_SCORE = 0.95;
/** Score minimal pour proposer un joueur inscrit plutôt qu'un invité. */
export const PROBABLE_SCORE = 0.78;

const MAX_NICKNAME_LENGTH = 40;

/**
 * Nettoie un pseudo lu tel quel : retire les tags de clan entre crochets ou
 * accolades, le suffixe numérique d'un Activision ID (#1234567), les
 * espaces superflus. Garde la casse : c'est ce qui sera affiché.
 */
export function cleanDetectedName(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, " ")
    .replace(/#\d{3,}\s*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NICKNAME_LENGTH);
}

/** Forme de comparaison : minuscules, sans accents, uniquement a-z et 0-9. */
export function normalizeName(value: string): string {
  return cleanDetectedName(value)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Confusions classiques de lecture (photo d'écran, police de jeu) :
 * 0/o, 1/l/i, 5/s, 8/b... Appliqué des DEUX côtés de la comparaison, donc
 * sans effet sur deux pseudos réellement identiques.
 */
export function foldLookalikes(normalized: string): string {
  return normalized
    .replace(/0/g, "o")
    .replace(/[1i|]/g, "l")
    .replace(/5/g, "s")
    .replace(/8/g, "b")
    .replace(/rn/g, "m")
    .replace(/vv/g, "w");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

/** Similarité 0..1 entre deux pseudos bruts (1 = identiques après normalisation). */
export function nameSimilarity(rawA: string, rawB: string): number {
  const a = normalizeName(rawA);
  const b = normalizeName(rawB);
  if (a.length < 2 || b.length < 2) return 0;
  if (a === b) return 1;

  const fa = foldLookalikes(a);
  const fb = foldLookalikes(b);
  if (fa === fb) return 0.97;

  const shorter = Math.min(fa.length, fb.length);
  const longer = Math.max(fa.length, fb.length);

  // En dessous de 4 caractères, seule l'égalité compte : "max" ne doit pas
  // reconnaître "maxime", ni "jo" reconnaître "joe".
  if (shorter < 4) return 0;

  let score = 1 - levenshtein(fa, fb) / longer;

  // Pseudo lu tronqué ou complété (ex. "dylan" sur la photo, "dylan93" en
  // base) : contenu l'un dans l'autre, pondéré par l'écart de longueur.
  if (fa.includes(fb) || fb.includes(fa)) {
    score = Math.max(score, 0.6 + 0.35 * (shorter / longer));
  }

  return score;
}

function playerAliases(player: MatchablePlayer): string[] {
  return [
    player.displayName,
    player.username,
    player.warzoneUsername,
    player.activisionId,
    player.discordUsername,
  ].filter((alias): alias is string => typeof alias === "string" && alias.trim().length > 0);
}

function bestScoreForPlayer(name: string, player: MatchablePlayer): number {
  let best = 0;
  for (const alias of playerAliases(player)) {
    const score = nameSimilarity(name, alias);
    if (score > best) best = score;
    if (best === 1) break;
  }
  return best;
}

/**
 * Retire les doublons (même pseudo normalisé lu deux fois) et les lignes
 * vides ou trop courtes, en gardant l'ordre d'apparition.
 */
export function dedupeDetectedNames(rawNames: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawNames) {
    const trimmed = raw.replace(/\s+/g, " ").trim();
    const key = normalizeName(trimmed);
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }

  return result;
}

export function matchDetectedNames(
  rawNames: readonly string[],
  players: readonly MatchablePlayer[],
  guests: readonly MatchableGuest[] = [],
): DetectedName[] {
  const names = dedupeDetectedNames(rawNames);

  // Toutes les paires (pseudo lu, joueur) au-dessus du seuil, de la plus
  // sûre à la moins sûre : attribution gloutonne, chaque joueur et chaque
  // pseudo ne servent qu'une fois. Ainsi, si "Dylan" et "Dylan93" sont tous
  // deux sur la photo, chacun récupère son propre compte.
  const candidates: { nameIndex: number; playerId: string; score: number }[] = [];
  names.forEach((name, nameIndex) => {
    for (const player of players) {
      const score = bestScoreForPlayer(name, player);
      if (score >= PROBABLE_SCORE) {
        candidates.push({ nameIndex, playerId: player.id, score });
      }
    }
  });
  candidates.sort((a, b) => b.score - a.score);

  const playerByName = new Map<number, { playerId: string; score: number }>();
  const usedPlayers = new Set<string>();
  for (const candidate of candidates) {
    if (playerByName.has(candidate.nameIndex) || usedPlayers.has(candidate.playerId)) continue;
    playerByName.set(candidate.nameIndex, { playerId: candidate.playerId, score: candidate.score });
    usedPlayers.add(candidate.playerId);
  }

  const usedGuests = new Set<string>();

  return names.map((raw, nameIndex): DetectedName => {
    const match = playerByName.get(nameIndex);
    if (match) {
      return {
        raw,
        kind: "PLAYER",
        playerId: match.playerId,
        confidence: match.score >= SURE_SCORE ? "SURE" : "PROBABLE",
        score: Math.round(match.score * 100) / 100,
      };
    }

    const nickname = cleanDetectedName(raw) || raw.slice(0, MAX_NICKNAME_LENGTH);
    const guest = guests.find(
      (g) => !usedGuests.has(g.id) && nameSimilarity(g.nickname, nickname) >= 0.97,
    );
    if (guest) usedGuests.add(guest.id);

    return { raw, kind: "GUEST", nickname: guest?.nickname ?? nickname, guestId: guest?.id ?? null };
  });
}

/**
 * Découpe une liste collée à la main (une ligne par joueur, ou séparée par
 * des virgules / points-virgules) en pseudos bruts.
 */
export function splitPastedNames(text: string): string[] {
  return text
    .split(/[\n,;]+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length > 0);
}
