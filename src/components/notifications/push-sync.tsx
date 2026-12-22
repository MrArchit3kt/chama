"use client";

import { useEffect } from "react";
import { PUSH_NEEDS_CLICK_EVENT, readPushEnvironment, syncPushSubscription } from "@/lib/push-client";

const SYNC_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Resynchro silencieuse des notifications push à l'ouverture du site (au
 * plus toutes les 6 h par compte et par appareil). Corrige sans rien
 * demander au joueur les cas où il croit avoir les notifications alors que
 * le serveur ne peut plus le joindre :
 * - abonnement renouvelé par le navigateur, ou supprimé côté serveur ;
 * - abonnement créé avec une ancienne clé du serveur ;
 * - même appareil, autre compte connecté.
 * Si le navigateur exige un clic pour se réabonner (Safari), la bannière
 * PushOptInPrompt prend le relais.
 */
export function PushSync({ userId, vapidPublicKey }: { userId: string; vapidPublicKey: string | null }) {
  useEffect(() => {
    if (!vapidPublicKey) return;

    try {
      if (readPushEnvironment().kind !== "ok" || Notification.permission !== "granted") return;
    } catch {
      return;
    }

    const storageKey = `chama_push_sync_${userId}`;
    const last = Number(localStorage.getItem(storageKey) ?? 0);
    if (Date.now() - last < SYNC_EVERY_MS) return;

    syncPushSubscription(vapidPublicKey, { subscribeIfMissing: true })
      .then((result) => {
        if (result.status === "on") localStorage.setItem(storageKey, String(Date.now()));
        else if (result.status === "error" && result.reason === "subscribe-failed") {
          window.dispatchEvent(new Event(PUSH_NEEDS_CLICK_EVENT));
        }
      })
      .catch(() => {
        // Réseau ou service worker indisponible : on réessaiera à la prochaine ouverture.
      });
  }, [userId, vapidPublicKey]);

  return null;
}
