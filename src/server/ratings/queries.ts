import "server-only";
import { db } from "@/lib/prisma";

export type RatingSummary = { average: number; count: number };

/** Moyenne et nombre de notes reçues, par joueur (tous les joueurs si `userIds` absent). */
export async function getRatingSummaries(userIds?: string[]): Promise<Map<string, RatingSummary>> {
  const rows = await db.playerRating.groupBy({
    by: ["ratedId"],
    where: userIds ? { ratedId: { in: userIds } } : undefined,
    _avg: { stars: true },
    _count: { _all: true },
  });
  return new Map(
    rows.map((r) => [r.ratedId, { average: Math.round((r._avg.stars ?? 0) * 10) / 10, count: r._count._all }]),
  );
}

/** Répartition 5★ → 1★ pour la fiche d'un joueur. */
export async function getRatingBreakdown(ratedId: string): Promise<Record<1 | 2 | 3 | 4 | 5, number>> {
  const rows = await db.playerRating.groupBy({
    by: ["stars"],
    where: { ratedId },
    _count: { _all: true },
  });
  const result = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
  for (const r of rows) {
    if (r.stars >= 1 && r.stars <= 5) result[r.stars as 1 | 2 | 3 | 4 | 5] = r._count._all;
  }
  return result;
}
