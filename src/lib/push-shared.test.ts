import { describe, expect, it } from "vitest";
import {
  classifyPushEnvironment,
  describePushFailure,
  deviceLabel,
  iosVersion,
  isExpiredPushStatus,
} from "./push-shared";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  iphoneOld:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  androidSamsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
  androidFacebook:
    "Mozilla/5.0 (Linux; Android 14; SM-S911B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.0;]",
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
};

const full = { hasServiceWorker: true, hasPushManager: true, hasNotification: true };

describe("classifyPushEnvironment", () => {
  it("iPhone dans Safari : il faut l'appli écran d'accueil", () => {
    expect(
      classifyPushEnvironment({ userAgent: UA.iphoneSafari, standalone: false, ...full, hasPushManager: false }),
    ).toEqual({ kind: "ios-needs-install" });
  });

  it("iPhone dans Chrome : même chose (l'ajout à l'écran d'accueil existe aussi)", () => {
    expect(classifyPushEnvironment({ userAgent: UA.iphoneChrome, standalone: false, ...full }).kind).toBe(
      "ios-needs-install",
    );
  });

  it("iPhone depuis l'icône de l'écran d'accueil : OK", () => {
    expect(classifyPushEnvironment({ userAgent: UA.iphoneSafari, standalone: true, ...full })).toEqual({ kind: "ok" });
  });

  it("iOS antérieur à 16.4 : trop ancien", () => {
    expect(classifyPushEnvironment({ userAgent: UA.iphoneOld, standalone: true, ...full })).toEqual({
      kind: "ios-too-old",
      version: "16.3",
    });
  });

  it("iPad en mode bureau (UA de Mac + écran tactile) : traité comme un iPad", () => {
    expect(
      classifyPushEnvironment({ userAgent: UA.ipadDesktopMode, standalone: false, maxTouchPoints: 5, ...full }).kind,
    ).toBe("ios-needs-install");
  });

  it("Mac (pas tactile) dans Safari : OK", () => {
    expect(classifyPushEnvironment({ userAgent: UA.macSafari, standalone: false, maxTouchPoints: 0, ...full }).kind).toBe(
      "ok",
    );
  });

  it("navigateurs intégrés des applis : à ouvrir dans le vrai navigateur", () => {
    expect(classifyPushEnvironment({ userAgent: UA.iphoneInstagram, standalone: false, ...full })).toEqual({
      kind: "in-app",
      app: "Instagram",
    });
    expect(classifyPushEnvironment({ userAgent: UA.androidFacebook, standalone: false, ...full })).toEqual({
      kind: "in-app",
      app: "Facebook",
    });
  });

  it("Android Chrome : OK ; navigateur sans Push API : non supporté", () => {
    expect(classifyPushEnvironment({ userAgent: UA.androidChrome, standalone: false, ...full }).kind).toBe("ok");
    expect(
      classifyPushEnvironment({ userAgent: UA.androidChrome, standalone: false, ...full, hasPushManager: false }).kind,
    ).toBe("unsupported");
  });
});

describe("deviceLabel", () => {
  it("reconnaît les appareils et navigateurs courants", () => {
    expect(deviceLabel(UA.iphoneSafari)).toBe("iPhone · appli écran d’accueil");
    expect(deviceLabel(UA.androidChrome)).toBe("Android · Chrome");
    expect(deviceLabel(UA.androidSamsung)).toBe("Android · Samsung Internet");
    expect(deviceLabel(UA.windowsChrome)).toBe("PC Windows · Chrome");
    expect(deviceLabel(UA.windowsEdge)).toBe("PC Windows · Edge");
    expect(deviceLabel(UA.macSafari)).toBe("Mac · Safari");
    expect(deviceLabel(null)).toBe("Appareil inconnu");
  });
});

describe("erreurs d'envoi", () => {
  it("404/410 = abonnement expiré, à supprimer", () => {
    expect(isExpiredPushStatus(410)).toBe(true);
    expect(isExpiredPushStatus(404)).toBe(true);
    expect(isExpiredPushStatus(403)).toBe(false);
    expect(describePushFailure(410)).toMatch(/expiré/);
  });

  it("donne une raison lisible pour les autres cas", () => {
    expect(describePushFailure(403)).toMatch(/Clé refusée/);
    expect(describePushFailure(503)).toMatch(/indisponible/);
    expect(describePushFailure(null)).toMatch(/injoignable/);
  });

  it("lit la version d'iOS", () => {
    expect(iosVersion(UA.iphoneSafari)).toBe("17.5");
    expect(iosVersion(UA.windowsChrome)).toBeNull();
  });
});
