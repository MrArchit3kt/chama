/**
 * Notifications push côté navigateur : utilisé par le profil (PushOptIn),
 * la bannière (PushOptInPrompt) et la resynchro silencieuse (PushSync).
 * À n'appeler que dans le navigateur (useEffect, gestionnaires de clic).
 */
import { subscribeToPush } from "@/server/notifications/subscribe-push";
import { classifyPushEnvironment, isIOSDevice, type PushEnvironment } from "@/lib/push-shared";

/** Événement envoyé par PushSync quand il faut un clic du joueur pour se réabonner (Safari). */
export const PUSH_NEEDS_CLICK_EVENT = "chama:push-needs-click";

/**
 * La bannière "Active les notifications" est prioritaire sur "Installe
 * l'application" (sinon les deux se superposent en bas de l'écran) :
 * elle signale qu'elle est ouverte par cet attribut + cet événement.
 */
export const PUSH_PROMPT_EVENT = "chama:push-prompt";

export function setPushPromptOpen(open: boolean): void {
  if (open) document.documentElement.dataset.pushPrompt = "open";
  else delete document.documentElement.dataset.pushPrompt;
  window.dispatchEvent(new Event(PUSH_PROMPT_EVENT));
}

export function isPushPromptOpen(): boolean {
  return document.documentElement.dataset.pushPrompt === "open";
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i++) bytes[i] = rawData.charCodeAt(i);
  return bytes;
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function readPushEnvironment(): PushEnvironment {
  return classifyPushEnvironment({
    userAgent: navigator.userAgent,
    standalone: isStandalone(),
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
  });
}

export function isBrave(): boolean {
  return "brave" in navigator;
}

export function isIOS(): boolean {
  return isIOSDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

/** Enregistre (ou met à jour) le service worker et attend qu'il soit actif. */
export async function getPushRegistration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

export async function getLocalSubscription(): Promise<PushSubscription | null> {
  const registration = await getPushRegistration();
  return registration.pushManager.getSubscription();
}

function subscribedWithKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true; // navigateur qui ne l'expose pas : on ne peut pas comparer
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((value, index) => value === key[index]);
}

export type PushSyncResult =
  | { status: "on"; endpoint: string }
  | { status: "off" }
  | { status: "error"; reason: "subscribe-failed" | "save-failed"; detail?: string };

/**
 * Remet l'abonnement de cet appareil d'aplomb et le confirme au serveur :
 * - abonnement créé avec une ancienne clé -> remplacé ;
 * - abonnement perdu alors que la permission est accordée -> recréé
 *   (si `subscribeIfMissing`) ;
 * - abonnement présent -> renvoyé au serveur (qui a pu le supprimer).
 */
export function syncPushSubscription(
  vapidPublicKey: string,
  options: { subscribeIfMissing: boolean },
): Promise<PushSyncResult> {
  // Un appel à la fois dans la page : la resynchro silencieuse (PushSync) et
  // un clic sur "Activer" simultanés créeraient sinon deux abonnements.
  const run = syncQueue.then(() => doSync(vapidPublicKey, options));
  syncQueue = run.catch(() => undefined);
  return run;
}

let syncQueue: Promise<unknown> = Promise.resolve();

async function doSync(vapidPublicKey: string, options: { subscribeIfMissing: boolean }): Promise<PushSyncResult> {
  const registration = await getPushRegistration();
  const key = urlBase64ToUint8Array(vapidPublicKey);

  let subscription = await registration.pushManager.getSubscription();
  let oldEndpoint: string | null = null;

  if (subscription && !subscribedWithKey(subscription, key)) {
    oldEndpoint = subscription.endpoint;
    await subscription.unsubscribe().catch(() => false);
    subscription = null;
  }

  if (!subscription) {
    if (!options.subscribeIfMissing || Notification.permission !== "granted") return { status: "off" };
    try {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch (error) {
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      return { status: "error", reason: "subscribe-failed", detail };
    }
  }

  const saved = await subscribeToPush(subscription.toJSON(), navigator.userAgent, oldEndpoint);
  return saved.ok ? { status: "on", endpoint: subscription.endpoint } : { status: "error", reason: "save-failed" };
}

// ---------- "Plus tard" : rappel différé plutôt que jamais ----------

/** Vrai si la bannière `key` a été repoussée et que le délai n'est pas écoulé. */
export function isSnoozed(key: string): boolean {
  const raw = localStorage.getItem(key);
  if (!raw) return false;
  // Anciennes versions : "1" = fermé pour toujours. On repropose une fois.
  const until = Number(raw);
  return Number.isFinite(until) && until > Date.now();
}

export function snooze(key: string, days: number): void {
  localStorage.setItem(key, String(Date.now() + days * 24 * 60 * 60 * 1000));
}

/** Trajet exact pour réautoriser les notifications une fois bloquées. */
export function reenableInstructions(): string {
  const ua = navigator.userAgent;
  const isAndroid = /android/i.test(ua);
  const isFirefox = /firefox|fxios/i.test(ua);
  const isSamsung = /SamsungBrowser/i.test(ua);
  const isSafariOnly = /safari/i.test(ua) && !/chrome|crios|fxios|edg/i.test(ua);

  if (isIOS()) {
    return "Réglages de l’iPhone → Notifications → CHAMA → Autoriser les notifications.";
  }
  if (isAndroid && isSamsung) {
    return "Menu ≡ → Réglages → Sites et téléchargements → Notifications → autorise chama-gaming.site, puis reviens ici.";
  }
  if (isAndroid) {
    return "Appuie sur le cadenas (ou les réglages) à gauche de l’adresse → Autorisations → Notifications → Autoriser. Vérifie aussi dans Réglages Android → Applis → Chrome (ou CHAMA) → Notifications que tout est activé.";
  }
  if (isSafariOnly) {
    return "Menu Safari → Réglages → Sites web → Notifications → chama-gaming.site → Autoriser, puis recharge la page.";
  }
  if (isFirefox) {
    return "Clique sur le cadenas à gauche de l’adresse → Autorisations → Notifications → Autoriser, puis recharge la page.";
  }
  return "Clique sur le cadenas à gauche de l’adresse du site → Paramètres du site → Notifications → Autoriser, puis recharge la page.";
}
