export const dynamic = "force-dynamic";

import Image from "next/image";
import { redirect } from "next/navigation";
import { ScrollText } from "lucide-react";
import { db } from "@/lib/prisma";
import { getSessionUser } from "@/server/auth/session";
import { acceptRules } from "@/server/rules/accept-rules";
import { LogoutButton } from "@/components/layout/logout-button";

/**
 * Étape obligatoire juste après l'inscription : lire et accepter le
 * règlement. Tant que ce n'est pas fait, requireAuth() renvoie ici depuis
 * n'importe quelle page du site.
 */
export default async function WelcomeRulesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/");
  if (user.registrationStatus === "PENDING") redirect("/approval-pending");
  if (user.registrationStatus === "REJECTED") redirect("/approval-rejected");
  if (user.status === "BANNED") redirect("/banni");
  if (user.hasAcceptedRules) redirect("/");

  const sp = (await searchParams) ?? {};

  const rules = await db.rulesVersion.findFirst({
    where: { isActive: true, isPublished: true },
    orderBy: { versionNumber: "desc" },
    select: { title: true, content: true, versionNumber: true },
  });

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))]">
      <div className="flex items-center gap-3">
        <span className="relative h-11 w-11 overflow-hidden rounded-xl border border-white/10 bg-black/40">
          <Image src="/images/CHAMA-logo.jpg" alt="" fill sizes="44px" className="object-contain" priority />
        </span>
        <div>
          <p className="eyebrow">Dernière étape</p>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Bienvenue {user.name} !</h1>
        </div>
      </div>

      <p className="neon-text-muted mt-4 text-[15px] leading-6">
        Avant d’entrer, prends deux minutes pour lire le règlement de la communauté. En l’acceptant,
        tu t’engages à le respecter sur le site, en jeu et sur Discord.
      </p>

      <section className="neon-card mt-5 flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center gap-2 border-b border-white/[0.08] px-5 py-3.5">
          <ScrollText className="accent-text h-4 w-4" />
          <h2 className="font-bold text-white">{rules?.title ?? "Règlement"}</h2>
          {rules ? <span className="neon-badge ml-auto">v{rules.versionNumber}</span> : null}
        </div>
        <div className="thin-scrollbar max-h-[52dvh] overflow-y-auto whitespace-pre-wrap px-5 py-4 text-[15px] leading-7 text-white/85">
          {rules?.content ??
            "Respect, fair-play et bonne humeur : pas d’insultes, pas de triche, pas de spam. Les admins peuvent avertir, exclure ou bannir en cas d’abus."}
        </div>
      </section>

      {sp.error === "server" ? (
        <p className="mt-3 text-sm font-medium text-rose-400">Erreur serveur, réessaie.</p>
      ) : null}

      <form action={acceptRules} className="mt-5">
        <button type="submit" className="neon-button w-full px-5 py-4 text-base">
          J’accepte le règlement et j’entre sur le site
        </button>
      </form>
      <div className="mt-2">
        <LogoutButton className="btn-ghost w-full px-5 py-3 text-sm" />
      </div>
    </main>
  );
}
