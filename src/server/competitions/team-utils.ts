import "server-only";
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

export const TEAM_NAME_MIN = 2;
export const TEAM_NAME_MAX = 40;

export function cleanTeamName(value: unknown): string | null {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  return name.length >= TEAM_NAME_MIN && name.length <= TEAM_NAME_MAX ? name : null;
}

/**
 * À appeler après qu'un joueur a quitté une équipe (désinscription, départ,
 * déplacement par un admin) : une équipe formée par un joueur et devenue
 * vide disparaît (si aucun résultat n'y est rattaché) ; si c'était le
 * capitaine, le plus ancien membre restant le devient.
 */
export async function afterMemberLeft(tx: Tx, teamId: string | null, leftUserId: string) {
  if (!teamId) return;
  const team = await tx.competitionTeam.findUnique({
    where: { id: teamId },
    select: {
      captainId: true,
      members: { orderBy: { createdAt: "asc" }, select: { userId: true } },
      _count: { select: { results: true } },
    },
  });
  if (!team) return;
  if (team.members.length === 0 && team.captainId !== null && team._count.results === 0) {
    await tx.competitionTeam.delete({ where: { id: teamId } });
    return;
  }
  if (team.captainId === leftUserId) {
    await tx.competitionTeam.update({ where: { id: teamId }, data: { captainId: team.members[0]?.userId ?? null } });
  }
}

/** Code Prisma d'un conflit de transaction sérialisable (deux inscriptions au même instant). */
export function isSerializationConflict(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2034";
}

export function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";
}
