/**
 * Notifications push : fonctions pures partagées entre le navigateur
 * (profil, bannière, resynchro) et le serveur (page admin, envoi). Aucune
 * dépendance navigateur ou base de données ici : tout se teste avec Vitest.
 */

/** Ce qui empêche (ou non) de recevoir des notifications sur l'appareil courant. */
export type PushEnvironment =
  | { kind: "ok" }
  /** iPhone/iPad : le push n'existe que dans l'appli ajoutée à l'écran d'accueil. */
  | { kind: "ios-needs-install" }
  /** iOS trop ancien (push web arrivé avec iOS 16.4). */
  | { kind: "ios-too-old"; version: string }
  /** Navigateur intégré d'une appli (Instagram, Discord...) : pas de push possible. */
  | { kind: "in-app"; app: string }
  | { kind: "unsupported" };

export type PushEnvironmentInput = {
  userAgent: string;
  /** Ouvert depuis l'icône de l'écran d'accueil (display-mode: standalone). */
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  /** navigator.maxTouchPoints : distingue un iPad (UA "Macintosh") d'un Mac. */
  maxTouchPoints?: number;
};

const IN_APP_BROWSERS: [RegExp, string][] = [
  [/Instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS/i, "Facebook"],
  [/Messenger/i, "Messenger"],
  [/Snapchat/i, "Snapchat"],
  [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
  [/Discord/i, "Discord"],
  [/LinkedInApp/i, "LinkedIn"],
  [/Twitter/i, "X (Twitter)"],
];

export function isIOSDevice(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iphone|ipad|ipod/i.test(userAgent)) return true;
  // iPadOS se présente comme un Mac en mode "site de bureau".
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/** "16.3" pour "CPU iPhone OS 16_3 like Mac OS X", null si introuvable. */
export function iosVersion(userAgent: string): string | null {
  const m = userAgent.match(/OS (\d+)[_.](\d+)/i);
  return m ? `${m[1]}.${m[2]}` : null;
}

export function classifyPushEnvironment(input: PushEnvironmentInput): PushEnvironment {
  const ua = input.userAgent;

  for (const [pattern, app] of IN_APP_BROWSERS) {
    if (pattern.test(ua)) return { kind: "in-app", app };
  }

  if (isIOSDevice(ua, input.maxTouchPoints)) {
    const version = iosVersion(ua);
    if (version) {
      const [major, minor] = version.split(".").map(Number);
      if (major < 16 || (major === 16 && minor < 4)) return { kind: "ios-too-old", version };
    }
    if (!input.standalone) return { kind: "ios-needs-install" };
  }

  if (!input.hasServiceWorker || !input.hasPushManager || !input.hasNotification) {
    return { kind: "unsupported" };
  }
  return { kind: "ok" };
}

/** Libellé court d'un appareil à partir de son user-agent (page admin, profil). */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  if (!ua) return "Appareil inconnu";

  const device = /iphone/i.test(ua)
    ? "iPhone"
    : /ipad/i.test(ua)
      ? "iPad"
      : /android/i.test(ua)
        ? /mobile/i.test(ua)
          ? "Android"
          : "Tablette Android"
        : /windows/i.test(ua)
          ? "PC Windows"
          : /macintosh|mac os x/i.test(ua)
            ? "Mac"
            : /linux/i.test(ua)
              ? "PC Linux"
              : "Appareil";

  const browser = /SamsungBrowser/i.test(ua)
    ? "Samsung Internet"
    : /Edg(A|iOS)?\//i.test(ua)
      ? "Edge"
      : /OPR\/|Opera/i.test(ua)
        ? "Opera"
        : /Firefox|FxiOS/i.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/i.test(ua)
            ? "Chrome"
            : /Safari/i.test(ua)
              ? "Safari"
              : null;

  // Sur iPhone/iPad, un abonnement push vient forcément de l'appli écran d'accueil.
  if (device === "iPhone" || device === "iPad") return `${device} · appli écran d’accueil`;
  return browser ? `${device} · ${browser}` : device;
}

/**
 * Explication lisible d'un échec d'envoi (code HTTP du service push :
 * Google, Apple, Mozilla...). `null` = pas de réponse (réseau, délai).
 */
export function describePushFailure(statusCode: number | null | undefined): string {
  switch (statusCode) {
    case 404:
    case 410:
      return "Abonnement expiré : le joueur doit réactiver les notifications.";
    case 401:
    case 403:
      return "Clé refusée (abonnement créé avec une autre clé) : se corrige quand le joueur rouvre le site.";
    case 400:
      return "Abonnement invalide refusé par le service push.";
    case 413:
      return "Message trop long.";
    case 429:
      return "Trop d’envois d’un coup : le service push a demandé d’attendre.";
    default:
      if (statusCode && statusCode >= 500) return "Service push momentanément indisponible.";
      return "Service push injoignable (réseau ou délai dépassé).";
  }
}

/** Abonnement à supprimer : le service push dit qu'il n'existe plus. */
export function isExpiredPushStatus(statusCode: number | null | undefined): boolean {
  return statusCode === 404 || statusCode === 410;
}
