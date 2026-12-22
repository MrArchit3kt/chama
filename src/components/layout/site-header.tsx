import Link from "next/link";
import { Bell, Share2, UserCircle2, HelpCircle, Users, Shield, Mail, Trophy } from "lucide-react";
import { getSessionUser } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { getSiteFeatures } from "@/lib/site-features";
import { LogoutButton } from "@/components/layout/logout-button";
import { HeaderActionsCarousel } from "@/components/layout/header-actions-carousel";
import { ChristmasGarland } from "@/components/theme/christmas-garland";
import { AppBadgeSync } from "@/components/notifications/app-badge-sync";

// ✅ Largeur fixe : tous les boutons ont exactement la même taille dans le
// carrousel, quelle que soit la longueur du texte (qui tronque avec
// "truncate" plutôt que de casser la mise en page).
const ACTION_CLASS =
  "relative flex h-11 w-[130px] shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] px-2 text-xs font-medium text-white transition hover:border-cyan-400/20 hover:bg-white/[0.05] md:h-12 md:w-[150px] md:px-3 md:text-sm";

export async function SiteHeader() {
  const [user, config, features] = await Promise.all([
    getSessionUser(),
    db.siteConfig.findUnique({
      where: { id: "main" },
      select: { theme: true },
    }),
    getSiteFeatures(),
  ]);

  const socialsEnabled = features.socials;
  const contactEnabled = features.contact;
  const showChristmasGarland = config?.theme === "CHRISTMAS";

  let unreadNotificationsCount = 0;
  if (user?.id) {
    unreadNotificationsCount = await db.notification.count({
      where: { userId: user.id, readAt: null },
    });
  }

  return (
    <header className="relative mb-6">
      {user ? <AppBadgeSync count={unreadNotificationsCount} /> : null}
      {showChristmasGarland ? <ChristmasGarland /> : null}
      <nav className="neon-card p-3 md:p-3.5">
        <HeaderActionsCarousel>
          <Link href="/tuto" className={ACTION_CLASS}>
            <HelpCircle className="h-4 w-4 shrink-0 text-cyan-300" />
            <span className="truncate">Comment ça marche ?</span>
          </Link>

          <Link href="/membres" className={ACTION_CLASS}>
            <Users className="h-4 w-4 shrink-0 text-cyan-300" />
            <span className="truncate">Membres</span>
          </Link>

          <Link href="/reglement" className={ACTION_CLASS}>
            <Shield className="h-4 w-4 shrink-0 text-cyan-300" />
            <span className="truncate">Règlement</span>
          </Link>

          {features.ranking ? (
            <Link href="/classement" className={ACTION_CLASS}>
              <Trophy className="h-4 w-4 shrink-0 text-amber-300" />
              <span className="truncate">Classement</span>
            </Link>
          ) : null}

          {socialsEnabled ? (
            <Link href="/socials" className={ACTION_CLASS}>
              <Share2 className="h-4 w-4 shrink-0 text-cyan-300" />
              <span className="truncate">Réseaux</span>
            </Link>
          ) : null}

          {contactEnabled ? (
            <Link href="/contact" className={ACTION_CLASS}>
              <Mail className="h-4 w-4 shrink-0 text-cyan-300" />
              <span className="truncate">Contact</span>
            </Link>
          ) : null}

          <Link href="/notifications" className={ACTION_CLASS}>
            <Bell className="h-4 w-4 shrink-0 text-pink-300" />
            <span className="truncate">Alertes</span>

            {unreadNotificationsCount > 0 ? (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-pink-400/20 bg-pink-400/90 px-1 text-[10px] font-bold text-white shadow-[0_0_12px_rgba(236,72,153,0.55)]">
                {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
              </span>
            ) : null}
          </Link>

          {user ? (
            <>
              <Link href="/profil" className={ACTION_CLASS}>
                <UserCircle2 className="h-4 w-4 shrink-0 text-cyan-300" />
                <span className="truncate">{user.name}</span>
              </Link>

              <LogoutButton className={ACTION_CLASS} />
            </>
          ) : (
            <Link href="/" className={ACTION_CLASS}>
              <UserCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate">Connexion</span>
            </Link>
          )}
        </HeaderActionsCarousel>
      </nav>
    </header>
  );
}
