"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import { requireAdmin } from "@/server/auth/session";
import { logServerError } from "@/lib/log-error";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { syncTeamRosterToOtherBoards } from "@/lib/tournament-team-sync";

function isNextRedirectError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

export async function addScoreTeam(formData: FormData) {
  const admin = await requireAdmin("points");
  if (!admin) redirect("/");

  const gameModeId = String(formData.get("gameModeId") ?? "").trim();
  const boardId = String(formData.get("boardId") ?? "").trim();
  const tournamentId = String(formData.get("tournamentId") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();

  if (!tournamentId) redirect("/admin/tournaments?error=validation");
  const backTo = `/admin/tournaments/${tournamentId}`;

  if (!hasAdminPermission(admin.role, admin.adminPermissions, "points.board")) {
    redirect(`${backTo}?error=forbidden`);
  }

  if (!gameModeId || !boardId || !name) {
    redirect(`${backTo}?error=validation`);
  }

  try {
    const board = await db.scoreBoard.findUnique({
      where: { id: boardId },
      select: { id: true, gameModeId: true, finishedAt: true },
    });

    if (!board || board.gameModeId !== gameModeId) {
      redirect(`${backTo}?error=server`);
    }
    if (board.finishedAt) redirect(`${backTo}?error=board_finished`);

    await db.scoreTeam.create({
      data: { boardId, name },
    });

    // Propage cette équipe (encore vide) aux autres parties déjà créées du
    // tournoi, pour que la composition reste identique partout, même si
    // l'admin ajoute une équipe après coup plutôt qu'au moment de créer
    // chaque partie.
    await syncTeamRosterToOtherBoards(tournamentId, boardId);
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    await logServerError("ADD_SCORE_TEAM_ERROR", error);
    redirect(`${backTo}?error=server`);
  }

  redirect(`${backTo}?team_added=1`);
}
