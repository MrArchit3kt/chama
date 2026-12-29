"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { getSessionUser } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { rateLimit } from "@/lib/rate-limit";
import { logActivity } from "@/lib/activity-log";
import { logServerError } from "@/lib/log-error";
import { registrationPhase } from "@/lib/competition-dates";
import { afterMemberLeft, cleanTeamName, isSerializationConflict, isUniqueViolation } from "@/server/competitions/team-utils";

/**
 * Inscriptions côté joueurs : seul, en créant une équipe ou en rejoignant
 * une équipe (si l'événement laisse les joueurs former leurs équipes),
 * et désinscription tant que la date butoir n'est pas passée.
 */

class RegistrationError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

function str(formData: FormData, key: string, max = 64) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function back(id: string, query: string): never {
  revalidatePath(`/tournois/${id}`);
  revalidatePath(`/admin/tournois/${id}`);
  revalidatePath("/tournois");
  redirect(`/tournois/${id}?${query}#inscription`);
}

async function currentPlayer(competitionId: string) {
  const [user, features] = await Promise.all([getSessionUser(), getSiteFeatures()]);
  if (!features.competitions) redirect("/");
  if (!user) redirect(`/?callbackUrl=${encodeURIComponent(`/tournois/${competitionId}`)}`);
  if (user.status !== "ACTIVE" || user.registrationStatus !== "APPROVED" || !user.hasAcceptedRules) back(competitionId, "error=not_allowed");
  return user;
}

const COMPETITION_SELECT = {
  id: true,
  name: true,
  status: true,
  startsAt: true,
  registrationOpensAt: true,
  registrationClosesAt: true,
  maxParticipants: true,
  teamSize: true,
  teamFormation: true,
} as const;

export async function registerForCompetition(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const choice = str(formData, "choice", 10);
  const user = await currentPlayer(competitionId);
  if (!["solo", "create", "join"].includes(choice)) back(competitionId, "error=validation");
  if (!rateLimit(`competition-register:${user.id}`, 20, 10 * 60_000)) back(competitionId, "error=rate_limited");

  const c = await db.competition.findUnique({ where: { id: competitionId }, select: COMPETITION_SELECT });
  if (!c || c.status === "DRAFT") redirect("/tournois");
  if (registrationPhase(c, new Date()) !== "open") back(competitionId, "error=closed");

  const teamsAllowed = c.teamFormation === "FREE" && c.teamSize > 1;
  if (choice !== "solo" && !teamsAllowed) back(competitionId, "error=validation");
  const teamName = choice === "create" ? cleanTeamName(formData.get("teamName")) : null;
  if (choice === "create" && !teamName) back(competitionId, "error=team_name");
  const teamId = choice === "join" ? str(formData, "teamId") : null;

  let result = "registered";
  try {
    await db.$transaction(
      async (tx) => {
        let reg = await tx.competitionRegistration.findUnique({
          where: { competitionId_userId: { competitionId, userId: user.id } },
          select: { id: true, teamId: true },
        });

        if (!reg) {
          if (c.maxParticipants !== null) {
            const count = await tx.competitionRegistration.count({ where: { competitionId } });
            if (count >= c.maxParticipants) throw new RegistrationError("full");
          }
          reg = await tx.competitionRegistration.create({ data: { competitionId, userId: user.id }, select: { id: true, teamId: true } });
        } else if (choice === "solo") {
          throw new RegistrationError("already_registered");
        }

        if (choice === "create") {
          if (reg.teamId) throw new RegistrationError("already_in_team");
          if (c.maxParticipants !== null) {
            const teams = await tx.competitionTeam.count({ where: { competitionId } });
            if (teams >= Math.max(1, Math.floor(c.maxParticipants / c.teamSize))) throw new RegistrationError("teams_full");
          }
          const team = await tx.competitionTeam.create({ data: { competitionId, name: teamName!, captainId: user.id }, select: { id: true } });
          await tx.competitionRegistration.update({ where: { id: reg.id }, data: { teamId: team.id } });
          result = "my_team_created";
        }

        if (choice === "join") {
          if (reg.teamId === teamId) return;
          if (reg.teamId) throw new RegistrationError("already_in_team");
          const team = await tx.competitionTeam.findUnique({
            where: { id: teamId! },
            select: { competitionId: true, _count: { select: { members: true } } },
          });
          if (!team || team.competitionId !== competitionId) throw new RegistrationError("not_found");
          if (team._count.members >= c.teamSize) throw new RegistrationError("team_full");
          await tx.competitionRegistration.update({ where: { id: reg.id }, data: { teamId } });
          result = "team_joined";
        }
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (error instanceof RegistrationError) back(competitionId, `error=${error.code}`);
    if (isUniqueViolation(error)) back(competitionId, choice === "create" ? "error=team_name_taken" : "error=already_registered");
    if (isSerializationConflict(error)) back(competitionId, "error=busy");
    await logServerError("COMPETITION_REGISTER_ERROR", error, { userId: user.id, url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server");
  }

  await logActivity({
    action: "COMPETITION_JOINED",
    actorId: user.id,
    actorLabel: `${user.name} (@${user.username})`,
    targetLabel: c.name,
    metadata: { competitionId, choice, ...(teamName ? { team: teamName } : {}) },
  });
  back(competitionId, `ok=${result}`);
}

/** Désinscription (ou simple départ de l'équipe) avant la date butoir. */
export async function leaveCompetition(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const teamOnly = formData.get("teamOnly") === "1";
  const user = await currentPlayer(competitionId);

  const c = await db.competition.findUnique({ where: { id: competitionId }, select: COMPETITION_SELECT });
  if (!c) redirect("/tournois");
  if (registrationPhase(c, new Date()) !== "open") back(competitionId, "error=deadline");

  const reg = await db.competitionRegistration.findUnique({
    where: { competitionId_userId: { competitionId, userId: user.id } },
    select: { id: true, teamId: true },
  });
  if (!reg) back(competitionId, "ok=left");
  if (teamOnly && !reg.teamId) back(competitionId, "ok=left_team");

  try {
    await db.$transaction(async (tx) => {
      if (teamOnly) {
        await tx.competitionRegistration.update({ where: { id: reg.id }, data: { teamId: null } });
      } else {
        await tx.competitionRegistration.delete({ where: { id: reg.id } });
      }
      await afterMemberLeft(tx, reg.teamId, user.id);
    });
  } catch (error) {
    await logServerError("COMPETITION_LEAVE_ERROR", error, { userId: user.id, url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server");
  }

  await logActivity({
    action: "COMPETITION_LEFT",
    actorId: user.id,
    actorLabel: `${user.name} (@${user.username})`,
    targetLabel: c.name,
    metadata: { competitionId, teamOnly },
  });
  back(competitionId, teamOnly ? "ok=left_team" : "ok=left");
}
