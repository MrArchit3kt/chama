// Service worker minimal : uniquement les notifications push (pas de cache
// offline — on ne veut pas risquer de servir des pages périmées).

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Chrome/Android vérifie la présence d'un gestionnaire fetch pour juger un
// site "installable" (condition de beforeinstallprompt) — sans lui, le
// bouton d'install en un clic peut ne jamais se proposer sur certains
// appareils/versions. Pur passage au réseau, aucun cache ajouté (voir le
// commentaire en tête de fichier : volontairement pas de mode hors-ligne).
self.addEventListener("fetch", (event) => {
  event.respondWith(fetch(event.request));
});

function readPayload(data) {
  if (!data) return {};
  try {
    return data.json() || {};
  } catch {
    try {
      return { body: data.text() };
    } catch {
      return {};
    }
  }
}

self.addEventListener("push", (event) => {
  // Toujours afficher une notification, même sans contenu : un push
  // "silencieux" est interdit (Safari/iPhone finit par couper l'abonnement,
  // Chrome affiche un message générique à la place).
  const payload = readPayload(event.data);
  const title = payload.title || "CHAMA";
  const url = payload.url || "/";

  const options = {
    body: payload.body || "Nouvelle notification sur CHAMA",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url },
  };
  // Même tag = la nouvelle remplace l'ancienne ; renotify refait sonner.
  // (renotify sans tag est refusé par Chrome.)
  if (payload.tag) {
    options.tag = payload.tag;
    options.renotify = true;
  }

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);

      // Pastille sur l'icône de l'app (PWA installée) — pas supporté partout.
      if ("setAppBadge" in self.navigator) {
        try {
          const clientsList = await self.clients.matchAll({ type: "window" });
          if (clientsList.length === 0) await self.navigator.setAppBadge(1);
        } catch {
          // ignore
        }
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;

  event.waitUntil(
    (async () => {
      if ("clearAppBadge" in self.navigator) self.navigator.clearAppBadge().catch(() => {});

      const clientsList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const ours = clientsList.filter((client) => new URL(client.url).origin === self.location.origin);

      const exact = ours.find((client) => client.url === target);
      if (exact && "focus" in exact) return exact.focus();

      for (const client of ours) {
        // navigate() échoue sur un onglet que ce service worker ne contrôle
        // pas encore : dans ce cas on ouvre simplement une nouvelle fenêtre.
        try {
          if ("navigate" in client) {
            const navigated = await client.navigate(target);
            if (navigated) return navigated.focus();
          }
        } catch {
          // on essaie autrement
        }
      }

      return self.clients.openWindow(target);
    })(),
  );
});

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// Le navigateur renouvelle parfois l'abonnement de lui-même (expiration,
// mise à jour...). Sans ça le serveur garderait l'ancien et le joueur ne
// recevrait plus rien sans le savoir : on se réabonne et on prévient le site.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const oldEndpoint = event.oldSubscription ? event.oldSubscription.endpoint : null;
      let subscription = event.newSubscription || (await self.registration.pushManager.getSubscription());

      if (!subscription) {
        let key = event.oldSubscription?.options?.applicationServerKey || null;
        if (!key) {
          const response = await fetch("/api/push/public-key", { cache: "no-store" });
          const data = await response.json();
          key = data.key ? urlBase64ToUint8Array(data.key) : null;
        }
        if (!key) return;
        subscription = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }

      await fetch("/api/push/subscription", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: subscription.toJSON(), oldEndpoint }),
      });
    })().catch(() => {
      // Échec : la resynchro à la prochaine ouverture du site (PushSync) rattrapera.
    }),
  );
});
