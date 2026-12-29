export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  Award,
  BellRing,
  Bug,
  Camera,
  ChevronRight,
  Gem,
  Headphones,
  Mail,
  ScrollText,
  Shield,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { getSiteFeatures, type SiteFeatures } from "@/lib/site-features";
import { hasAdminSectionAccess, type AdminSection } from "@/lib/admin-permissions";

type AdminLink = {
  href: string;
  label: string;
  icon: LucideIcon;
  section?: AdminSection;
  superOnly?: boolean;
  enabled?: (f: SiteFeatures) => boolean;
};

// Regroupés par usage. Un lien n'apparaît que si le module est actif et
// que l'admin a accès à la section : chacun ne voit que ce qui le concerne.
const GROUPS: { title: string; links: AdminLink[] }[] = [
  {
    title: "Communauté",
    links: [
      { href: "/admin/players", label: "Joueurs", icon: Users, section: "players" },
      { href: "/admin/registrations", label: "Inscriptions", icon: UserCheck, section: "registrations" },
      { href: "/admin/reglement", label: "Règlement", icon: Shield, section: "settings" },
      { href: "/admin/contact", label: "Demandes de contact", icon: Mail, section: "contact", enabled: (f) => f.contact },
      { href: "/admin/badges", label: "Badges", icon: Award, section: "badges", enabled: (f) => f.badges },
    ],
  },
  {
    title: "Mix, matchs et tournois",
    links: [
      { href: "/admin/mix", label: "Réglages du mix (formats, générateur, historique)", icon: Shuffle, section: "mix" },
      { href: "/admin/tournois", label: "Matchs & tournois (création, équipes, résultats)", icon: Trophy, section: "competitions", enabled: (f) => f.competitions },
      { href: "/admin/points", label: "Points (ancien module)", icon: Gem, section: "points", enabled: (f) => f.points },
      { href: "/admin/tournaments", label: "Tournois (ancien module Points)", icon: Award, section: "points", enabled: (f) => f.points },
    ],
  },
  {
    title: "Site",
    links: [
      { href: "/admin/settings", label: "Réglages & modules", icon: SlidersHorizontal, section: "settings" },
      { href: "/admin/notifications", label: "Notifications push (qui les reçoit)", icon: BellRing, section: "players" },
      { href: "/admin/discord", label: "Discord", icon: Headphones, section: "discord", enabled: (f) => f.discord },
      { href: "/admin/permissions", label: "Permissions des admins", icon: ShieldCheck, superOnly: true },
      { href: "/admin/activity", label: "Journal d’activité", icon: ScrollText, superOnly: true },
      { href: "/admin/errors", label: "Erreurs serveur", icon: Bug, superOnly: true },
    ],
  },
];

function oneDayAgo() {
  return new Date(Date.now() - 24 * 60 * 60 * 1000);
}

function sevenDaysAgo() {
  return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
}

export default async function AdminHomePage() {
  const admin = await requireAdmin();

  if (!admin) {
    redirect("/");
  }

  const isSuperAdmin = admin.role === "SUPER_ADMIN";
  const can = (section?: AdminSection) => !section || hasAdminSectionAccess(admin.role, admin.adminPermissions, section);

  const [features, activePlayers, onlineNow, pendingRegistrations, openContactRequests, recentErrors, mixesThisWeek] =
    await Promise.all([
      getSiteFeatures(),
      db.user.count({ where: { status: "ACTIVE", registrationStatus: "APPROVED" } }),
      db.user.count({ where: { isOnline: true, status: "ACTIVE" } }),
      db.user.count({ where: { registrationStatus: "PENDING" } }),
      db.contactRequest.count({ where: { status: "OPEN" } }),
      db.errorLog.count({ where: { createdAt: { gte: oneDayAgo() } } }),
      db.mixSession.count({ where: { createdAt: { gte: sevenDaysAgo() } } }),
    ]);

  // "À traiter" : seulement ce qui demande une action, et ce que l'admin peut traiter.
  const todo = [
    can("registrations") && pendingRegistrations > 0
      ? { href: "/admin/registrations", label: `${pendingRegistrations} inscription${pendingRegistrations > 1 ? "s" : ""} à valider`, icon: UserCheck }
      : null,
    can("contact") && features.contact && openContactRequests > 0
      ? { href: "/admin/contact", label: `${openContactRequests} demande${openContactRequests > 1 ? "s" : ""} de contact`, icon: Mail }
      : null,
    isSuperAdmin && recentErrors > 0
      ? { href: "/admin/errors", label: `${recentErrors} erreur${recentErrors > 1 ? "s" : ""} serveur (24 h)`, icon: Bug }
      : null,
  ].filter((t): t is { href: string; label: string; icon: LucideIcon } => t !== null);

  const groups = GROUPS.map((g) => ({
    ...g,
    links: g.links.filter((l) => (l.superOnly ? isSuperAdmin : can(l.section)) && (!l.enabled || l.enabled(features))),
  })).filter((g) => g.links.length > 0);

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4">
        <PageHeader eyebrow="Admin" title="Centre de contrôle">
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="neon-badge">{activePlayers} joueurs</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {onlineNow} en ligne
            </span>
            <span className="neon-badge">{mixesThisWeek} mix cette semaine</span>
          </div>
        </PageHeader>

        {can("mix") ? (
          <Link href="/equipes#photo" className="neon-card flex items-center gap-4 p-4 hover:bg-white/[0.03]">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)] text-black">
              <Camera className="h-6 w-6" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold text-white">Lancer un mix</span>
              <span className="block text-sm text-white/55">Photo du groupe → vérifier la file → Générer</span>
            </span>
            <ChevronRight className="h-5 w-5 text-white/40" />
          </Link>
        ) : null}

        <section className="neon-card overflow-hidden p-0">
          <h2 className="px-4 pb-2 pt-4 text-base font-extrabold text-white">À traiter</h2>
          {todo.length === 0 ? (
            <p className="neon-text-muted px-4 pb-4 text-sm">Rien en attente ✨</p>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {todo.map((t) => (
                <li key={t.href}>
                  <Link href={t.href} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04]">
                    <t.icon className="accent-text h-5 w-5" />
                    <span className="flex-1 text-sm font-semibold text-white">{t.label}</span>
                    <ChevronRight className="h-4 w-4 text-white/35" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {groups.map((group) => (
          <section key={group.title} className="neon-card overflow-hidden p-0">
            <h2 className="px-4 pb-2 pt-4 text-xs font-bold uppercase tracking-wider text-white/45">{group.title}</h2>
            <ul className="divide-y divide-white/[0.06]">
              {group.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04]">
                    <l.icon className="h-5 w-5 text-white/60" />
                    <span className="flex-1 text-sm font-semibold text-white">{l.label}</span>
                    <ChevronRight className="h-4 w-4 text-white/35" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </SiteShell>
  );
}
