import "server-only";
import webPush from "web-push";
import { db } from "@/lib/prisma";
import { logServerError } from "@/lib/log-error";
import { describePushFailure, isExpiredPushStatus } from "@/lib/push-shared";

// La clé publique est lue ici (au démarrage du serveur) puis transmise au
// navigateur à chaque affichage (getVapidPublicKey) : le navigateur s'abonne
// donc toujours avec la clé qui signe réellement les envois. NEXT_PUBLIC_…
// reste accepté pour les anciens fichiers .env.
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT ?? "mailto:contact@chama-gaming.site";

export function isPushConfigured(): boolean {
  return Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
}

/** Clé publique à donner au navigateur, null si les notifications ne sont pas configurées. */
export function getVapidPublicKey(): string | null {
  return isPushConfigured() ? (VAPID_PUBLIC_KEY as string) : null;
}

if (isPushConfigured()) {
  webPush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY as string, VAPID_PRIVATE_KEY as string);
}

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  /** Même tag = la nouvelle notification remplace l'ancienne au lieu de s'empiler. */
  tag?: string;
};

/**
 * - urgency "high" : Android livre tout de suite, même téléphone en veille
 *   (sinon il peut attendre le prochain réveil de l'appareil) ;
 * - TTL 24 h : un téléphone éteint reçoit encore la notification au rallumage ;
 * - timeout : un service push lent ne bloque jamais l'action qui notifie.
 */
const SEND_OPTIONS = { TTL: 24 * 60 * 60, urgency: "high" as const, timeout: 10_000 };

const SUBSCRIPTION_SELECT = { id: true, endpoint: true, p256dh: true, auth: true, userAgent: true } as const;

type StoredSubscription = { id: string; endpoint: string; p256dh: string; auth: string; userAgent: string | null };

export type PushDeliveryResult = {
  id: string;
  userAgent: string | null;
  ok: boolean;
  /** Abonnement disparu côté navigateur : supprimé de la base. */
  expired: boolean;
  error: string | null;
};

/**
 * Envoie à chaque appareil et tient à jour sa "fiche santé" : dernier envoi
 * réussi, dernier échec et sa raison (page admin Notifications). Les
 * abonnements expirés (404/410) sont supprimés. Ne lève jamais.
 */
async function deliver(subscriptions: StoredSubscription[], payload: PushPayload): Promise<PushDeliveryResult[]> {
  const body = JSON.stringify(payload);

  const results = await Promise.all(
    subscriptions.map(async (sub): Promise<PushDeliveryResult> => {
      try {
        await webPush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body, SEND_OPTIONS);
        return { id: sub.id, userAgent: sub.userAgent, ok: true, expired: false, error: null };
      } catch (error) {
        const statusCode = (error as { statusCode?: number })?.statusCode ?? null;
        const expired = isExpiredPushStatus(statusCode);
        if (!expired) {
          let host = "?";
          try {
            host = new URL(sub.endpoint).host;
          } catch {
            // endpoint illisible : on garde "?"
          }
          await logServerError("PUSH_SEND_ERROR", error, { url: `${host} (HTTP ${statusCode ?? "sans réponse"})` });
        }
        return { id: sub.id, userAgent: sub.userAgent, ok: false, expired, error: describePushFailure(statusCode) };
      }
    }),
  );

  const now = new Date();
  const okIds = results.filter((r) => r.ok).map((r) => r.id);
  const expiredIds = results.filter((r) => r.expired).map((r) => r.id);
  const failures = results.filter((r) => !r.ok && !r.expired);

  try {
    await Promise.all([
      okIds.length > 0
        ? db.pushSubscription.updateMany({
            where: { id: { in: okIds } },
            data: { lastSuccessAt: now, failureCount: 0, lastError: null },
          })
        : null,
      expiredIds.length > 0 ? db.pushSubscription.deleteMany({ where: { id: { in: expiredIds } } }) : null,
      ...failures.map((r) =>
        db.pushSubscription.updateMany({
          where: { id: r.id },
          data: { lastFailureAt: now, lastError: r.error, failureCount: { increment: 1 } },
        }),
      ),
    ]);
  } catch (error) {
    await logServerError("PUSH_BOOKKEEPING_ERROR", error);
  }

  return results;
}

/**
 * Envoie une notification push à tous les appareils d'une liste de joueurs.
 * Best-effort : une erreur d'envoi ne bloque jamais l'action appelante
 * (génération du mix, publication...).
 */
export async function sendPushToUsers(userIds: string[], payload: PushPayload): Promise<void> {
  if (!isPushConfigured() || userIds.length === 0) return;

  try {
    const subscriptions = await db.pushSubscription.findMany({
      where: { userId: { in: [...new Set(userIds)] } },
      select: SUBSCRIPTION_SELECT,
    });
    if (subscriptions.length > 0) await deliver(subscriptions, payload);
  } catch (error) {
    await logServerError("PUSH_SEND_ERROR", error);
  }
}

/** Envoie une notification push à tous les utilisateurs actifs du site. */
export async function sendPushToAllActiveUsers(payload: PushPayload): Promise<void> {
  if (!isPushConfigured()) return;

  const users = await db.user.findMany({
    where: { status: "ACTIVE" },
    select: { id: true },
  });

  await sendPushToUsers(
    users.map((u) => u.id),
    payload,
  );
}

/**
 * Notification de test (bouton du profil ou de la page admin) : à un seul
 * appareil (endpoint) ou à tous ceux d'un joueur. Renvoie le résultat de
 * chaque appareil, ou null si les notifications ne sont pas configurées.
 */
export async function sendTestPush(
  target: { userId: string; endpoint?: string },
  payload: PushPayload,
): Promise<PushDeliveryResult[] | null> {
  if (!isPushConfigured()) return null;

  const subscriptions = await db.pushSubscription.findMany({
    where: { userId: target.userId, ...(target.endpoint ? { endpoint: target.endpoint } : {}) },
    select: SUBSCRIPTION_SELECT,
  });
  return deliver(subscriptions, payload);
}

type IncomingSubscription = {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown } | null;
} | null;

/**
 * Adresse d'un service push acceptable : https, nom de domaine public. Le
 * serveur enverra des requêtes à cette adresse : on refuse localhost, les
 * IP et les noms internes (pas de requête vers le réseau du serveur).
 */
function isAcceptableEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
      return false;
    }
    if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return false;
    return host.includes(".");
  } catch {
    return false;
  }
}

/**
 * Enregistre l'abonnement d'un appareil : activation, resynchro à
 * l'ouverture du site, ou renouvellement décidé par le navigateur
 * (`oldEndpoint` = l'ancien abonnement, supprimé).
 */
export async function savePushSubscription(
  userId: string,
  subscription: IncomingSubscription,
  userAgent: string | null,
  oldEndpoint?: string | null,
): Promise<boolean> {
  const endpoint = typeof subscription?.endpoint === "string" ? subscription.endpoint : "";
  const p256dh = typeof subscription?.keys?.p256dh === "string" ? subscription.keys.p256dh : "";
  const auth = typeof subscription?.keys?.auth === "string" ? subscription.keys.auth : "";
  if (!isAcceptableEndpoint(endpoint) || !p256dh || !auth || p256dh.length > 512 || auth.length > 512) return false;

  const ua = userAgent ? userAgent.slice(0, 500) : null;
  const now = new Date();

  try {
    await db.pushSubscription.upsert({
      where: { endpoint },
      update: { userId, p256dh, auth, userAgent: ua, lastSeenAt: now },
      create: { userId, endpoint, p256dh, auth, userAgent: ua, lastSeenAt: now },
    });
    if (oldEndpoint && oldEndpoint !== endpoint) {
      await db.pushSubscription.deleteMany({ where: { endpoint: oldEndpoint, userId } });
    }
    return true;
  } catch (error) {
    await logServerError("SUBSCRIBE_PUSH_ERROR", error);
    return false;
  }
}
