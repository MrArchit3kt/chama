import { z } from "zod";
import { competitionScoringSchema, defaultScoring, normalizeScoring, parseScoring, type CompetitionScoring } from "./competition-scoring";
import {
  buildSchedule,
  isHm,
  isYmd,
  nextDateForWeekday,
  parisLocalInputToUtc,
  parisParts,
  utcToParisLocalInput,
} from "./competition-dates";

/**
 * Réglages d'un événement (formulaire admin) et des modèles réutilisables.
 * Module pur : le formulaire client et l'action serveur valident avec les
 * mêmes schémas.
 */

export const KIND_LABELS = { FRIENDLY: "Match amical", TOURNAMENT: "Tournoi" } as const;
export const FORMATION_LABELS = {
  RANDOM: "Tirées au sort",
  FREE: "Formées par les joueurs",
} as const;
export const STATUS_LABELS = {
  DRAFT: "Brouillon",
  PUBLISHED: "Publié",
  FINISHED: "Terminé",
  CANCELLED: "Annulé",
} as const;

export type CompetitionKindValue = keyof typeof KIND_LABELS;
export type TeamFormationValue = keyof typeof FORMATION_LABELS;

const optionalText = (max: number) => z.string().trim().max(max);
const localDateTime = z.string().refine((v) => v === "" || parisLocalInputToUtc(v) !== null, { message: "datetime" });

/** Ce que le formulaire envoie (tout en JSON dans un seul champ). */
export const competitionFormSchema = z.object({
  kind: z.enum(["FRIENDLY", "TOURNAMENT"]),
  name: z.string().trim().min(2).max(80),
  game: optionalText(40),
  description: optionalText(3000),
  rules: optionalText(5000),
  matchCount: z.number().int().min(1).max(20),
  maxParticipants: z.number().int().min(1).max(500).nullable(),
  teamSize: z.number().int().min(1).max(4),
  teamFormation: z.enum(["RANDOM", "FREE"]),
  scoring: competitionScoringSchema,
  weekday: z.number().int().min(0).max(6).nullable(),
  date: z.string().refine(isYmd, { message: "date" }),
  startTime: z.string().refine(isHm, { message: "time" }),
  endTime: z.string().refine((v) => v === "" || isHm(v), { message: "time" }),
  registrationOpensAt: localDateTime,
  registrationClosesAt: localDateTime,
});

export type CompetitionFormValues = z.infer<typeof competitionFormSchema>;

export type CompetitionData = {
  kind: CompetitionKindValue;
  name: string;
  game: string | null;
  description: string | null;
  rules: string | null;
  matchCount: number;
  maxParticipants: number | null;
  teamSize: number;
  teamFormation: TeamFormationValue;
  scoring: CompetitionScoring;
  weekday: number | null;
  startsAt: Date;
  endsAt: Date | null;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
};

/**
 * Valide le formulaire et le convertit en champs de base. Les messages
 * d'erreur sont prêts à afficher (le formulaire reste rempli).
 */
export function parseCompetitionForm(raw: unknown): { ok: true; data: CompetitionData } | { ok: false; error: string } {
  const parsed = competitionFormSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path?.[0] ?? "");
    const messages: Record<string, string> = {
      name: "Donne un nom à l’événement (2 à 80 caractères).",
      matchCount: "Le nombre de matchs doit être entre 1 et 20.",
      maxParticipants: "Le nombre maximum de participants doit être entre 1 et 500 (ou vide = illimité).",
      date: "Choisis la date de l’événement.",
      startTime: "Indique l’heure de début.",
      endTime: "L’heure de fin n’est pas valide.",
      registrationOpensAt: "La date d’ouverture des inscriptions n’est pas valide.",
      registrationClosesAt: "La date de clôture des inscriptions n’est pas valide.",
      scoring: "Le barème contient une valeur invalide (tranche dont le max est plus petit que le min, nom vide…).",
    };
    return { ok: false, error: messages[field] ?? "Formulaire invalide : vérifie les champs." };
  }

  const v = parsed.data;
  const schedule = buildSchedule(v.date, v.startTime, v.endTime || null);
  if (!schedule) return { ok: false, error: "La date ou l’heure de début n’est pas valide." };

  const registrationOpensAt = v.registrationOpensAt ? parisLocalInputToUtc(v.registrationOpensAt) : null;
  const registrationClosesAt = v.registrationClosesAt ? parisLocalInputToUtc(v.registrationClosesAt) : null;

  if (registrationClosesAt && registrationClosesAt > schedule.startsAt) {
    return { ok: false, error: "Les inscriptions doivent fermer avant le début du match." };
  }
  if (registrationOpensAt && registrationOpensAt >= (registrationClosesAt ?? schedule.startsAt)) {
    return { ok: false, error: "Les inscriptions doivent ouvrir avant leur clôture." };
  }
  if (v.maxParticipants !== null && v.maxParticipants < v.teamSize) {
    return { ok: false, error: "Le nombre maximum de participants est plus petit qu’une équipe." };
  }
  const scoring = normalizeScoring(v.scoring);
  if (scoring.bonuses.consistency.enabled && scoring.bonuses.consistency.matches > v.matchCount) {
    return { ok: false, error: "Le bonus de régularité demande plus de matchs que l’événement n’en compte." };
  }

  return {
    ok: true,
    data: {
      kind: v.kind,
      name: v.name,
      game: v.game || null,
      description: v.description || null,
      rules: v.rules || null,
      matchCount: v.matchCount,
      maxParticipants: v.maxParticipants,
      // Une équipe de 1 = solo : la formation libre n'a pas de sens.
      teamSize: v.teamSize,
      teamFormation: v.teamSize === 1 ? "RANDOM" : v.teamFormation,
      scoring,
      weekday: v.weekday,
      startsAt: schedule.startsAt,
      endsAt: schedule.endsAt,
      registrationOpensAt,
      registrationClosesAt,
    },
  };
}

/* ===========================
   Modèles réutilisables
   =========================== */

/**
 * Un modèle garde tout sauf le nom et les dates précises : le jour de la
 * semaine et les heures, et les inscriptions en durées relatives au début
 * (ex. « fermeture 30 min avant »), pour retomber sur la prochaine date.
 */
export const templateConfigSchema = z.object({
  kind: z.enum(["FRIENDLY", "TOURNAMENT"]),
  eventName: z.string().trim().max(80),
  game: optionalText(40),
  description: optionalText(3000),
  rules: optionalText(5000),
  matchCount: z.number().int().min(1).max(20),
  maxParticipants: z.number().int().min(1).max(500).nullable(),
  teamSize: z.number().int().min(1).max(4),
  teamFormation: z.enum(["RANDOM", "FREE"]),
  scoring: competitionScoringSchema,
  weekday: z.number().int().min(0).max(6).nullable(),
  startTime: z.string().refine(isHm).nullable(),
  endTime: z.string().refine(isHm).nullable(),
  /** null = inscriptions ouvertes dès la publication. */
  registrationOpensMinutesBefore: z.number().int().min(1).max(60 * 24 * 60).nullable(),
  /** null = clôture au début du match. */
  registrationClosesMinutesBefore: z.number().int().min(0).max(60 * 24 * 60).nullable(),
});

export type TemplateConfig = z.infer<typeof templateConfigSchema>;

export function parseTemplateConfig(value: unknown): TemplateConfig | null {
  const parsed = templateConfigSchema.safeParse(value);
  return parsed.success ? { ...parsed.data, scoring: normalizeScoring(parsed.data.scoring) } : null;
}

function minutesBetween(later: Date, earlier: Date) {
  return Math.round((later.getTime() - earlier.getTime()) / 60_000);
}

export function templateConfigFromData(data: CompetitionData): TemplateConfig {
  const start = parisParts(data.startsAt);
  const opensBefore = data.registrationOpensAt ? minutesBetween(data.startsAt, data.registrationOpensAt) : null;
  const closesBefore = data.registrationClosesAt ? minutesBetween(data.startsAt, data.registrationClosesAt) : null;
  return {
    kind: data.kind,
    eventName: data.name,
    game: data.game ?? "",
    description: data.description ?? "",
    rules: data.rules ?? "",
    matchCount: data.matchCount,
    maxParticipants: data.maxParticipants,
    teamSize: data.teamSize,
    teamFormation: data.teamFormation,
    scoring: data.scoring,
    weekday: data.weekday ?? start.weekday,
    startTime: start.hm,
    endTime: data.endsAt ? parisParts(data.endsAt).hm : null,
    registrationOpensMinutesBefore: opensBefore !== null && opensBefore >= 1 ? Math.min(opensBefore, 60 * 24 * 60) : null,
    registrationClosesMinutesBefore: closesBefore !== null && closesBefore >= 0 ? Math.min(closesBefore, 60 * 24 * 60) : null,
  };
}

/* ===========================
   Valeurs de départ du formulaire
   =========================== */

const DEFAULT_START = "21:00";
const DEFAULT_END = "23:00";
const DEFAULT_CLOSE_MINUTES = 30;

function relativeInput(startsAt: Date | null, minutesBefore: number | null): string {
  if (!startsAt || minutesBefore === null) return "";
  return utcToParisLocalInput(new Date(startsAt.getTime() - minutesBefore * 60_000));
}

export function defaultFormValues(now: Date): CompetitionFormValues {
  const weekday = 5; // vendredi
  const date = nextDateForWeekday(weekday, now, DEFAULT_START);
  const schedule = buildSchedule(date, DEFAULT_START, DEFAULT_END);
  return {
    kind: "TOURNAMENT",
    name: "",
    game: "Warzone",
    description: "",
    rules: "",
    matchCount: 3,
    maxParticipants: null,
    teamSize: 4,
    teamFormation: "RANDOM",
    scoring: defaultScoring(),
    weekday,
    date,
    startTime: DEFAULT_START,
    endTime: DEFAULT_END,
    registrationOpensAt: "",
    registrationClosesAt: relativeInput(schedule?.startsAt ?? null, DEFAULT_CLOSE_MINUTES),
  };
}

export function formValuesFromTemplate(config: TemplateConfig, now: Date): CompetitionFormValues {
  const startTime = config.startTime ?? DEFAULT_START;
  const weekday = config.weekday ?? parisParts(now).weekday;
  const date = nextDateForWeekday(weekday, now, startTime);
  const schedule = buildSchedule(date, startTime, config.endTime);
  const startsAt = schedule?.startsAt ?? null;
  let opens = relativeInput(startsAt, config.registrationOpensMinutesBefore);
  // Une ouverture déjà passée = ouverture immédiate (champ vide).
  if (opens && startsAt && parisLocalInputToUtc(opens)! <= now) opens = "";
  return {
    kind: config.kind,
    name: config.eventName,
    game: config.game,
    description: config.description,
    rules: config.rules,
    matchCount: config.matchCount,
    maxParticipants: config.maxParticipants,
    teamSize: config.teamSize,
    teamFormation: config.teamFormation,
    scoring: config.scoring,
    weekday,
    date,
    startTime,
    endTime: config.endTime ?? "",
    registrationOpensAt: opens,
    registrationClosesAt: relativeInput(startsAt, config.registrationClosesMinutesBefore),
  };
}

export function formValuesFromCompetition(c: {
  kind: CompetitionKindValue;
  name: string;
  game: string | null;
  description: string | null;
  rules: string | null;
  matchCount: number;
  maxParticipants: number | null;
  teamSize: number;
  teamFormation: TeamFormationValue;
  scoring: unknown;
  weekday: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
}, now: Date): CompetitionFormValues {
  const start = c.startsAt ? parisParts(c.startsAt) : null;
  const date = start?.ymd ?? nextDateForWeekday(c.weekday ?? 5, now);
  return {
    kind: c.kind,
    name: c.name,
    game: c.game ?? "",
    description: c.description ?? "",
    rules: c.rules ?? "",
    matchCount: c.matchCount,
    maxParticipants: c.maxParticipants,
    teamSize: c.teamSize,
    teamFormation: c.teamFormation,
    scoring: parseScoring(c.scoring),
    weekday: c.weekday ?? start?.weekday ?? null,
    date,
    startTime: start?.hm ?? DEFAULT_START,
    endTime: c.endsAt ? parisParts(c.endsAt).hm : "",
    registrationOpensAt: utcToParisLocalInput(c.registrationOpensAt),
    registrationClosesAt: utcToParisLocalInput(c.registrationClosesAt),
  };
}
