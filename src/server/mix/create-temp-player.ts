"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { requireAdmin } from "@/server/auth/session";
import { logServerError } from "@/lib/log-error";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { mixQueueReturnUrl } from "@/lib/mix-games";

type MixGame = "WARZONE" | "WARZONE_RANKED" | "BO7" | "ROCKET_LEAGUE" | "VERSUS";

const RL_RANKS = [
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "DIAMOND",
  "CHAMPION",
  "GRAND_CHAMPION",
  "SSL",
] as const;

const createTempPlayerSchema = z.object({
  game: z.enum(["WARZONE", "WARZONE_RANKED", "BO7", "ROCKET_LEAGUE", "VERSUS"]).default("WARZONE"),
  nickname: z.string().trim().min(2).max(40),
  note: z.string().trim().max(200).optional(),
  rocketLeagueRank: z.enum(RL_RANKS).optional(),
});

function isNextRedirectError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

export async function createTempPlayer(formData: FormData) {
  const admin = await requireAdmin("mix");
  if (!admin) redirect("/");

  const rawGame = String(formData.get("game") ?? "WARZONE").trim().toUpperCase();
  const game: MixGame =
    rawGame === "ROCKET_LEAGUE"
      ? "ROCKET_LEAGUE"
      : rawGame === "WARZONE_RANKED"
        ? "WARZONE_RANKED"
        : rawGame === "BO7"
          ? "BO7"
          : rawGame === "VERSUS"
            ? "VERSUS"
            : "WARZONE";
  const returnTo = formData.get("returnTo");
  const back = (query: string) => mixQueueReturnUrl(game, returnTo, query);

  if (!hasAdminPermission(admin.role, admin.adminPermissions, "mix.manage")) {
    redirect(back("error=forbidden"));
  }

  const parsed = createTempPlayerSchema.safeParse({
    game,
    nickname: String(formData.get("nickname") ?? ""),
    note: String(formData.get("note") ?? ""),
    rocketLeagueRank:
      String(formData.get("rocketLeagueRank") ?? "").trim().toUpperCase() || undefined,
  });

  if (!parsed.success) {
    redirect(back("error=validation"));
  }

  const nickname = parsed.data.nickname.trim();
  const note = parsed.data.note?.trim() || null;

  // ✅ RL : impose rang si les invités participent au mix RL
  if (game === "ROCKET_LEAGUE" && !parsed.data.rocketLeagueRank) {
    redirect(back("error=rank_missing"));
  }

  try {
    // Doublon temp player uniquement dans le même game ET dispo
    const existingTempPlayer = await db.tempPlayer.findFirst({
      where: {
        game,
        isAvailableForMix: true,
        nickname: { equals: nickname, mode: "insensitive" },
      },
      select: { id: true },
    });

    if (existingTempPlayer) {
      redirect(back("error=nickname_taken"));
    }

    // Collision avec un user existant (global)
    const existingUser = await db.user.findFirst({
      where: {
        OR: [
          { displayName: { equals: nickname, mode: "insensitive" } },
          { username: { equals: nickname.toLowerCase(), mode: "insensitive" } },
          { warzoneUsername: { equals: nickname, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    });

    if (existingUser) {
      redirect(back("error=nickname_taken"));
    }

    // Invité déjà venu (même pseudo, même jeu) : on le remet dans la file
    // plutôt que de créer un doublon.
    const previousGuest = await db.tempPlayer.findFirst({
      where: {
        game,
        isAvailableForMix: false,
        nickname: { equals: nickname, mode: "insensitive" },
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    });

    if (previousGuest) {
      await db.tempPlayer.update({
        where: { id: previousGuest.id },
        data: {
          isAvailableForMix: true,
          ...(note ? { note } : {}),
          ...(game === "ROCKET_LEAGUE" ? { rocketLeagueRank: parsed.data.rocketLeagueRank! } : {}),
        },
      });
    } else {
      await db.tempPlayer.create({
        data: {
          game,
          nickname,
          note,
          isAvailableForMix: true,
          rocketLeagueRank:
            game === "ROCKET_LEAGUE" ? parsed.data.rocketLeagueRank! : null,
          createdById: admin.id,
        },
      });
    }
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    await logServerError("CREATE_TEMP_PLAYER_ERROR", error);
    redirect(back("error=server"));
  }

  redirect(back("added=1"));
}