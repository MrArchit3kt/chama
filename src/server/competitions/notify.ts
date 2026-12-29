import "server-only";
import { db } from "@/lib/prisma";
import { logServerError } from "@/lib/log-error";
import { sendPushToUsers } from "@/lib/push";
import type { NotificationType } from "@/generated/prisma/enums";

type Message = { title: string; message: string; url: string; type?: NotificationType; tag?: string };

/** Notification dans le site + push, en best-effort (une erreur ici ne casse jamais l'action). */
export async function notifyUsers(userIds: string[], msg: Message) {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  try {
    await db.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        type: msg.type ?? "INFO",
        channel: "IN_APP" as const,
        status: "PENDING" as const,
        title: msg.title,
        message: msg.message,
        url: msg.url,
      })),
    });
    await sendPushToUsers(ids, { title: msg.title, body: msg.message, url: msg.url, tag: msg.tag });
  } catch (error) {
    await logServerError("COMPETITION_NOTIFY_ERROR", error, { url: `/admin/tournois` });
  }
}

/** Messages différents par joueur (ex. « ton équipe finit 2e ») : une notification chacun. */
export async function notifyEach(messages: { userId: string; msg: Message }[]) {
  if (messages.length === 0) return;
  try {
    await db.notification.createMany({
      data: messages.map(({ userId, msg }) => ({
        userId,
        type: msg.type ?? "INFO",
        channel: "IN_APP" as const,
        status: "PENDING" as const,
        title: msg.title,
        message: msg.message,
        url: msg.url,
      })),
    });
    await Promise.all(
      messages.map(({ userId, msg }) => sendPushToUsers([userId], { title: msg.title, body: msg.message, url: msg.url, tag: msg.tag })),
    );
  } catch (error) {
    await logServerError("COMPETITION_NOTIFY_ERROR", error);
  }
}

/** Joueurs à prévenir d'une annonce générale (même public que les annonces du fil). */
export async function activeMemberIds(excludeId?: string) {
  const users = await db.user.findMany({
    where: { status: "ACTIVE", registrationStatus: "APPROVED", ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  return users.map((u) => u.id);
}
