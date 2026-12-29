import "server-only";
import { db } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { parseScoring, parseExtras, computeStandings, type TeamResult, type StandingRow } from "@/lib/competition-scoring";

const PLAYER_SELECT = { id: true, displayName: true, username: true } as const;

export const COMPETITION_DETAIL_INCLUDE = {
  registrations: {
    orderBy: { createdAt: "asc" },
    select: { id: true, userId: true, teamId: true, createdAt: true, user: { select: PLAYER_SELECT } },
  },
  teams: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      captainId: true,
      createdAt: true,
      members: { orderBy: { createdAt: "asc" }, select: { id: true, userId: true, user: { select: PLAYER_SELECT } } },
    },
  },
  results: true,
  template: { select: { id: true, name: true } },
} satisfies Prisma.CompetitionInclude;

export type CompetitionDetail = Prisma.CompetitionGetPayload<{ include: typeof COMPETITION_DETAIL_INCLUDE }>;

export async function getCompetitionDetail(id: string): Promise<CompetitionDetail | null> {
  if (!id || id.length > 64) return null;
  return db.competition.findUnique({ where: { id }, include: COMPETITION_DETAIL_INCLUDE });
}

export function resultsToTeamResults(results: CompetitionDetail["results"]): TeamResult[] {
  return results.map((r) => ({
    teamId: r.teamId,
    matchNumber: r.matchNumber,
    kills: r.kills,
    assists: r.assists,
    damage: r.damage,
    score: r.score,
    placement: r.placement,
    revives: r.revives,
    deaths: r.deaths,
    quit: r.quit,
    latePhoto: r.latePhoto,
    ruleBreaks: r.ruleBreaks,
    extras: parseExtras(r.extras),
  }));
}

/** Classement à jour (équipes, points par match, rangs). */
export function standingsFor(c: CompetitionDetail): StandingRow[] {
  return computeStandings(
    parseScoring(c.scoring),
    c.teams.map((t) => ({ id: t.id, name: t.name })),
    resultsToTeamResults(c.results),
    c.matchCount,
  );
}

const LIST_SELECT = {
  id: true,
  kind: true,
  name: true,
  game: true,
  status: true,
  startsAt: true,
  endsAt: true,
  registrationOpensAt: true,
  registrationClosesAt: true,
  maxParticipants: true,
  teamSize: true,
  teamFormation: true,
  matchCount: true,
  teamsGeneratedAt: true,
  createdAt: true,
  _count: { select: { registrations: true, teams: true, results: true } },
} satisfies Prisma.CompetitionSelect;

export type CompetitionListItem = Prisma.CompetitionGetPayload<{ select: typeof LIST_SELECT }>;

export async function listCompetitionsForAdmin(): Promise<CompetitionListItem[]> {
  return db.competition.findMany({
    orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
    take: 100,
    select: LIST_SELECT,
  });
}

/** Côté joueurs : publiés (à venir ou en cours), puis les derniers terminés. */
export async function listPublicCompetitions(now: Date) {
  const since = new Date(now.getTime() - 12 * 3_600_000);
  const [upcoming, past] = await Promise.all([
    db.competition.findMany({
      where: {
        status: "PUBLISHED",
        OR: [{ startsAt: null }, { startsAt: { gte: since } }, { endsAt: { gte: now } }],
      },
      orderBy: { startsAt: "asc" },
      take: 30,
      select: LIST_SELECT,
    }),
    db.competition.findMany({
      where: {
        OR: [
          { status: { in: ["FINISHED", "CANCELLED"] } },
          { status: "PUBLISHED", startsAt: { lt: since }, OR: [{ endsAt: null }, { endsAt: { lt: now } }] },
        ],
      },
      orderBy: { startsAt: "desc" },
      take: 12,
      select: LIST_SELECT,
    }),
  ]);
  return { upcoming, past };
}

export async function listTemplates() {
  return db.competitionTemplate.findMany({
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, config: true, updatedAt: true },
  });
}

/** Prochain événement publié (carte de l'accueil). Best-effort. */
export async function getNextCompetition() {
  try {
    return await db.competition.findFirst({
      where: { status: "PUBLISHED", startsAt: { gte: new Date(Date.now() - 6 * 3_600_000) } },
      orderBy: { startsAt: "asc" },
      select: { name: true },
    });
  } catch {
    return null;
  }
}
