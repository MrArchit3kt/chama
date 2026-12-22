import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { SiteSidebar } from "@/components/layout/site-sidebar";
import { SiteHeader } from "@/components/layout/site-header";
import { PresenceHeartbeat } from "@/components/layout/presence-heartbeat";
import { PushSync } from "@/components/notifications/push-sync";
import { getVapidPublicKey } from "@/lib/push";
import { MobileNav } from "@/components/layout/mobile-nav";
import { AutoRefresh } from "@/components/layout/auto-refresh";
import { ScrollRestoration } from "@/components/layout/scroll-restoration";
import { ChamaWelcomePopup } from "@/components/layout/chama-welcome-popup";
import { ApprovalWelcomePopup } from "@/components/layout/approval-welcome-popup";
import { PushOptInPrompt } from "@/components/notifications/push-opt-in-prompt";
import { InstallAppPrompt } from "@/components/pwa/install-app-prompt";
import { SiteThemeOverlay } from "@/components/theme/site-theme-overlay";
import { getSessionUser, getChamaWelcomeState, getApprovalWelcomeState } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { getSiteFeatures } from "@/lib/site-features";

type SiteShellProps = {
  children: ReactNode;
  /** "narrow" : colonne centrée plus étroite (fil d'actualité, fiches). */
  width?: "narrow" | "default";
};

export async function SiteShell({ children, width = "default" }: SiteShellProps) {
  const [user, showApprovalWelcome, showChamaWelcome, config, features] = await Promise.all([
    getSessionUser(),
    getApprovalWelcomeState(),
    getChamaWelcomeState(),
    db.siteConfig.findUnique({
      where: { id: "main" },
      select: { theme: true, discordInviteUrl: true },
    }),
    getSiteFeatures(),
  ]);
  const canSeeAdmin =
    user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const vapidPublicKey = getVapidPublicKey();
  const content = width === "narrow" ? <div className="mx-auto max-w-3xl">{children}</div> : children;

  return (
    <div className="min-h-screen px-4 py-6 md:px-6">
      {/* Présence "en ligne" : seulement pour un joueur connecté (un visiteur
          sur l'accueil enverrait des pings refusés en 401). */}
      {user ? <PresenceHeartbeat /> : null}
      <AutoRefresh intervalMs={8000} />
      <ScrollRestoration />
      <SiteThemeOverlay theme={config?.theme ?? "DEFAULT"} />
      {/* Une seule pop-up de célébration à la fois : priorité à celle de
          validation de compte si les deux sont vraies (cas rare). */}
      {showApprovalWelcome ? (
        <ApprovalWelcomePopup discordInviteUrl={config?.discordInviteUrl} />
      ) : showChamaWelcome ? (
        <ChamaWelcomePopup />
      ) : null}

      {user ? <InstallAppPrompt /> : null}
      {user ? <PushOptInPrompt vapidPublicKey={vapidPublicKey} /> : null}
      {user ? <PushSync userId={user.id} vapidPublicKey={vapidPublicKey} /> : null}

      <div className="mx-auto max-w-7xl">
        {user ? (
          <>
            <MobileNav canSeeAdmin={canSeeAdmin} isSuperAdmin={isSuperAdmin} features={features} />

            <div className="flex gap-6">
              <SiteSidebar />

              <div className="min-w-0 flex-1">
                <SiteHeader />
                {content}
              </div>
            </div>
          </>
        ) : (
          // Visiteur : pas de menu (tout demande un compte), juste le logo.
          <>
            <Link href="/" className="mb-6 flex items-center gap-3" title="Accueil">
              <div className="logo-static">
                <div className="relative h-12 w-12 overflow-hidden rounded-2xl border border-amber-400/25 bg-black/30">
                  <Image src="/images/CHAMA-logo.jpg" alt="Logo CHAMA" fill sizes="48px" className="object-contain" priority />
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300/80">CHAMA</p>
                <p className="neon-title neon-gradient-text text-lg font-black">CHAMA Manager</p>
              </div>
            </Link>
            {content}
          </>
        )}
      </div>
    </div>
  );
}
