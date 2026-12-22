"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { getSessionUser } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { rateLimit } from "@/lib/rate-limit";
import { logServerError } from "@/lib/log-error";
import { logActivity } from "@/lib/activity-log";

/**
 * Notes entre joueurs, façon avis Google : 1 à 5 étoiles + un commentaire
 * facultatif. Tout le monde voit la moyenne ; les commentaires ne sont
 * visibles que des admins (fiche du joueur). Une seule note par couple
 * joueur → joueur, modifiable à tout moment.
 */

export type RateState =
  | { status: "idle" }
  | { status: "saved"; message: string; at: number }
  | { status: "error"; message: string; at: number };

const MAX_COMMENT = 500;

async function activeUser() {
  const [user, features] = await Promise.all([getSessionUser(), getSiteFeatures()]);
  if (!user || !features.ratings) return null;
  if (user.status !== "ACTIVE" || user.registrationStatus !== "APPROVED" || !user.hasAcceptedRules) return null;
  return user;
}

export async function ratePlayer(_prev: RateState, formData: FormData): Promise<RateState> {
  const user = await activeUser();
  if (!user) return { status: "error", message: "Connecte-toi pour noter un joueur.", at: Date.now() };

  const ratedId = String(formData.get("ratedId") ?? "");
  const stars = Number(formData.get("stars"));
  const comment = String(formData.get("comment") ?? "").trim().slice(0, MAX_COMMENT) || null;

  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return { status: "error", message: "Choisis entre 1 et 5 étoiles.", at: Date.now() };
  }
  if (!ratedId || ratedId === user.id) {
    return { status: "error", message: "Tu ne peux pas te noter toi-même 😉", at: Date.now() };
  }
  if (!rateLimit(`rate-player:${user.id}`, 30, 10 * 60 * 1000)) {
    return { status: "error", message: "Trop de notes d’affilée, réessaie plus tard.", at: Date.now() };
  }

  try {
    const target = await db.user.findUnique({
      where: { id: ratedId },
      select: { username: true, status: true, registrationStatus: true },
    });
    if (!target || target.registrationStatus !== "APPROVED") {
      return { status: "error", message: "Joueur introuvable.", at: Date.now() };
    }

    await db.playerRating.upsert({
      where: { raterId_ratedId: { raterId: user.id, ratedId } },
      create: { raterId: user.id, ratedId, stars, comment },
      update: { stars, comment },
    });

    revalidatePath(`/membres/${target.username}`);
    revalidatePath("/membres");
    return { status: "saved", message: "Merci, ta note est enregistrée.", at: Date.now() };
  } catch (error) {
    await logServerError("RATE_PLAYER_ERROR", error, { userId: user.id });
    return { status: "error", message: "Erreur serveur, réessaie.", at: Date.now() };
  }
}

export async function removeMyRating(ratedId: string): Promise<{ ok: boolean }> {
  const user = await activeUser();
  if (!user) return { ok: false };
  await db.playerRating.deleteMany({ where: { raterId: user.id, ratedId } });
  const target = await db.user.findUnique({ where: { id: ratedId }, select: { username: true } });
  if (target) revalidatePath(`/membres/${target.username}`);
  revalidatePath("/membres");
  return { ok: true };
}

/** Modération : un admin retire une note abusive (journalisé). */
export async function deleteRating(ratingId: string): Promise<{ ok: boolean }> {
  const user = await getSessionUser();
  if (!user || (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") || user.status !== "ACTIVE") return { ok: false };

  const rating = await db.playerRating.findUnique({
    where: { id: ratingId },
    select: {
      stars: true,
      comment: true,
      rater: { select: { id: true, username: true } },
      rated: { select: { id: true, username: true } },
    },
  });
  if (!rating) return { ok: true };

  await db.playerRating.delete({ where: { id: ratingId } });
  await logActivity({
    action: "RATING_DELETED",
    actorId: user.id,
    actorLabel: `${user.name} (@${user.username})`,
    targetId: rating.rated.id,
    targetLabel: `@${rating.rated.username}`,
    metadata: {
      auteur: `@${rating.rater.username}`,
      etoiles: rating.stars,
      commentaire: rating.comment?.slice(0, 200) ?? null,
    },
  });

  revalidatePath(`/membres/${rating.rated.username}`);
  revalidatePath("/membres");
  return { ok: true };
}
