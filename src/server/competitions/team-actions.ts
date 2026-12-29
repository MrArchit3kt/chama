"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { logActivity } from "@/lib/activity-log";
import { logServerError } from "@/lib/log-error";
import { buildRandomTeams, nextTeamNames, planTeamCompletion, uniqueName } from "@/lib/competition-teams";
import { getCompetitionDetail } from "@/server/competitions/queries";
import { notifyEach } from "@/server/competitions/notify";
import { afterMemberLeft, cleanTeamName, isUniqueViolation } from "@/server/competitions/team-utils";

/**
 * Inscrits et équipes, côté admin (permission competitions.teams) :
 * ajout / retrait d'un joueur, tirage au sort, et toutes les retouches
 * manuelles (créer, renommer, supprimer une équipe, déplacer un joueur).
 */

async function teamsAdmin() {
  const admin = await requireAdmin("competitions");
  if (!admin || !hasAdminPermission(admin.role, admin.adminPermissions, "competitions.teams")) return null;
  return admin;
}

function actor(admin: { id: string; name: string; username: string }) {
  return { actorId: admin.id, actorLabel: `${admin.name} (@${admin.username})` };
}

function str(formData: FormData, key: string, max = 64) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function back(id: string, query: string, anchor = "equipes"): never {
  revalidatePath(`/admin/tournois/${id}`);
  revalidatePath(`/tournois/${id}`);
  redirect(`/admin/tournois/${id}?${query}#${anchor}`);
}

export async function adminAddPlayer(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const userId = str(formData, "userId");
  const admin = await teamsAdmin();
  if (!admin) back(competitionId, "error=forbidden", "inscrits");

  const [competition, user] = await Promise.all([
    db.competition.findUnique({ where: { id: competitionId }, select: { id: true, name: true } }),
    db.user.findUnique({ where: { id: userId }, select: { id: true, displayName: true, username: true, status: true } }),
  ]);
  if (!competition) redirect("/admin/tournois?error=not_found");
  if (!user || user.status !== "ACTIVE") back(competitionId, "error=player_not_found", "inscrits");

  try {
    await db.competitionRegistration.create({ data: { competitionId, userId } });
  } catch (error) {
    if (isUniqueViolation(error)) back(competitionId, "error=already_registered", "inscrits");
    await logServerError("COMPETITION_ADD_PLAYER_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server", "inscrits");
  }
  await logActivity({
    action: "COMPETITION_REGISTRATION_EDITED",
    ...actor(admin),
    targetId: user.id,
    targetLabel: `${user.displayName} (@${user.username})`,
    metadata: { competitionId, competition: competition.name, change: "ajouté" },
  });
  back(competitionId, "ok=player_added", "inscrits");
}

export async function adminRemovePlayer(formData: FormData) {
  const registrationId = str(formData, "registrationId");
  const competitionId = str(formData, "competitionId");
  const admin = await teamsAdmin();
  if (!admin) back(competitionId, "error=forbidden", "inscrits");

  const reg = await db.competitionRegistration.findUnique({
    where: { id: registrationId },
    select: { id: true, competitionId: true, teamId: true, userId: true, user: { select: { displayName: true, username: true } }, competition: { select: { name: true } } },
  });
  if (!reg || reg.competitionId !== competitionId) back(competitionId, "error=not_found", "inscrits");

  try {
    await db.$transaction(async (tx) => {
      await tx.competitionRegistration.delete({ where: { id: reg.id } });
      await afterMemberLeft(tx, reg.teamId, reg.userId);
    });
  } catch (error) {
    await logServerError("COMPETITION_REMOVE_PLAYER_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server", "inscrits");
  }
  await logActivity({
    action: "COMPETITION_REGISTRATION_EDITED",
    ...actor(admin),
    targetId: reg.userId,
    targetLabel: `${reg.user.displayName} (@${reg.user.username})`,
    metadata: { competitionId, competition: reg.competition.name, change: "retiré" },
  });
  back(competitionId, "ok=player_removed", "inscrits");
}

/**
 * Tirage au sort selon le mode de l'événement :
 * - mode « replace » : toutes les équipes sont refaites (impossible si des
 *   résultats sont déjà saisis, pour ne rien perdre) ;
 * - mode « complete » : les équipes existantes restent, les inscrits sans
 *   équipe complètent les équipes incomplètes puis en forment de nouvelles.
 * En solo, chaque joueur forme sa propre équipe (à son nom).
 */
export async function generateTeams(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const mode = str(formData, "mode", 10) === "complete" ? "complete" : "replace";
  const notify = formData.get("notify") === "1";
  const admin = await teamsAdmin();
  if (!admin) back(competitionId, "error=forbidden");

  const c = await getCompetitionDetail(competitionId);
  if (!c) redirect("/admin/tournois?error=not_found");
  if (c.registrations.length === 0) back(competitionId, "error=no_players");
  if (mode === "replace" && c.results.length > 0) back(competitionId, "error=results_exist");

  const nameOf = new Map(c.registrations.map((r) => [r.id, r.user.displayName]));

  try {
    await db.$transaction(async (tx) => {
      if (mode === "replace") {
        await tx.competitionTeam.deleteMany({ where: { competitionId } });
      }
      const keptTeams = mode === "replace" ? [] : c.teams;
      const solos = c.registrations.filter((r) => mode === "replace" || !r.teamId || !keptTeams.some((t) => t.id === r.teamId)).map((r) => r.id);

      let additions: { teamId: string; players: string[] }[] = [];
      let groups: string[][];
      if (c.teamSize === 1) {
        groups = solos.map((id) => [id]);
      } else if (mode === "replace") {
        groups = buildRandomTeams(solos, c.teamSize);
      } else {
        const plan = planTeamCompletion(
          keptTeams.map((t) => ({ id: t.id, size: t.members.length })),
          solos,
          c.teamSize,
        );
        additions = plan.additions;
        groups = plan.newTeams;
      }

      for (const add of additions) {
        await tx.competitionRegistration.updateMany({ where: { id: { in: add.players }, competitionId }, data: { teamId: add.teamId } });
      }

      const taken = new Set(keptTeams.map((t) => t.name.toLowerCase()));
      const generic = nextTeamNames([...taken], groups.length);
      for (const [i, group] of groups.entries()) {
        const name = c.teamSize === 1 ? uniqueName(nameOf.get(group[0]) ?? `Joueur ${i + 1}`, taken) : uniqueName(generic[i], taken);
        const team = await tx.competitionTeam.create({ data: { competitionId, name }, select: { id: true } });
        await tx.competitionRegistration.updateMany({ where: { id: { in: group }, competitionId }, data: { teamId: team.id } });
      }

      await tx.competition.update({ where: { id: competitionId }, data: { teamsGeneratedAt: new Date() } });
    });
  } catch (error) {
    await logServerError("COMPETITION_GENERATE_TEAMS_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server");
  }

  await logActivity({
    action: "COMPETITION_TEAMS_GENERATED",
    ...actor(admin),
    targetLabel: c.name,
    metadata: { competitionId, mode, players: c.registrations.length, notify },
  });

  if (notify) {
    const fresh = await getCompetitionDetail(competitionId);
    if (fresh) {
      await notifyEach(
        fresh.teams.flatMap((team) =>
          team.members.map((m) => {
            const mates = team.members.filter((o) => o.userId !== m.userId).map((o) => o.user.displayName);
            return {
              userId: m.userId,
              msg: {
                title: `Équipes prêtes : ${fresh.name}`,
                message: mates.length > 0 ? `Tu es dans « ${team.name} » avec ${mates.join(", ")}.` : `Tu joues sous le nom « ${team.name} ».`,
                url: `/tournois/${competitionId}`,
                tag: `competition-${competitionId}`,
              },
            };
          }),
        ),
      );
    }
  }

  back(competitionId, `ok=${notify ? "teams_generated_notified" : "teams_generated"}`);
}

export async function createTeam(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const admin = await teamsAdmin();
  if (!admin) back(competitionId, "error=forbidden");
  const name = cleanTeamName(formData.get("name"));
  if (!name) back(competitionId, "error=team_name");

  const c = await db.competition.findUnique({ where: { id: competitionId }, select: { name: true } });
  if (!c) redirect("/admin/tournois?error=not_found");
  try {
    await db.competitionTeam.create({ data: { competitionId, name } });
  } catch (error) {
    if (isUniqueViolation(error)) back(competitionId, "error=team_name_taken");
    await logServerError("COMPETITION_CREATE_TEAM_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server");
  }
  await logActivity({ action: "COMPETITION_TEAMS_EDITED", ...actor(admin), targetLabel: c.name, metadata: { competitionId, change: `équipe créée : ${name}` } });
  back(competitionId, "ok=team_created");
}

export async function renameTeam(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const teamId = str(formData, "teamId");
  const admin = await teamsAdmin();
  if (!admin) back(competitionId, "error=forbidden");
  const name = cleanTeamName(formData.get("name"));
  if (!name) back(competitionId, "error=team_name");

  const team = await db.competitionTeam.findUnique({ where: { id: teamId }, select: { competitionId: true, name: true } });
  if (!team || team.competitionId !== competitionId) back(competitionId, "error=not_found");
  if (team.name === name) back(competitionId, "ok=team_renamed");
  try {
    await db.competitionTeam.update({ where: { id: teamId }, data: { name } });
  } catch (error) {
    if (isUniqueViolation(error)) back(competitionId, "error=team_name_taken");
    await logServerError("COMPETITION_RENAME_TEAM_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server");
  }
  await logActivity({ action: "COMPETITION_TEAMS_EDITED", ...actor(admin), targetLabel: team.name, metadata: { competitionId, change: `renommée en ${name}` } });
  back(competitionId, "ok=team_renamed");
}

/** Supprime une équipe : ses joueurs restent inscrits, sans équipe ; ses résultats disparaissent. */
export async function deleteTeam(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const teamId = str(formData, "teamId");
  const admin = await teamsAdmin();
  if (!admin) back(competitionId, "error=forbidden");

  const team = await db.competitionTeam.findUnique({
    where: { id: teamId },
    select: { competitionId: true, name: true, _count: { select: { members: true, results: true } } },
  });
  if (!team || team.competitionId !== competitionId) back(competitionId, "error=not_found");
  try {
    await db.competitionTeam.delete({ where: { id: teamId } });
  } catch (error) {
    await logServerError("COMPETITION_DELETE_TEAM_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server");
  }
  await logActivity({
    action: "COMPETITION_TEAMS_EDITED",
    ...actor(admin),
    targetLabel: team.name,
    metadata: { competitionId, change: "équipe supprimée", members: team._count.members, results: team._count.results },
  });
  back(competitionId, "ok=team_deleted");
}

/** Déplace un inscrit vers une autre équipe (teamId vide = sans équipe). */
export async function moveMember(formData: FormData) {
  const competitionId = str(formData, "competitionId");
  const registrationId = str(formData, "registrationId");
  const teamId = str(formData, "teamId") || null;
  const admin = await teamsAdmin();
  if (!admin) back(competitionId, "error=forbidden");

  const reg = await db.competitionRegistration.findUnique({
    where: { id: registrationId },
    select: { competitionId: true, teamId: true, userId: true, user: { select: { displayName: true } } },
  });
  if (!reg || reg.competitionId !== competitionId) back(competitionId, "error=not_found");
  if (reg.teamId === teamId) back(competitionId, "ok=member_moved");

  let target: { name: string } | null = null;
  if (teamId) {
    const team = await db.competitionTeam.findUnique({ where: { id: teamId }, select: { competitionId: true, name: true } });
    if (!team || team.competitionId !== competitionId) back(competitionId, "error=not_found");
    target = team;
  }

  try {
    await db.$transaction(async (tx) => {
      await tx.competitionRegistration.update({ where: { id: registrationId }, data: { teamId } });
      await afterMemberLeft(tx, reg.teamId, reg.userId);
    });
  } catch (error) {
    await logServerError("COMPETITION_MOVE_MEMBER_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    back(competitionId, "error=server");
  }
  await logActivity({
    action: "COMPETITION_TEAMS_EDITED",
    ...actor(admin),
    targetId: reg.userId,
    targetLabel: reg.user.displayName,
    metadata: { competitionId, change: target ? `déplacé vers ${target.name}` : "retiré de son équipe" },
  });
  back(competitionId, "ok=member_moved");
}
