/**
 * Dates des matchs / tournois, toujours raisonnées à l'heure de Paris
 * (le serveur tourne en UTC, les joueurs sont en France).
 *
 * Module pur : utilisé par le formulaire admin (calcul de la prochaine
 * date du jour choisi), les actions serveur et la fiche joueur.
 */

export const PARIS_TZ = "Europe/Paris";

/** Index = Date#getDay() : 0 = dimanche. */
export const WEEKDAY_LABELS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"] as const;
export const WEEKDAY_SHORT = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"] as const;
/** Ordre d'affichage (semaine française) : lundi -> dimanche. */
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isYmd(value: string): boolean {
  const m = YMD.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export function isHm(value: string): boolean {
  return HM.test(value);
}

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: PARIS_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function wallClock(instant: number) {
  const parts = Object.fromEntries(partsFormatter.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Date, heure et jour de la semaine d'un instant, vus de Paris. */
export function parisParts(date: Date): { ymd: string; hm: string; weekday: number } {
  const w = wallClock(date.getTime());
  const ymd = `${w.year}-${pad(w.month)}-${pad(w.day)}`;
  return { ymd, hm: `${pad(w.hour)}:${pad(w.minute)}`, weekday: weekdayOfYmd(ymd) };
}

/** « 2027-01-08 » + « 21:00 » (heure de Paris) -> instant UTC. null si invalide. */
export function parisToUtc(ymd: string, hm: string): Date | null {
  if (!isYmd(ymd) || !isHm(hm)) return null;
  const [y, mo, d] = ymd.split("-").map(Number);
  const [h, mi] = hm.split(":").map(Number);
  const target = Date.UTC(y, mo - 1, d, h, mi);
  let guess = target;
  // Deux itérations suffisent à trouver le décalage (heure d'été/hiver comprise).
  for (let i = 0; i < 2; i += 1) {
    const w = wallClock(guess);
    const offset = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) - guess;
    guess = target - offset;
  }
  return new Date(guess);
}

/** « 2027-01-08T21:00 » (champ datetime-local, heure de Paris) -> instant UTC. */
export function parisLocalInputToUtc(value: string): Date | null {
  const [ymd, hm] = value.split("T");
  if (!ymd || !hm) return null;
  return parisToUtc(ymd, hm.slice(0, 5));
}

/** Instant -> valeur d'un champ datetime-local (heure de Paris). */
export function utcToParisLocalInput(date: Date | null | undefined): string {
  if (!date) return "";
  const p = parisParts(date);
  return `${p.ymd}T${p.hm}`;
}

export function weekdayOfYmd(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDaysToYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/**
 * Prochaine date (heure de Paris) qui tombe sur `weekday`. Aujourd'hui
 * compte si l'heure de début `startHm` n'est pas encore passée (ou si
 * aucune heure n'est donnée) ; sinon on passe à la semaine suivante.
 */
export function nextDateForWeekday(weekday: number, now: Date, startHm?: string): string {
  const today = parisParts(now);
  let diff = (weekday - today.weekday + 7) % 7;
  if (diff === 0 && startHm && isHm(startHm) && startHm <= today.hm) diff = 7;
  return addDaysToYmd(today.ymd, diff);
}

/**
 * Début / fin à partir de la date et des heures saisies : une heure de fin
 * plus tôt que le début veut dire « le lendemain » (ex. 22:00 -> 01:00).
 */
export function buildSchedule(ymd: string, startHm: string, endHm: string | null) {
  const startsAt = parisToUtc(ymd, startHm);
  if (!startsAt) return null;
  let endsAt: Date | null = null;
  if (endHm && isHm(endHm)) {
    endsAt = parisToUtc(endHm > startHm ? ymd : addDaysToYmd(ymd, 1), endHm);
  }
  return { startsAt, endsAt };
}

/* ===========================
   Affichage
   =========================== */

export function formatParisDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS_TZ, weekday: "long", day: "numeric", month: "long" }).format(date);
}

export function formatParisTime(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS_TZ, hour: "2-digit", minute: "2-digit" }).format(date);
}

export function formatParisDateTime(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: PARIS_TZ,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** « 2027-01-08 » -> « vendredi 8 janvier ». */
export function formatYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(
    new Date(Date.UTC(y, m - 1, d, 12)),
  );
}

/* ===========================
   Fenêtre d'inscription
   =========================== */

export type RegistrationPhase = "draft" | "upcoming" | "open" | "closed";

/**
 * - draft : pas encore publié ;
 * - upcoming : publié, inscriptions pas encore ouvertes ;
 * - open : on peut s'inscrire et se désinscrire ;
 * - closed : date butoir passée (ou événement terminé / annulé).
 * Sans date de clôture, les inscriptions ferment au début du match.
 */
export function registrationPhase(
  c: {
    status: "DRAFT" | "PUBLISHED" | "FINISHED" | "CANCELLED";
    registrationOpensAt: Date | null;
    registrationClosesAt: Date | null;
    startsAt: Date | null;
  },
  now: Date,
): RegistrationPhase {
  if (c.status === "DRAFT") return "draft";
  if (c.status !== "PUBLISHED") return "closed";
  if (c.registrationOpensAt && now < c.registrationOpensAt) return "upcoming";
  const closesAt = effectiveRegistrationClose(c);
  if (closesAt && now >= closesAt) return "closed";
  return "open";
}

export function effectiveRegistrationClose(c: { registrationClosesAt: Date | null; startsAt: Date | null }): Date | null {
  return c.registrationClosesAt ?? c.startsAt ?? null;
}
