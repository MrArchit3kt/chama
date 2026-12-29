import { z } from "zod";

/**
 * Barème d'un match / tournoi (module « Matchs & tournois »).
 *
 * Module pur (aucune dépendance serveur, imports relatifs uniquement) :
 * partagé par le formulaire admin, la fiche joueur et le calcul du
 * classement, et testé dans competition-scoring.test.ts.
 *
 * - Critères : chacun s'active ou se désactive ; sa valeur est soit un
 *   nombre de points « par unité » (ex. 1 pt par élimination, 1 pt par
 *   tranche de 500 dégâts), soit un barème par tranches (ex. TOP 1 = 15).
 * - Bonus et pénalités : réglages dédiés + bonus/pénalités personnalisés
 *   que l'admin coche au moment de saisir les résultats.
 * - Les pénalités sont stockées en valeur positive et retirées du total.
 */

export const CRITERION_KEYS = ["kills", "assists", "damage", "score", "placement", "revives", "deaths"] as const;
export type CriterionKey = (typeof CRITERION_KEYS)[number];

export const CRITERIA: Record<
  CriterionKey,
  { label: string; short: string; unit: string; units: string; tiersOnly?: boolean; hint: string }
> = {
  kills: { label: "Éliminations", short: "Kills", unit: "élimination", units: "éliminations", hint: "Total des kills de l’équipe." },
  assists: { label: "Assistances", short: "Assists", unit: "assistance", units: "assistances", hint: "Total des assistances de l’équipe." },
  damage: { label: "Dégâts", short: "Dégâts", unit: "dégât", units: "dégâts", hint: "Total des dégâts infligés." },
  score: { label: "Score par tranche", short: "Score", unit: "point de score", units: "points de score", hint: "Score de fin de partie de l’équipe." },
  placement: { label: "Classement (TOP)", short: "TOP", unit: "place", units: "places", tiersOnly: true, hint: "Position de l’équipe en fin de partie." },
  revives: { label: "Réanimations", short: "Réas", unit: "réanimation", units: "réanimations", hint: "Total des réanimations." },
  deaths: { label: "Morts", short: "Morts", unit: "mort", units: "morts", hint: "Total des morts de l’équipe (souvent en négatif)." },
};

const MAX_POINTS = 100_000;
const MAX_VALUE = 10_000_000;

const pointsSchema = z.number().int().min(-MAX_POINTS).max(MAX_POINTS);
const positivePointsSchema = z.number().int().min(0).max(MAX_POINTS);

const tierSchema = z
  .object({
    min: z.number().int().min(0).max(MAX_VALUE),
    max: z.number().int().min(0).max(MAX_VALUE).nullable(),
    points: pointsSchema,
  })
  .refine((t) => t.max === null || t.max >= t.min, { message: "tier_range" });

const criterionSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(["unit", "tiers"]),
  points: pointsSchema,
  per: z.number().int().min(1).max(MAX_VALUE),
  tiers: z.array(tierSchema).max(30),
});

export const CUSTOM_ID_PATTERN = /^[a-z0-9]{1,16}$/;

const customRuleSchema = z.object({
  id: z.string().regex(CUSTOM_ID_PATTERN),
  label: z.string().trim().min(1).max(60),
  points: positivePointsSchema,
});

const placementLimitSchema = z.number().int().min(1).max(500);

export const competitionScoringSchema = z
  .object({
    criteria: z.object({
      kills: criterionSchema,
      assists: criterionSchema,
      damage: criterionSchema,
      score: criterionSchema,
      placement: criterionSchema,
      revives: criterionSchema,
      deaths: criterionSchema,
    }),
    bonuses: z.object({
      // Bonus de classement : +X pts à chaque match fini TOP N ou mieux.
      placement: z.object({ enabled: z.boolean(), maxPlacement: placementLimitSchema, points: positivePointsSchema }),
      // TOP identiques sur plusieurs matchs : TOP N ou mieux sur au moins M matchs => +X pts (une fois).
      consistency: z.object({
        enabled: z.boolean(),
        maxPlacement: placementLimitSchema,
        matches: z.number().int().min(2).max(50),
        points: positivePointsSchema,
      }),
      // Zéro élimination (mode survivant), éventuellement conditionné à un TOP.
      survivor: z.object({ enabled: z.boolean(), points: positivePointsSchema, maxPlacement: placementLimitSchema.nullable() }),
      custom: z.array(customRuleSchema).max(10),
    }),
    penalties: z.object({
      // Pénalité de morts : -X pts par mort au-delà du seuil.
      deaths: z.object({ enabled: z.boolean(), threshold: z.number().int().min(0).max(100_000), points: positivePointsSchema }),
      quit: z.object({ enabled: z.boolean(), points: positivePointsSchema }),
      latePhoto: z.object({ enabled: z.boolean(), points: positivePointsSchema }),
      rules: z.object({ enabled: z.boolean(), points: positivePointsSchema }),
      custom: z.array(customRuleSchema).max(10),
    }),
  })
  .superRefine((value, ctx) => {
    const ids = [...value.bonuses.custom, ...value.penalties.custom].map((c) => c.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "duplicate_custom_id" });
  });

export type Tier = z.infer<typeof tierSchema>;
export type Criterion = z.infer<typeof criterionSchema>;
export type CustomRule = z.infer<typeof customRuleSchema>;
export type CompetitionScoring = z.infer<typeof competitionScoringSchema>;

export function defaultScoring(): CompetitionScoring {
  return {
    criteria: {
      kills: { enabled: true, mode: "unit", points: 1, per: 1, tiers: [] },
      assists: { enabled: false, mode: "unit", points: 1, per: 2, tiers: [] },
      damage: { enabled: false, mode: "unit", points: 1, per: 500, tiers: [] },
      score: {
        enabled: false,
        mode: "tiers",
        points: 1,
        per: 1000,
        tiers: [
          { min: 0, max: 2999, points: 0 },
          { min: 3000, max: 5999, points: 3 },
          { min: 6000, max: 9999, points: 6 },
          { min: 10000, max: null, points: 10 },
        ],
      },
      placement: {
        enabled: true,
        mode: "tiers",
        points: 0,
        per: 1,
        tiers: [
          { min: 1, max: 1, points: 15 },
          { min: 2, max: 2, points: 12 },
          { min: 3, max: 3, points: 10 },
          { min: 4, max: 5, points: 7 },
          { min: 6, max: 10, points: 4 },
          { min: 11, max: 15, points: 2 },
        ],
      },
      revives: { enabled: false, mode: "unit", points: 1, per: 1, tiers: [] },
      deaths: { enabled: false, mode: "unit", points: -1, per: 1, tiers: [] },
    },
    bonuses: {
      placement: { enabled: false, maxPlacement: 1, points: 5 },
      consistency: { enabled: false, maxPlacement: 3, matches: 2, points: 10 },
      survivor: { enabled: false, points: 5, maxPlacement: 10 },
      custom: [],
    },
    penalties: {
      deaths: { enabled: false, threshold: 10, points: 1 },
      quit: { enabled: true, points: 10 },
      latePhoto: { enabled: true, points: 5 },
      rules: { enabled: true, points: 10 },
      custom: [],
    },
  };
}

/** Lit un barème stocké en base ; illisible => barème par défaut (jamais d'exception). */
export function parseScoring(value: unknown): CompetitionScoring {
  const parsed = competitionScoringSchema.safeParse(value);
  return parsed.success ? normalizeScoring(parsed.data) : defaultScoring();
}

/** Trie les tranches et force le mode « tranches » du classement. */
export function normalizeScoring(scoring: CompetitionScoring): CompetitionScoring {
  const criteria = { ...scoring.criteria };
  for (const key of CRITERION_KEYS) {
    const c = criteria[key];
    criteria[key] = {
      ...c,
      mode: CRITERIA[key].tiersOnly ? "tiers" : c.mode,
      tiers: [...c.tiers].sort((a, b) => a.min - b.min),
    };
  }
  return { ...scoring, criteria };
}

export type MatchExtras = { bonus: Record<string, number>; penalty: Record<string, number> };

export type MatchStats = {
  kills: number;
  assists: number;
  damage: number;
  score: number;
  placement: number | null;
  revives: number;
  deaths: number;
  quit: boolean;
  latePhoto: boolean;
  ruleBreaks: number;
  extras: MatchExtras;
};

export function emptyStats(): MatchStats {
  return {
    kills: 0,
    assists: 0,
    damage: 0,
    score: 0,
    placement: null,
    revives: 0,
    deaths: 0,
    quit: false,
    latePhoto: false,
    ruleBreaks: 0,
    extras: { bonus: {}, penalty: {} },
  };
}

/** Lit le JSON `extras` d'un résultat (compteurs entiers ≥ 0 uniquement). */
export function parseExtras(value: unknown): MatchExtras {
  const out: MatchExtras = { bonus: {}, penalty: {} };
  if (!value || typeof value !== "object") return out;
  for (const kind of ["bonus", "penalty"] as const) {
    const raw = (value as Record<string, unknown>)[kind];
    if (!raw || typeof raw !== "object") continue;
    for (const [id, n] of Object.entries(raw as Record<string, unknown>)) {
      if (CUSTOM_ID_PATTERN.test(id) && typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 1000) {
        out[kind][id] = n;
      }
    }
  }
  return out;
}

export type PointLine = { label: string; points: number };

function tierPoints(tiers: Tier[], value: number): number {
  const tier = tiers.find((t) => value >= t.min && (t.max === null || value <= t.max));
  return tier ? tier.points : 0;
}

function criterionValue(key: CriterionKey, stats: MatchStats): number | null {
  if (key === "placement") return stats.placement;
  return stats[key];
}

/** Points d'une équipe sur un match, avec le détail ligne par ligne. */
export function computeMatchPoints(scoring: CompetitionScoring, stats: MatchStats): { total: number; lines: PointLine[] } {
  const lines: PointLine[] = [];
  const push = (label: string, points: number) => {
    if (points !== 0) lines.push({ label, points });
  };

  for (const key of CRITERION_KEYS) {
    const c = scoring.criteria[key];
    if (!c.enabled) continue;
    const value = criterionValue(key, stats);
    if (value === null) continue;
    const mode = CRITERIA[key].tiersOnly ? "tiers" : c.mode;
    const points = mode === "tiers" ? tierPoints(c.tiers, value) : Math.floor(value / c.per) * c.points;
    push(key === "placement" ? `TOP ${value}` : `${CRITERIA[key].label} (${value})`, points);
  }

  const { bonuses, penalties } = scoring;
  const placed = stats.placement !== null;

  if (bonuses.placement.enabled && placed && stats.placement! <= bonuses.placement.maxPlacement) {
    push(`Bonus TOP ${bonuses.placement.maxPlacement === 1 ? "1" : `${bonuses.placement.maxPlacement} ou mieux`}`, bonuses.placement.points);
  }
  if (
    bonuses.survivor.enabled &&
    !stats.quit &&
    stats.kills === 0 &&
    (bonuses.survivor.maxPlacement === null || (placed && stats.placement! <= bonuses.survivor.maxPlacement))
  ) {
    push("Bonus survivant (0 élimination)", bonuses.survivor.points);
  }
  for (const rule of bonuses.custom) {
    const n = stats.extras.bonus[rule.id] ?? 0;
    if (n > 0) push(n > 1 ? `${rule.label} ×${n}` : rule.label, rule.points * n);
  }

  if (penalties.deaths.enabled && stats.deaths > penalties.deaths.threshold) {
    const extra = stats.deaths - penalties.deaths.threshold;
    push(`Pénalité morts (${extra} au-delà de ${penalties.deaths.threshold})`, -extra * penalties.deaths.points);
  }
  if (penalties.quit.enabled && stats.quit) push("Abandon de partie", -penalties.quit.points);
  if (penalties.latePhoto.enabled && stats.latePhoto) push("Photos envoyées en retard", -penalties.latePhoto.points);
  if (penalties.rules.enabled && stats.ruleBreaks > 0) {
    push(stats.ruleBreaks > 1 ? `Non-respect des règles ×${stats.ruleBreaks}` : "Non-respect des règles", -penalties.rules.points * stats.ruleBreaks);
  }
  for (const rule of penalties.custom) {
    const n = stats.extras.penalty[rule.id] ?? 0;
    if (n > 0) push(n > 1 ? `${rule.label} ×${n}` : rule.label, -rule.points * n);
  }

  return { total: lines.reduce((sum, l) => sum + l.points, 0), lines };
}

export type TeamResult = MatchStats & { teamId: string; matchNumber: number };

export type StandingRow = {
  teamId: string;
  name: string;
  rank: number;
  total: number;
  /** Points par match (index 0 = match 1) ; null = pas de résultat saisi. */
  matches: (number | null)[];
  consistencyBonus: number;
  kills: number;
  bestPlacement: number | null;
  played: number;
};

/**
 * Classement : somme des matchs + bonus de régularité (une fois par
 * événement). Départage : meilleur TOP obtenu, puis total d'éliminations,
 * puis nom (ordre stable). Les équipes à égalité parfaite partagent le rang.
 */
export function computeStandings(
  scoring: CompetitionScoring,
  teams: { id: string; name: string }[],
  results: TeamResult[],
  matchCount: number,
): StandingRow[] {
  const rows = teams.map((team) => {
    const mine = results.filter((r) => r.teamId === team.id && r.matchNumber >= 1 && r.matchNumber <= matchCount);
    const matches: (number | null)[] = Array.from({ length: matchCount }, () => null);
    let kills = 0;
    let bestPlacement: number | null = null;
    let goodPlacements = 0;

    for (const r of mine) {
      matches[r.matchNumber - 1] = computeMatchPoints(scoring, r).total;
      kills += r.kills;
      if (r.placement !== null) {
        bestPlacement = bestPlacement === null ? r.placement : Math.min(bestPlacement, r.placement);
        if (r.placement <= scoring.bonuses.consistency.maxPlacement) goodPlacements += 1;
      }
    }

    const consistencyBonus =
      scoring.bonuses.consistency.enabled && goodPlacements >= scoring.bonuses.consistency.matches
        ? scoring.bonuses.consistency.points
        : 0;
    const total = matches.reduce<number>((sum, m) => sum + (m ?? 0), 0) + consistencyBonus;

    return { teamId: team.id, name: team.name, rank: 0, total, matches, consistencyBonus, kills, bestPlacement, played: mine.length };
  });

  const compare = (a: StandingRow, b: StandingRow) =>
    b.total - a.total ||
    (a.bestPlacement ?? Number.MAX_SAFE_INTEGER) - (b.bestPlacement ?? Number.MAX_SAFE_INTEGER) ||
    b.kills - a.kills;

  rows.sort((a, b) => compare(a, b) || a.name.localeCompare(b.name, "fr"));
  rows.forEach((row, i) => {
    row.rank = i > 0 && compare(rows[i - 1], row) === 0 ? rows[i - 1].rank : i + 1;
  });
  return rows;
}

/* ===========================
   Textes lisibles (fiche joueur, récapitulatif admin)
   =========================== */

export function formatPoints(points: number): string {
  const abs = Math.abs(points).toLocaleString("fr-FR");
  const sign = points > 0 ? "+" : points < 0 ? "−" : "";
  return `${sign}${abs} pt${Math.abs(points) > 1 ? "s" : ""}`;
}

function formatNumber(n: number) {
  return n.toLocaleString("fr-FR");
}

export function formatTierRange(key: CriterionKey, tier: Pick<Tier, "min" | "max">): string {
  if (key === "placement") {
    if (tier.max === tier.min) return `TOP ${tier.min}`;
    if (tier.max === null) return `TOP ${tier.min} et au-delà`;
    return `TOP ${tier.min} à ${tier.max}`;
  }
  if (tier.max === null) return `${formatNumber(tier.min)} et plus`;
  if (tier.max === tier.min) return formatNumber(tier.min);
  return `${formatNumber(tier.min)} à ${formatNumber(tier.max)}`;
}

export type ScoringSummaryLine = { label: string; detail: string };

/** Barème en clair : uniquement ce qui est activé. */
export function describeScoring(scoring: CompetitionScoring): {
  criteria: ScoringSummaryLine[];
  bonuses: ScoringSummaryLine[];
  penalties: ScoringSummaryLine[];
} {
  const criteria: ScoringSummaryLine[] = [];
  for (const key of CRITERION_KEYS) {
    const c = scoring.criteria[key];
    if (!c.enabled) continue;
    const meta = CRITERIA[key];
    const mode = meta.tiersOnly ? "tiers" : c.mode;
    if (mode === "tiers") {
      const tiers = c.tiers.filter((t) => t.points !== 0);
      criteria.push({
        label: meta.label,
        detail: tiers.length > 0 ? tiers.map((t) => `${formatTierRange(key, t)} : ${formatPoints(t.points)}`).join(" · ") : "Aucune tranche ne rapporte de points",
      });
    } else {
      const per = c.per === 1 ? `par ${meta.unit}` : `par tranche de ${formatNumber(c.per)} ${meta.units}`;
      criteria.push({ label: meta.label, detail: `${formatPoints(c.points)} ${per}` });
    }
  }

  const { bonuses: b, penalties: p } = scoring;
  const bonuses: ScoringSummaryLine[] = [];
  if (b.placement.enabled) {
    bonuses.push({
      label: "Bonus de classement",
      detail: `${formatPoints(b.placement.points)} par match terminé ${b.placement.maxPlacement === 1 ? "TOP 1" : `TOP ${b.placement.maxPlacement} ou mieux`}`,
    });
  }
  if (b.consistency.enabled) {
    bonuses.push({
      label: "Régularité (TOP répétés)",
      detail: `${formatPoints(b.consistency.points)} si l’équipe fait TOP ${b.consistency.maxPlacement}${b.consistency.maxPlacement > 1 ? " ou mieux" : ""} sur au moins ${b.consistency.matches} matchs`,
    });
  }
  if (b.survivor.enabled) {
    bonuses.push({
      label: "Mode survivant",
      detail: `${formatPoints(b.survivor.points)} pour un match sans aucune élimination${b.survivor.maxPlacement !== null ? ` terminé TOP ${b.survivor.maxPlacement} ou mieux` : ""}`,
    });
  }
  for (const rule of b.custom) bonuses.push({ label: rule.label, detail: formatPoints(rule.points) });

  const penalties: ScoringSummaryLine[] = [];
  if (p.deaths.enabled) {
    penalties.push({ label: "Trop de morts", detail: `${formatPoints(-p.deaths.points)} par mort au-delà de ${p.deaths.threshold}` });
  }
  if (p.quit.enabled) penalties.push({ label: "Abandon de partie", detail: formatPoints(-p.quit.points) });
  if (p.latePhoto.enabled) penalties.push({ label: "Photos envoyées en retard", detail: formatPoints(-p.latePhoto.points) });
  if (p.rules.enabled) penalties.push({ label: "Non-respect des règles", detail: `${formatPoints(-p.rules.points)} par infraction` });
  for (const rule of p.custom) penalties.push({ label: rule.label, detail: formatPoints(-rule.points) });

  return { criteria, bonuses, penalties };
}
