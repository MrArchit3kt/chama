"use server";

import { requireAdmin, requireAuth } from "@/server/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { sendTestPush } from "@/lib/push";
import { deviceLabel } from "@/lib/push-shared";

export type TestPushResult = { ok: boolean; message: string };

/**
 * Bouton "Envoyer une notification de test" du profil : uniquement vers
 * l'appareil courant, pour que le joueur vérifie lui-même que ça arrive.
 */
export async function sendTestPushToMyDevice(endpoint: string): Promise<TestPushResult> {
  const user = await requireAuth();
  if (!user) return { ok: false, message: "Connecte-toi d’abord." };
  if (typeof endpoint !== "string" || !endpoint) return { ok: false, message: "Notifications pas activées sur cet appareil." };
  if (!rateLimit(`push-test:${user.id}`, 5, 10 * 60 * 1000)) {
    return { ok: false, message: "Trop de tests d’affilée : réessaie dans quelques minutes." };
  }

  const results = await sendTestPush(
    { userId: user.id, endpoint },
    {
      title: "CHAMA · Test réussi ✅",
      body: "Les notifications fonctionnent sur cet appareil.",
      url: "/profil",
      tag: "chama-test",
    },
  );
  if (!results) return { ok: false, message: "Les notifications ne sont pas configurées sur le serveur." };
  if (results.length === 0) {
    return { ok: false, message: "Cet appareil n’était plus enregistré : désactive puis réactive les notifications." };
  }
  const [result] = results;
  return result.ok
    ? { ok: true, message: "Envoyée ! Elle doit apparaître dans quelques secondes." }
    : { ok: false, message: result.error ?? "Échec de l’envoi." };
}

export type AdminTestPushResult = { ok: boolean; lines: string[] };

/** Page admin Notifications : test vers tous les appareils d'un joueur. */
export async function sendTestPushToPlayer(userId: string): Promise<AdminTestPushResult> {
  const admin = await requireAdmin("players");
  if (!admin) return { ok: false, lines: ["Accès refusé."] };
  if (typeof userId !== "string" || !userId) return { ok: false, lines: ["Joueur inconnu."] };
  if (!rateLimit(`push-test-admin:${admin.id}`, 30, 10 * 60 * 1000)) {
    return { ok: false, lines: ["Trop de tests d’affilée : réessaie dans quelques minutes."] };
  }

  const results = await sendTestPush(
    { userId },
    {
      title: "CHAMA · Notification de test",
      body: `${admin.name} vérifie que tu reçois bien les notifications. Rien à faire !`,
      url: "/",
      tag: "chama-test",
    },
  );
  if (!results) return { ok: false, lines: ["Les notifications ne sont pas configurées sur le serveur."] };
  if (results.length === 0) return { ok: false, lines: ["Ce joueur n’a aucun appareil abonné."] };

  return {
    ok: results.some((r) => r.ok),
    lines: results.map(
      (r) => `${deviceLabel(r.userAgent)} : ${r.ok ? "envoyée ✅" : r.expired ? "abonnement expiré, supprimé" : r.error}`,
    ),
  };
}
