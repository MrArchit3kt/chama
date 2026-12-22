export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";

/**
 * Ancienne page de connexion : le formulaire est désormais sur l'accueil.
 * Conservée en simple redirection (liens, favoris, redirect("/login") du
 * code existant), en gardant ?callbackUrl= pour revenir où on était.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const sp = (await searchParams) ?? {};
  const callbackUrl = sp.callbackUrl;
  const safe = callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//");
  redirect(safe ? `/?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/");
}
