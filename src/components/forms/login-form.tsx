"use client";

import { useState, useTransition } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

// ⚠️ Defense-in-depth : NextAuth valide déjà les callbackUrl côté serveur
// (redirect callback par défaut, restreint au même domaine), mais on
// s'assure aussi côté client que ce n'est jamais utilisé pour rediriger
// vers un autre site — un chemin commençant par "//" est en fait une URL
// absolue (protocole implicite) que le navigateur suit comme externe.
export function isSafeCallbackPath(value: string | null | undefined): value is string {
  return Boolean(value) && value!.startsWith("/") && !value!.startsWith("//");
}

/**
 * result.url (renvoyé par signIn({ redirect: false })) est une URL absolue
 * construite par le redirect callback de NextAuth (déjà restreinte au même
 * domaine par défaut). On revérifie ici que l'origine correspond bien à la
 * page courante avant de l'utiliser, et on retombe sur "/" sinon.
 */
function resolveSafeDestination(url: string | null | undefined): string {
  if (!url) return "/";

  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.origin === window.location.origin
      ? `${parsed.pathname}${parsed.search}${parsed.hash}`
      : "/";
  } catch {
    return "/";
  }
}

export function getLoginErrorMessage(error?: string | null) {
  switch (error) {
    case "ACCOUNT_PENDING_APPROVAL":
      return "Ton compte est en attente de validation par un admin.";
    case "ACCOUNT_REJECTED":
      return "Ton inscription a été refusée. Contacte un admin si besoin.";
    case "ACCOUNT_BANNED":
      return "Ton compte est banni et ne peut pas se connecter.";
    case "ACCOUNT_LOCKED":
      return "Trop de tentatives échouées. Réessaie dans 15 minutes.";
    case "RATE_LIMITED":
      return "Trop de tentatives de connexion depuis ta connexion. Réessaie dans quelques minutes.";
    case "CredentialsSignin":
      return "Email ou mot de passe incorrect.";
    default:
      return "Email ou mot de passe incorrect.";
  }
}

export function LoginForm({ callbackUrl }: { callbackUrl?: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const destination = isSafeCallbackPath(callbackUrl) ? callbackUrl : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");

    startTransition(async () => {
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
        callbackUrl: destination,
      });

      if (!result) {
        setErrorMessage("Erreur de connexion. Réessaie.");
        return;
      }

      if (result.error) {
        setErrorMessage(getLoginErrorMessage(result.error));
        return;
      }

      router.push(resolveSafeDestination(result.url));
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <label className="grid gap-1.5">
        <span className="text-sm font-semibold text-white">Email</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="ton@email.com"
          className="w-full px-4 py-3"
        />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold text-white">Mot de passe</span>
        <input
          name="password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Ton mot de passe"
          className="w-full px-4 py-3"
        />
      </label>

      {errorMessage ? (
        <p className="text-sm font-medium text-rose-400" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <button type="submit" disabled={isPending} className="neon-button mt-1 w-full px-4 py-3.5">
        {isPending ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
