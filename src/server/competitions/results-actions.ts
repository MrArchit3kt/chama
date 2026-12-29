"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { logActivity } from "@/lib/activity-log";
import { logServerError } from "@/lib/log-error";
import { parseScoring } from "@/lib/competition-scoring";

/**
 * Saisie des résultats d'un match (permission competitions.results) :
 * une ligne par équipe. Une ligne laissée vide (aucun chiffre, pas de TOP,
 * aucune case cochée) supprime le résultat de l'équipe pour ce match.
 */

const MAX_STAT = 10_000_000;
const STAT_FIELDS = ["kills", "assists", "damage", "score", "revives", "deaths", "ruleBreaks"] as const;

function int(value: FormDataEntryValue | null, max = MAX_STAT): number {
  const n = Number(String(value ?? "").replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(max, Math.floor(n));
}

export async function saveMatchResults(formData: FormData) {
  const competitionId = String(formData.get("competitionId") ?? "").slice(0, 64);
  const matchNumber = Number(formData.get("matchNumber"));
  const base = `/admin/tournois/${competitionId}/resultats`;

  const admin = await requireAdmin("competitions");
  if (!admin || !hasAdminPermission(admin.role, admin.adminPermissions, "competitions.results")) {
    redirect(`${base}?error=forbidden`);
  }

  const c = await db.competition.findUnique({
    where: { id: competitionId },
    select: { id: true, name: true, matchCount: true, scoring: true, teams: { select: { id: true } } },
  });
  if (!c) redirect("/admin/tournois?error=not_found");
  if (!Number.isInteger(matchNumber) || matchNumber < 1 || matchNumber > c.matchCount) redirect(`${base}?error=validation`);

  const scoring = parseScoring(c.scoring);
  const bonusIds = scoring.bonuses.custom.map((b) => b.id);
  const penaltyIds = scoring.penalties.custom.map((p) => p.id);

  let saved = 0;
  let cleared = 0;
  try {
    await db.$transaction(async (tx) => {
      for (const team of c.teams) {
        const f = (name: string) => formData.get(`r_${team.id}_${name}`);
        const stats = Object.fromEntries(STAT_FIELDS.map((k) => [k, int(f(k), k === "ruleBreaks" ? 100 : MAX_STAT)])) as Record<
          (typeof STAT_FIELDS)[number],
          number
        >;
        const placementRaw = int(f("placement"), 500);
        const placement = placementRaw >= 1 ? placementRaw : null;
        const quit = f("quit") === "on";
        const latePhoto = f("latePhoto") === "on";
        const bonus: Record<string, number> = {};
        const penalty: Record<string, number> = {};
        for (const id of bonusIds) {
          const n = int(f(`b_${id}`), 1000);
          if (n > 0) bonus[id] = n;
        }
        for (const id of penaltyIds) {
          const n = int(f(`p_${id}`), 1000);
          if (n > 0) penalty[id] = n;
        }

        const empty =
          placement === null && !quit && !latePhoto && STAT_FIELDS.every((k) => stats[k] === 0) && Object.keys(bonus).length === 0 && Object.keys(penalty).length === 0;

        if (empty) {
          const { count } = await tx.competitionResult.deleteMany({ where: { teamId: team.id, matchNumber } });
          cleared += count;
          continue;
        }

        const data = {
          ...stats,
          placement,
          quit,
          latePhoto,
          extras: { bonus, penalty } as Prisma.InputJsonValue,
        };
        await tx.competitionResult.upsert({
          where: { teamId_matchNumber: { teamId: team.id, matchNumber } },
          create: { competitionId, teamId: team.id, matchNumber, ...data },
          update: data,
        });
        saved += 1;
      }
    });
  } catch (error) {
    await logServerError("COMPETITION_RESULTS_ERROR", error, { url: `/admin/tournois/${competitionId}` });
    redirect(`${base}?match=${matchNumber}&error=server`);
  }

  await logActivity({
    action: "COMPETITION_RESULTS_SAVED",
    actorId: admin.id,
    actorLabel: `${admin.name} (@${admin.username})`,
    targetLabel: c.name,
    metadata: { competitionId, match: matchNumber, teams: saved, cleared },
  });

  revalidatePath(base);
  revalidatePath(`/admin/tournois/${competitionId}`);
  revalidatePath(`/tournois/${competitionId}`);
  const next = matchNumber < c.matchCount ? matchNumber + 1 : matchNumber;
  redirect(`${base}?match=${next}&ok=saved&saved=${matchNumber}`);
}
