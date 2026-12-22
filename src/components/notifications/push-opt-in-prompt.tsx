"use client";

import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import {
  PUSH_NEEDS_CLICK_EVENT,
  getLocalSubscription,
  isSnoozed,
  readPushEnvironment,
  setPushPromptOpen,
  snooze,
  syncPushSubscription,
} from "@/lib/push-client";

const SNOOZE_KEY = "chama_push_prompt_dismissed";

/**
 * Bannière qui propose d'activer les notifications push sur cet appareil.
 * Un navigateur n'accepte jamais d'abonnement 100 % silencieux (il faut un
 * clic + l'autorisation du système) : le but est de maximiser ce clic.
 * - "Plus tard" la masque 7 jours (et non plus pour toujours) ;
 * - elle revient aussi quand un réabonnement automatique a besoin d'un clic
 *   (PushSync, Safari) ;
 * - iPhone hors appli écran d'accueil : c'est InstallAppPrompt qui guide.
 */
export function PushOptInPrompt({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!vapidPublicKey) return;
    let cancelled = false;

    function canPrompt() {
      try {
        return readPushEnvironment().kind === "ok" && Notification.permission !== "denied" && !isSnoozed(SNOOZE_KEY);
      } catch {
        return false;
      }
    }

    async function check() {
      if (!canPrompt()) return;
      try {
        const existing = await getLocalSubscription();
        // Permission déjà accordée : PushSync se charge de réabonner sans clic.
        if (!existing && Notification.permission === "default" && !cancelled) setVisible(true);
      } catch {
        // service worker indisponible : on ne propose rien
      }
    }

    function onNeedsClick() {
      if (canPrompt() && !cancelled) setVisible(true);
    }

    void check();
    window.addEventListener(PUSH_NEEDS_CLICK_EVENT, onNeedsClick);
    return () => {
      cancelled = true;
      window.removeEventListener(PUSH_NEEDS_CLICK_EVENT, onNeedsClick);
    };
  }, [vapidPublicKey]);

  useEffect(() => {
    if (!visible) return;
    setPushPromptOpen(true);
    return () => setPushPromptOpen(false);
  }, [visible]);

  function later() {
    snooze(SNOOZE_KEY, 7);
    setVisible(false);
  }

  async function enable() {
    if (!vapidPublicKey) return;
    setBusy(true);
    setError(null);

    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        snooze(SNOOZE_KEY, permission === "denied" ? 30 : 3);
        setVisible(false);
        return;
      }

      const result = await syncPushSubscription(vapidPublicKey, { subscribeIfMissing: true });
      if (result.status === "on") {
        snooze(SNOOZE_KEY, 30);
        setVisible(false);
      } else {
        setError("L’activation n’a pas abouti. Réessaie depuis ton profil (rubrique Notifications), qui t’explique quoi faire.");
      }
    } catch {
      setError("L’activation n’a pas abouti. Réessaie depuis ton profil (rubrique Notifications).");
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <div className="fixed inset-x-4 bottom-4 z-60 mx-auto max-w-md md:inset-x-auto md:right-6">
      <div className="neon-card neon-card-solid flex items-start gap-3 p-4 shadow-2xl">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/25 bg-cyan-400/10">
          <Bell className="h-5 w-5 text-cyan-300" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-white">Active les notifications</p>
          <p className="neon-text-muted mt-1 text-xs leading-5">
            Sois prévenu direct quand les équipes sont générées et quand un admin publie une annonce.
          </p>
          {error ? <p className="mt-1 text-xs leading-5 text-amber-300">{error}</p> : null}
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={enable} disabled={busy} className="neon-button px-3 py-1.5 text-xs disabled:opacity-50">
              {busy ? "..." : "Activer"}
            </button>
            <button
              type="button"
              onClick={later}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/60 transition hover:bg-white/[0.05]"
            >
              Plus tard
            </button>
          </div>
        </div>
        <button type="button" onClick={later} aria-label="Fermer" className="shrink-0 text-white/40 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
