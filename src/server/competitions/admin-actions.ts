"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission, type AdminPermissionKey } from "@/lib/admin-permissions";
import { logActivity } from "@/lib/activity-log";
import { logServerError } from "@/lib/log-error";
import {
  formValuesFromCompetition,
  parseCompetitionForm,
  templateConfigFromData,
  KIND_LABELS,
  type CompetitionData,
} from "@/lib/competition-config";
import { formatParisDate, formatParisTime, effectiveRegistrationClose, formatParisDateTime } from "@/lib/competition-dates";
import { activeMemberIds, notifyEach, notifyUsers } from "@/server/competitions/notify";
import { getCompetitionDetail, standingsFor } from "@/server/competitions/queries";

/**
 * Actions admin du module « Matchs & tournois » : création / modification,
 * publication, statut, suppression et modèles réutilisables.
 * Permission : competitions.manage (la clôture « Terminé » est aussi
 * permise à competitions.results, qui saisit les résultats).
 */

async function adminWith(...keys: AdminPermissionKey[]) {
  const admin = await requireAdmin("competitions");
  if (!admin) return null;
  return keys.some((k) => hasAdminPermission(admin.role, admin.adminPermissions, k)) ? admin : null;
}

function actor(admin: { id: string; name: string; username: string }) {
  return { actorId: admin.id, actorLabel: `${admin.name} (@${admin.username})` };
}

function str(formData: FormData, key: string, max = 200) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function revalidateCompetition(id?: string) {
  revalidatePath("/admin/tournois");
  revalidatePath("/tournois");
  if (id) {
    revalidatePath(`/admin/tournois/${id}`);
    revalidatePath(`/tournois/${id}`);
  }
}

function toDbFields(data: CompetitionData) {
  return {
    kind: data.kind,
    name: data.name,
    game: data.game,
    description: data.description,
    rules: data.rules,
    matchCount: data.matchCount,
    maxParticipants: data.maxParticipants,
    teamSize: data.teamSize,
    teamFormation: data.teamFormation,
    scoring: data.scoring as unknown as Prisma.InputJsonValue,
    weekday: data.weekday,
    startsAt: data.startsAt,
    endsAt: data.endsAt,
    registrationOpensAt: data.registrationOpensAt,
    registrationClosesAt: data.registrationClosesAt,
  };
}

async function upsertTemplate(name: string, data: CompetitionData, adminId: string) {
  const config = templateConfigFromData(data) as unknown as Prisma.InputJsonValue;
  return db.competitionTemplate.upsert({
    where: { name },
    create: { name, config, createdById: adminId },
    update: { config },
    select: { id: true, name: true },
  });
}

export type SaveCompetitionState = { status: "idle" } | { status: "error"; message: string; at: number };

const MAX_PAYLOAD = 200_000;

/** Création ou modification (formulaire complet, envoyé en JSON). */
export async function saveCompetition(_prev: SaveCompetitionState, formData: FormData): Promise<SaveCompetitionState> {
  const fail = (message: string): SaveCompetitionState => ({ status: "error", message, at: Date.now() });
  const admin = await adminWith("competitions.manage");
  if (!admin) return fail("Tu n’as pas la permission de créer ou modifier un événement.");

  const id = str(formData, "id", 64) || null;
  const rawPayload = String(formData.get("payload") ?? "");
  if (!rawPayload || rawPayload.length > MAX_PAYLOAD) return fail("Formulaire invalide.");

  let payload: unknown;
  try {
    payload = JSON.parse(rawPayload);
  } catch {
    return fail("Formulaire invalide.");
  }

  const parsed = parseCompetitionForm(payload);
  if (!parsed.ok) return fail(parsed.error);
  const data = parsed.data;

  const templateName = formData.get("saveTemplate") === "1" ? str(formData, "templateName", 60) : "";
  if (formData.get("saveTemplate") === "1" && templateName.length < 2) {
    return fail("Donne un nom au modèle (2 caractères minimum), ou décoche « Enregistrer comme modèle ».");
  }

  let savedId: string;
  try {
    if (id) {
      const existing = await db.competition.findUnique({ where: { id }, select: { id: true, status: true } });
      if (!existing) return fail("Cet événement n’existe plus.");
      await db.competition.update({ where: { id }, data: toDbFields(data) });
      savedId = id;
      await logActivity({
        action: "COMPETITION_UPDATED",
        ...actor(admin),
        targetLabel: data.name,
        metadata: { competitionId: id },
      });
    } else {
      const created = await db.competition.create({
        data: { ...toDbFields(data), status: "DRAFT", createdById: admin.id },
        select: { id: true },
      });
      savedId = created.id;
      await logActivity({
        action: "COMPETITION_CREATED",
        ...actor(admin),
        targetLabel: data.name,
        metadata: { competitionId: created.id, kind: data.kind, matches: data.matchCount, teamSize: data.teamSize },
      });
    }

    if (templateName) {
      const template = await upsertTemplate(templateName, data, admin.id);
      await db.competition.update({ where: { id: savedId }, data: { templateId: template.id } });
      await logActivity({ action: "COMPETITION_TEMPLATE_SAVED", ...actor(admin), targetLabel: template.name });
    }
  } catch (error) {
    await logServerError("COMPETITION_SAVE_ERROR", error, { userId: admin.id, url: `/admin/tournois` });
    return fail("Erreur serveur pendant l’enregistrement. Réessaie.");
  }

  revalidateCompetition(savedId);
  redirect(`/admin/tournois/${savedId}?ok=${id ? "saved" : "created"}`);
}

/** Publication (fiche visible des joueurs) + annonce facultative à tout le monde. */
export async function publishCompetition(formData: FormData) {
  const id = str(formData, "id", 64);
  const admin = await adminWith("competitions.manage");
  if (!admin) redirect(`/admin/tournois/${id}?error=forbidden`);

  const notify = formData.get("notify") === "1";
  const competition = await db.competition.findUnique({
    where: { id },
    select: { id: true, name: true, kind: true, status: true, startsAt: true, registrationOpensAt: true, registrationClosesAt: true, publishedAt: true },
  });
  if (!competition) redirect("/admin/tournois?error=not_found");

  try {
    await db.competition.update({
      where: { id },
      data: { status: "PUBLISHED", publishedAt: competition.publishedAt ?? new Date(), finishedAt: null },
    });
    await logActivity({
      action: "COMPETITION_PUBLISHED",
      ...actor(admin),
      targetLabel: competition.name,
      metadata: { competitionId: id, notify },
    });

    if (notify) {
      const when = competition.startsAt ? `${formatParisDate(competition.startsAt)} à ${formatParisTime(competition.startsAt)}` : "Date à venir";
      const closes = effectiveRegistrationClose(competition);
      const registration =
        competition.registrationOpensAt && competition.registrationOpensAt > new Date()
          ? `Inscriptions à partir du ${formatParisDateTime(competition.registrationOpensAt)}.`
          : closes
            ? `Inscris-toi avant le ${formatParisDateTime(closes)}.`
            : "Inscris-toi sur le site.";
      await notifyUsers(await activeMemberIds(admin.id), {
        type: "TOURNAMENT_PUBLISHED",
        title: competition.kind === "FRIENDLY" ? `🎮 Match amical : ${competition.name}` : `🏆 Nouveau tournoi : ${competition.name}`,
        message: `${when}. ${registration}`,
        url: `/tournois/${id}`,
        tag: `competition-${id}`,
      });
    }
  } catch (error) {
    await logServerError("COMPETITION_PUBLISH_ERROR", error, { url: `/admin/tournois/${id}` });
    redirect(`/admin/tournois/${id}?error=server`);
  }

  revalidateCompetition(id);
  redirect(`/admin/tournois/${id}?ok=${notify ? "published_notified" : "published"}`);
}

const STATUSES = ["DRAFT", "PUBLISHED", "FINISHED", "CANCELLED"] as const;
type Status = (typeof STATUSES)[number];

/**
 * Brouillon / publié / terminé / annulé. « Terminé » fige le classement et
 * peut prévenir chaque inscrit de la place de son équipe ; « Annulé »
 * peut prévenir les inscrits.
 */
export async function setCompetitionStatus(formData: FormData) {
  const id = str(formData, "id", 64);
  const status = str(formData, "status", 20) as Status;
  if (!STATUSES.includes(status)) redirect(`/admin/tournois/${id}?error=validation`);

  const admin = status === "FINISHED" ? await adminWith("competitions.manage", "competitions.results") : await adminWith("competitions.manage");
  if (!admin) redirect(`/admin/tournois/${id}?error=forbidden`);

  const notify = formData.get("notify") === "1";
  const competition = await getCompetitionDetail(id);
  if (!competition) redirect("/admin/tournois?error=not_found");

  try {
    await db.competition.update({
      where: { id },
      data: {
        status,
        finishedAt: status === "FINISHED" ? new Date() : null,
        ...(status === "PUBLISHED" && !competition.publishedAt ? { publishedAt: new Date() } : {}),
      },
    });
    await logActivity({
      action: "COMPETITION_STATUS_CHANGED",
      ...actor(admin),
      targetLabel: competition.name,
      metadata: { competitionId: id, from: competition.status, to: status, notify },
    });

    if (notify && status === "FINISHED") {
      const rows = standingsFor(competition);
      const byTeam = new Map(rows.map((r) => [r.teamId, r]));
      const winner = rows[0];
      await notifyEach(
        competition.registrations.map((reg) => {
          const row = reg.teamId ? byTeam.get(reg.teamId) : undefined;
          const place = row ? (row.rank === 1 ? "Ton équipe gagne 🏆" : `Ton équipe finit ${row.rank}e avec ${row.total} pts`) : "Le classement final est en ligne";
          return {
            userId: reg.userId,
            msg: {
              type: "INFO" as const,
              title: `Résultats : ${competition.name}`,
              message: winner ? `${place}. Vainqueur : ${winner.name} (${winner.total} pts).` : place,
              url: `/tournois/${id}`,
              tag: `competition-${id}`,
            },
          };
        }),
      );
    }
    if (notify && status === "CANCELLED") {
      await notifyUsers(
        competition.registrations.map((r) => r.userId),
        {
          title: `Annulé : ${competition.name}`,
          message: `${KIND_LABELS[competition.kind]} annulé. Désolé pour le contretemps !`,
          url: `/tournois/${id}`,
          tag: `competition-${id}`,
        },
      );
    }
  } catch (error) {
    await logServerError("COMPETITION_STATUS_ERROR", error, { url: `/admin/tournois/${id}` });
    redirect(`/admin/tournois/${id}?error=server`);
  }

  revalidateCompetition(id);
  redirect(`/admin/tournois/${id}?ok=status_${status.toLowerCase()}`);
}

export async function deleteCompetition(formData: FormData) {
  const id = str(formData, "id", 64);
  const admin = await adminWith("competitions.manage");
  if (!admin) redirect(`/admin/tournois/${id}?error=forbidden`);

  const competition = await db.competition.findUnique({
    where: { id },
    select: { id: true, name: true, _count: { select: { registrations: true, results: true } } },
  });
  if (!competition) redirect("/admin/tournois?error=not_found");

  try {
    await db.competition.delete({ where: { id } });
    await logActivity({
      action: "COMPETITION_DELETED",
      ...actor(admin),
      targetLabel: competition.name,
      metadata: { competitionId: id, registrations: competition._count.registrations, results: competition._count.results },
    });
  } catch (error) {
    await logServerError("COMPETITION_DELETE_ERROR", error, { url: `/admin/tournois/${id}` });
    redirect(`/admin/tournois/${id}?error=server`);
  }

  revalidateCompetition();
  redirect("/admin/tournois?ok=deleted");
}

/** Enregistre la configuration d'un événement existant comme modèle. */
export async function saveCompetitionAsTemplate(formData: FormData) {
  const id = str(formData, "id", 64);
  const name = str(formData, "templateName", 60);
  const admin = await adminWith("competitions.manage");
  if (!admin) redirect(`/admin/tournois/${id}?error=forbidden`);
  if (name.length < 2) redirect(`/admin/tournois/${id}?error=template_name`);

  const c = await db.competition.findUnique({ where: { id } });
  if (!c || !c.startsAt) redirect(`/admin/tournois/${id}?error=not_found`);

  // Valeurs déjà validées en base : on repasse par le même schéma.
  const parsed = parseCompetitionForm(formValuesFromCompetition(c, new Date()));
  if (!parsed.ok) redirect(`/admin/tournois/${id}?error=validation`);

  try {
    const template = await upsertTemplate(name, parsed.data, admin.id);
    await db.competition.update({ where: { id }, data: { templateId: template.id } });
    await logActivity({ action: "COMPETITION_TEMPLATE_SAVED", ...actor(admin), targetLabel: template.name, metadata: { competitionId: id } });
  } catch (error) {
    await logServerError("COMPETITION_TEMPLATE_ERROR", error, { url: `/admin/tournois/${id}` });
    redirect(`/admin/tournois/${id}?error=server`);
  }

  revalidatePath("/admin/tournois");
  redirect(`/admin/tournois/${id}?ok=template`);
}

export async function deleteTemplate(formData: FormData) {
  const templateId = str(formData, "templateId", 64);
  const admin = await adminWith("competitions.manage");
  if (!admin) redirect("/admin/tournois?error=forbidden");

  const template = await db.competitionTemplate.findUnique({ where: { id: templateId }, select: { id: true, name: true } });
  if (!template) redirect("/admin/tournois?error=not_found");

  try {
    await db.competitionTemplate.delete({ where: { id: templateId } });
    await logActivity({ action: "COMPETITION_TEMPLATE_DELETED", ...actor(admin), targetLabel: template.name });
  } catch (error) {
    await logServerError("COMPETITION_TEMPLATE_DELETE_ERROR", error, { url: `/admin/tournois` });
    redirect("/admin/tournois?error=server");
  }

  revalidatePath("/admin/tournois");
  redirect("/admin/tournois?ok=template_deleted");
}
