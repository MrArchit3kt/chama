"use client";

import { useEffect, useState } from "react";
import { unsubscribeFromPush } from "@/server/notifications/unsubscribe-push";
import { sendTestPushToMyDevice } from "@/server/notifications/test-push";
import {
  getLocalSubscription,
  isBrave,
  readPushEnvironment,
  reenableInstructions,
  syncPushSubscription,
} from "@/lib/push-client";
import type { PushEnvironment } from "@/lib/push-shared";

type View =
  | { kind: "checking" }
  | { kind: "not-configured" }
  | { kind: "env"; env: Exclude<PushEnvironment, { kind: "ok" }> }
  | { kind: "denied" }
  | { kind: "off"; hint?: string }
  | { kind: "on"; endpoint: string };

const WHAT_YOU_GET = "équipes générées, annonces des admins et tournois";

const SMALL_BUTTON =
  "rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/70 transition hover:border-white/20 hover:bg-white/[0.05] disabled:opacity-50";

function subscribeFailureHint(): string {
  if (isBrave()) {
    return "Brave bloque les notifications par défaut : Réglages → Confidentialité et sécurité → active « Utiliser les services Google pour les notifications push », redémarre Brave puis réessaie.";
  }
  return "Le service de notifications du navigateur a refusé l’inscription. Réessaie dans un moment, ou utilise Chrome, Firefox, Edge ou Safari à jour.";
}

function EnvironmentHelp({ env }: { env: Exclude<PushEnvironment, { kind: "ok" }> }) {
  if (env.kind === "ios-needs-install") {
    return (
      <div className="grid gap-2 text-xs leading-5 text-white/75">
        <p className="font-semibold text-amber-300">
          Sur iPhone, les notifications ne marchent que depuis l’appli CHAMA installée sur l’écran d’accueil :
        </p>
        <ol className="grid list-decimal gap-1 pl-5">
          <li>Appuie sur Partager (le carré avec la flèche) en bas de Safari, ou sur ⋯ puis Partager dans Chrome.</li>
          <li>Choisis « Sur l’écran d’accueil », puis « Ajouter ».</li>
          <li>Ouvre CHAMA depuis la nouvelle icône, reviens ici et active les notifications.</li>
        </ol>
      </div>
    );
  }
  if (env.kind === "ios-too-old") {
    return (
      <p className="text-xs leading-5 text-amber-300">
        Ton iPhone est en iOS {env.version} : les notifications demandent iOS 16.4 ou plus récent (Réglages → Général →
        Mise à jour logicielle).
      </p>
    );
  }
  if (env.kind === "in-app") {
    return (
      <p className="text-xs leading-5 text-amber-300">
        Tu es dans le navigateur intégré de {env.app}, qui ne gère pas les notifications. Ouvre chama-gaming.site dans
        Safari ou Chrome (menu ⋯ → « Ouvrir dans le navigateur »).
      </p>
    );
  }
  return (
    <p className="neon-text-muted text-xs leading-5">
      Ce navigateur ne gère pas les notifications. Utilise Chrome, Firefox, Edge ou Safari à jour.
    </p>
  );
}

/**
 * Bloc "Notifications push" du profil : état sur CET appareil, activation,
 * aide adaptée à l'appareil (iPhone, navigateur intégré, Brave...), et
 * bouton de test pour vérifier que les notifications arrivent vraiment.
 */
export function PushOptIn({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null);

  /** État des notifications sur CET appareil (et confirmation au serveur). */
  async function computeView(): Promise<View> {
    if (!vapidPublicKey) return { kind: "not-configured" };
    const env = readPushEnvironment();
    if (env.kind !== "ok") return { kind: "env", env };
    if (Notification.permission === "denied") return { kind: "denied" };
    try {
      const local = await getLocalSubscription();
      if (!local) return { kind: "off" };
      // Confirme au serveur (il a pu le perdre) et répare une clé périmée.
      const result = await syncPushSubscription(vapidPublicKey, { subscribeIfMissing: true });
      return result.status === "on" ? { kind: "on", endpoint: result.endpoint } : { kind: "off" };
    } catch {
      return { kind: "off" };
    }
  }

  useEffect(() => {
    let cancelled = false;
    void computeView().then((next) => {
      if (!cancelled) setView(next);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleEnable() {
    if (!vapidPublicKey) return;
    setBusy(true);
    setTestMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission === "denied") return setView({ kind: "denied" });
      if (permission !== "granted") {
        return setView({
          kind: "off",
          hint: "La demande a été fermée ou bloquée par le navigateur. Réessaie ; si rien ne s’affiche, clique sur l’icône de cloche ou le cadenas à gauche de l’adresse → Notifications → Autoriser.",
        });
      }
      const result = await syncPushSubscription(vapidPublicKey, { subscribeIfMissing: true });
      if (result.status === "on") setView({ kind: "on", endpoint: result.endpoint });
      else if (result.status === "error" && result.reason === "subscribe-failed") setView({ kind: "off", hint: subscribeFailureHint() });
      else setView({ kind: "off", hint: "Activation impossible pour le moment, réessaie dans un instant." });
    } catch {
      setView({ kind: "off", hint: subscribeFailureHint() });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    setBusy(true);
    setTestMessage(null);
    try {
      const subscription = await getLocalSubscription();
      if (subscription) {
        await unsubscribeFromPush(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setView({ kind: "off" });
    } catch {
      // on reste sur l'état courant
    } finally {
      setBusy(false);
    }
  }

  async function handleTest() {
    if (view.kind !== "on") return;
    setBusy(true);
    setTestMessage(null);
    try {
      const result = await sendTestPushToMyDevice(view.endpoint);
      setTestMessage({ ok: result.ok, text: result.message });
    } catch {
      setTestMessage({ ok: false, text: "Le test n’a pas pu partir, réessaie." });
    } finally {
      setBusy(false);
    }
  }

  async function handleRecheck() {
    setBusy(true);
    setView(await computeView());
    setBusy(false);
  }

  if (view.kind === "checking") return null;

  if (view.kind === "not-configured") {
    return <p className="neon-text-muted text-xs leading-5">Les notifications ne sont pas encore configurées sur le site.</p>;
  }

  if (view.kind === "env") return <EnvironmentHelp env={view.env} />;

  if (view.kind === "denied") {
    return (
      <div className="grid gap-2">
        <p className="neon-text-muted text-xs leading-5">
          Notifications bloquées sur cet appareil. Un site ne peut plus redemander tout seul : il faut les réautoriser à la
          main.
        </p>
        <p className="neon-text-muted rounded-xl border border-white/8 bg-white/2 px-3 py-2 text-xs leading-5">
          {reenableInstructions()}
        </p>
        <div>
          <button type="button" onClick={handleRecheck} disabled={busy} className={SMALL_BUTTON}>
            {busy ? "..." : "J’ai autorisé, vérifier à nouveau"}
          </button>
        </div>
      </div>
    );
  }

  if (view.kind === "off") {
    return (
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <p className="neon-text-muted flex-1 text-xs leading-5">
            Pas activées sur cet appareil. Active-les pour être prévenu : {WHAT_YOU_GET}.
          </p>
          <button type="button" onClick={handleEnable} disabled={busy} className="neon-button px-4 py-2 text-xs disabled:opacity-50">
            {busy ? "..." : "Activer les notifications"}
          </button>
        </div>
        {view.hint ? <p className="text-xs leading-5 text-amber-300">{view.hint}</p> : null}
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <p className="text-xs leading-5 text-emerald-300">
        ✅ Activées sur cet appareil : {WHAT_YOU_GET}. Active-les aussi sur tes autres appareils (téléphone, PC).
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={handleTest} disabled={busy} className="neon-button px-4 py-2 text-xs disabled:opacity-50">
          {busy ? "..." : "Envoyer une notification de test"}
        </button>
        <button type="button" onClick={handleDisable} disabled={busy} className={SMALL_BUTTON}>
          Désactiver
        </button>
      </div>
      {testMessage ? (
        <div className="grid gap-1">
          <p className={`text-xs leading-5 ${testMessage.ok ? "text-emerald-300" : "text-rose-300"}`}>{testMessage.text}</p>
          {testMessage.ok ? (
            <p className="neon-text-muted text-xs leading-5">
              Rien reçu au bout d’une minute ? Vérifie dans les réglages du téléphone que les notifications du navigateur
              (ou de l’appli CHAMA) sont autorisées, et que le mode Ne pas déranger / Concentration est coupé.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
