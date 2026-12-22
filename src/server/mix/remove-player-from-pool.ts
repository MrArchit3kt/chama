"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import { requireAdmin } from "@/server/auth/session";
import { logServerError } from "@/lib/log-error";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { mixQueueReturnUrl } from "@/lib/mix-games";

type MixGame = "WARZONE" | "WARZONE_RANKED" | "BO7" | "ROCKET_LEAGUE" | "VERSUS";

function isNextRedirectError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

function gameFrom(v: unknown): MixGame {
  const g = String(v ?? "").trim().toUpperCase();
  if (g === "ROCKET_LEAGUE") return "ROCKET_LEAGUE";
  if (g === "WARZONE_RANKED") return "WARZONE_RANKED";
  if (g === "BO7") return "BO7";
  if (g === "VERSUS") return "VERSUS";
  return "WARZONE";
}

export async function removePlayerFromPool(formData: FormData) {
  const admin = await requireAdmin("mix");
  if (!admin) redirect("/");

  const game = gameFrom(formData.get("game"));
  const returnTo = formData.get("returnTo");
  const back = (query: string) => mixQueueReturnUrl(game, returnTo, query);

  if (!hasAdminPermission(admin.role, admin.adminPermissions, "mix.manage")) {
    redirect(back("error=forbidden"));
  }
  const userId = String(formData.get("userId") ?? "").trim();
  const tempPlayerId = String(formData.get("tempPlayerId") ?? "").trim();

  if (!userId && !tempPlayerId) redirect(back("error=server"));

  try {
    if (userId) {
      if (game === "ROCKET_LEAGUE") {
        await db.user.update({
          where: { id: userId },
          data: { isAvailableForRocketLeagueMix: false, isOnline: false },
        });
      } else if (game === "WARZONE_RANKED") {
        await db.user.update({
          where: { id: userId },
          data: { isAvailableForWarzoneRankedMix: false, isOnline: false },
        });
      } else if (game === "BO7") {
        await db.user.update({
          where: { id: userId },
          data: { isAvailableForBO7Mix: false, isOnline: false },
        });
      } else if (game === "VERSUS") {
        await db.user.update({
          where: { id: userId },
          data: { isAvailableForVersusMix: false, isOnline: false },
        });
      } else {
        await db.user.update({
          where: { id: userId },
          data: { isAvailableForWarzoneMix: false, isOnline: false },
        });
      }
    } else {
      // ✅ IMPORTANT: retire uniquement sur le bon jeu
      const res = await db.tempPlayer.updateMany({
        where: { id: tempPlayerId, game },
        data: { isAvailableForMix: false },
      });

      if (res.count === 0) {
        redirect(back("error=server"));
      }
    }
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    await logServerError("REMOVE_PLAYER_FROM_POOL_ERROR", error);
    redirect(back("error=server"));
  }

  redirect(back("removed=1"));
}