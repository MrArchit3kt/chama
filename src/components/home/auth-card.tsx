"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { LoginForm, getLoginErrorMessage } from "@/components/forms/login-form";
import { registerUser, type RegisterState } from "@/server/auth/register";

type AuthCardProps = {
  initialTab: "login" | "register";
  registrationsOpen: boolean;
  callbackUrl?: string;
};

/**
 * Connexion et inscription, directement sur l'accueil (plus de pages
 * séparées). Après une inscription, le joueur est connecté tout de suite
 * puis envoyé sur /bienvenue pour accepter le règlement.
 */
export function AuthCard({ initialTab, registrationsOpen, callbackUrl }: AuthCardProps) {
  const [tab, setTab] = useState<"login" | "register">(registrationsOpen ? initialTab : "login");

  return (
    <section className="neon-card p-6 md:p-8" id="connexion" aria-label="Connexion ou inscription">
      <div className="flex flex-wrap gap-2">
        <span className="neon-badge">{tab === "login" ? "Connexion" : "Inscription"}</span>
        <span className="neon-badge">CHAMA</span>
      </div>
      <h2 className="neon-title neon-gradient-text mt-4 text-3xl font-black">
        {tab === "login" ? "Se connecter" : "Créer un compte"}
      </h2>
      <p className="neon-text-muted mt-2 text-sm">
        {tab === "login" ? "Accède à ton espace joueur." : "Rejoins la communauté en 30 secondes."}
      </p>

      <div className="mt-5 grid grid-cols-2 gap-1 rounded-2xl border border-white/5 bg-black/20 p-1" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "login"}
          onClick={() => setTab("login")}
          className={`rounded-xl px-3 py-2.5 text-sm font-bold transition ${
            tab === "login" ? "bg-amber-400/10 text-white shadow-[inset_0_0_0_1px_rgba(251,191,36,0.25)]" : "text-white/55 hover:text-white"
          }`}
        >
          Connexion
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "register"}
          disabled={!registrationsOpen}
          onClick={() => setTab("register")}
          className={`rounded-xl px-3 py-2.5 text-sm font-bold transition disabled:opacity-40 ${
            tab === "register" ? "bg-amber-400/10 text-white shadow-[inset_0_0_0_1px_rgba(251,191,36,0.25)]" : "text-white/55 hover:text-white"
          }`}
        >
          Créer un compte
        </button>
      </div>

      <div className="mt-5">
        {tab === "login" ? (
          <>
            <LoginForm callbackUrl={callbackUrl} />
            {registrationsOpen ? (
              <p className="neon-text-muted mt-4 text-center text-sm">
                Nouveau ?{" "}
                <button type="button" onClick={() => setTab("register")} className="accent-text font-semibold">
                  Crée ton compte en 30 secondes
                </button>
              </p>
            ) : (
              <p className="neon-text-muted mt-4 text-center text-sm">Les inscriptions sont fermées pour le moment.</p>
            )}
          </>
        ) : (
          <RegisterForm onSwitchToLogin={() => setTab("login")} />
        )}
      </div>
    </section>
  );
}

const INITIAL_REGISTER_STATE: RegisterState = { status: "idle" };

function RegisterForm({ onSwitchToLogin }: { onSwitchToLogin: () => void }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(registerUser, INITIAL_REGISTER_STATE);
  const [signInError, setSignInError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const credentialsRef = useRef<{ email: string; password: string } | null>(null);

  // Compte créé : connexion automatique puis règlement à accepter.
  useEffect(() => {
    if (state.status !== "created") return;

    if (state.needsApproval) {
      router.push("/approval-pending");
      return;
    }

    const credentials = credentialsRef.current;
    if (!credentials) return;

    let cancelled = false;
    setSigningIn(true);
    void signIn("credentials", { ...credentials, redirect: false }).then((result) => {
      if (cancelled) return;
      setSigningIn(false);
      if (!result || result.error) {
        setSignInError(getLoginErrorMessage(result?.error));
        return;
      }
      router.push("/bienvenue");
      router.refresh();
    });

    return () => {
      cancelled = true;
    };
  }, [state, router]);

  // Envoi manuel (et non <form action>) : en cas d'erreur, React ne vide
  // pas les champs, le joueur corrige sans tout retaper.
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    credentialsRef.current = {
      email: String(data.get("email") ?? "").trim().toLowerCase(),
      password: String(data.get("password") ?? ""),
    };
    setSignInError("");
    startTransition(() => formAction(data));
  };

  const busy = pending || signingIn || state.status === "created";

  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <label className="grid gap-1.5">
        <span className="text-sm font-semibold text-white">Pseudo</span>
        <input
          name="displayName"
          type="text"
          required
          minLength={2}
          maxLength={40}
          autoComplete="nickname"
          placeholder="Ton pseudo dans la communauté"
          className="w-full px-4 py-3"
        />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold text-white">Email</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          placeholder="ton@email.com"
          className="w-full px-4 py-3"
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-white">Mot de passe</span>
          <input
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="8 caractères min."
            className="w-full px-4 py-3"
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-white">Confirmation</span>
          <input
            name="confirmPassword"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="Le même"
            className="w-full px-4 py-3"
          />
        </label>
      </div>

      <details className="group rounded-2xl border border-white/[0.08] px-4 py-3">
        <summary className="cursor-pointer list-none text-sm font-semibold text-white/70 group-open:text-white">
          + Infos facultatives (Activision ID, parrain)
        </summary>
        <div className="mt-3 grid gap-3">
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-white">Activision ID</span>
            <input
              name="activisionId"
              type="text"
              maxLength={64}
              placeholder="Pseudo#1234567"
              className="w-full px-4 py-3"
            />
            <span className="neon-text-muted text-xs">
              Sert à te reconnaître sur la photo du groupe. Modifiable plus tard dans ton profil.
            </span>
          </label>
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-white">Invité par</span>
            <input
              name="invitedByName"
              type="text"
              maxLength={60}
              placeholder="Le membre qui t’a fait venir"
              className="w-full px-4 py-3"
            />
          </label>
        </div>
      </details>

      {state.status === "error" ? (
        <p className="text-sm font-medium text-rose-400" role="alert">
          {state.message}
        </p>
      ) : null}
      {signInError ? (
        <p className="text-sm font-medium text-rose-400" role="alert">
          Compte créé, mais la connexion automatique a échoué : {signInError}{" "}
          <button type="button" onClick={onSwitchToLogin} className="underline">
            Se connecter
          </button>
        </p>
      ) : null}

      <button type="submit" disabled={busy} className="neon-button mt-1 w-full px-4 py-3.5">
        {busy ? "Création du compte…" : "Créer mon compte"}
      </button>
      <p className="neon-text-muted text-center text-xs">
        Étape suivante : lire et accepter le règlement de la communauté.
      </p>
    </form>
  );
}
