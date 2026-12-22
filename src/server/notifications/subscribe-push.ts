"use server";

import { requireAuth } from "@/server/auth/session";
import { savePushSubscription } from "@/lib/push";

type PushSubscriptionInput = {
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
};

/**
 * Enregistre (ou met à jour) l'abonnement push du navigateur courant pour
 * l'utilisateur connecté : activation depuis le profil ou la bannière, et
 * resynchro automatique à l'ouverture du site (PushSync). `oldEndpoint` :
 * abonnement remplacé sur cet appareil (clé changée), supprimé.
 */
export async function subscribeToPush(
  subscription: PushSubscriptionInput,
  userAgent?: string,
  oldEndpoint?: string | null,
): Promise<{ ok: boolean }> {
  const user = await requireAuth();
  if (!user) return { ok: false };

  const ok = await savePushSubscription(user.id, subscription, userAgent ?? null, oldEndpoint ?? null);
  return { ok };
}
