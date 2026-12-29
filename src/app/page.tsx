export const dynamic = "force-dynamic";

import Image from "next/image";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Bell, Camera, Car, ChevronRight, Gem, Radio, Settings, Shield, Trophy, UserCircle2, Users, UsersRound } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { requireAuth } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { db } from "@/lib/prisma";
import { getMixOverview, type MixOverview } from "@/server/mix/mix-overview";
import { getFeedPage } from "@/server/feed/queries";
import { getNextCompetition } from "@/server/competitions/queries";
import { getMixFlash } from "@/lib/mix-messages";
import { isSafeCallbackPath } from "@/components/forms/login-form";
import { Flash } from "@/components/ui/flash";
import { AuthCard } from "@/components/home/auth-card";
import { GameTabs } from "@/components/mix/game-tabs";
import { TeamsGrid } from "@/components/mix/teams-grid";
import { QueuePanel } from "@/components/mix/mix-panels";
import { Composer } from "@/components/feed/composer";
import { FeedList } from "@/components/feed/feed-list";

type HomeSearchParams = {
  jeu?: string;
  session?: string;
  error?: string;
  wait?: string;
  success?: string;
  queue?: string;
  onglet?: string;
  callbackUrl?: string;
  bienvenue?: string;
};

/**
 * Accueil.
 * - Visiteur : présentation, connexion / inscription, équipes du jour.
 * - Membre : mix du jour, cartes pour aller vite là où on veut, puis le fil
 *   d'actualité de la communauté.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<HomeSearchParams> }) {
  const sp = (await searchParams) ?? {};
  const [user, features, config] = await Promise.all([
    requireAuth(),
    getSiteFeatures(),
    db.siteConfig
      .findUnique({ where: { id: "main" }, select: { homeHeadline: true, homeDescription: true, homeHeroImageUrl: true } })
      .catch(() => null),
  ]);

  const headline = config?.homeHeadline?.trim() || "CHAMA";
  const description = config?.homeDescription?.trim() || "Communauté gaming";
  const heroImageUrl = config?.homeHeroImageUrl?.trim() || "/images/CHAMA-hero.jpg";

  if (!user) {
    const overview = await getMixOverview({ viewer: null, gameSlug: sp.jeu, sessionId: sp.session });
    const callbackUrl = sp.callbackUrl && isSafeCallbackPath(sp.callbackUrl) ? sp.callbackUrl : undefined;

    return (
      <SiteShell>
        <div className="grid gap-4 md:gap-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start">
          <div className="grid gap-4 md:gap-6">
            <Hero image={heroImageUrl} headline={headline} description={description} />
            <div className="lg:hidden">
              <AuthCard
                initialTab={sp.onglet === "inscription" ? "register" : "login"}
                registrationsOpen={features.registrations}
                callbackUrl={callbackUrl}
              />
            </div>
            <PublicTeams overview={overview} />
          </div>
          <div className="hidden lg:sticky lg:top-6 lg:block">
            <AuthCard
              initialTab={sp.onglet === "inscription" ? "register" : "login"}
              registrationsOpen={features.registrations}
              callbackUrl={callbackUrl}
            />
          </div>
        </div>
      </SiteShell>
    );
  }

  const viewer = { id: user.id, role: user.role, adminPermissions: user.adminPermissions };
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const [overview, feed, unread, nextCompetition] = await Promise.all([
    getMixOverview({ viewer, gameSlug: sp.jeu, sessionId: sp.session }),
    features.feed ? getFeedPage({ id: user.id, role: user.role }) : Promise.resolve(null),
    db.notification.count({ where: { userId: user.id, readAt: null } }),
    features.competitions ? getNextCompetition() : Promise.resolve(null),
  ]);
  const flash = getMixFlash(sp);

  const myTeam = overview.teams.find((t) => t.isMine);
  const cards: NavCard[] = [
    {
      href: overview.game ? `/equipes?jeu=${overview.game.slug}` : "/equipes",
      title: "Équipes du jour",
      text: myTeam ? `Tu es dans ${myTeam.name}` : overview.session ? "Les équipes sont prêtes" : "File d’attente et équipes",
      icon: UsersRound,
      tone: "amber",
    },
    ...(features.competitions
      ? [{ href: "/tournois", title: "Tournois", text: nextCompetition ? `Prochain : ${nextCompetition.name}` : "Matchs et tournois", icon: Trophy, tone: "amber" as const }]
      : []),
    { href: "/membres", title: "Membres", text: features.ratings ? "Fiches et avis des joueurs" : "Toute la communauté", icon: Users, tone: "cyan" },
    {
      href: "/notifications",
      title: "Alertes",
      text: unread > 0 ? `${unread} nouvelle${unread > 1 ? "s" : ""}` : "Rien de nouveau",
      icon: Bell,
      tone: "pink",
      badge: unread,
    },
    { href: "/profil", title: "Mon profil", text: "Pseudos, notifications", icon: UserCircle2, tone: "cyan" },
    // Pages sorties du menu : accessibles d'ici, seulement si le module est actif.
    ...(features.points ? [{ href: "/points", title: "Points", text: "Classements et tournois", icon: Gem, tone: "emerald" as const }] : []),
    ...(features.lives ? [{ href: "/lives", title: "Lives", text: "Les streams de la commu", icon: Radio, tone: "pink" as const }] : []),
    ...(features.gta6 ? [{ href: "/gta6", title: "GTA 6", text: "Infos et préparation", icon: Car, tone: "amber" as const }] : []),
    ...(features.ranking ? [{ href: "/classement", title: "Classement", text: "Le top des joueurs", icon: Trophy, tone: "cyan" as const }] : []),
    { href: "/reglement", title: "Règlement", text: "Les règles de la commu", icon: Shield, tone: "emerald" },
    ...(isAdmin ? [{ href: "/admin", title: "Admin", text: "Gestion du site", icon: Settings, tone: "pink" as const }] : []),
  ];

  return (
    <SiteShell>
      <div className="grid gap-4 md:gap-6">
        {sp.bienvenue === "1" ? (
          <Flash tone="success" text={`Bienvenue dans la commu, ${user.name} ! Indique-toi prêt pour le prochain mix ci-dessous.`} />
        ) : null}
        {flash ? <Flash tone={flash.tone} text={flash.text} /> : null}

        <Hero image={heroImageUrl} headline={headline} description={description} compact />

        <div className="grid gap-4 md:gap-6 xl:grid-cols-2 xl:items-start">
          <MixTodayCard overview={overview} />

          <section aria-label="Accès rapides" className="grid grid-cols-2 gap-3 md:gap-4">
            {cards.map((card) => (
              <NavCardLink key={card.href} card={card} />
            ))}
          </section>
        </div>

        {feed ? (
          <section className="grid gap-4" aria-label="Fil d’actualité">
            <div className="neon-card p-5 md:p-6">
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-pink-300/75">Fil d’actualité</p>
              <h2 className="neon-title neon-gradient-text mt-2 text-2xl font-black md:text-3xl">Quoi de neuf dans la commu ?</h2>
              <p className="neon-text-muted mt-2 text-sm">Photos, clips et messages des joueurs. Like, commente, partage.</p>
            </div>
            <div className="mx-auto grid w-full max-w-3xl gap-4">
              <Composer userName={user.name} isAdmin={isAdmin} />
              <FeedList initialPosts={feed.posts} initialHasMore={feed.hasMore} />
            </div>
          </section>
        ) : null}
      </div>
    </SiteShell>
  );
}

function Hero({ image, headline, description, compact = false }: { image: string; headline: string; description: string; compact?: boolean }) {
  return (
    <section className="neon-card overflow-hidden p-0">
      <div className={`relative ${compact ? "min-h-[180px] md:min-h-[240px]" : "min-h-[260px] md:min-h-[400px]"}`}>
        <Image src={image} alt={headline} fill priority sizes="(max-width: 1024px) 100vw, 1000px" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-black/20" />
        <div className="absolute inset-x-0 bottom-0 p-5 md:p-8">
          <span className="neon-badge">Communauté privée</span>
          <h1 className="neon-title neon-gradient-text mt-3 text-3xl font-black md:text-5xl">{headline}</h1>
          <p className="neon-text-muted mt-2 text-sm leading-6 md:text-base">{description}</p>
        </div>
      </div>
    </section>
  );
}

type NavCard = {
  href: string;
  title: string;
  text: string;
  icon: LucideIcon;
  tone: "amber" | "cyan" | "pink" | "emerald";
  badge?: number;
};

// Classes écrites en toutes lettres : Tailwind ne génère que ce qu'il lit.
const TONES: Record<NavCard["tone"], { icon: string; box: string }> = {
  amber: { icon: "text-amber-300", box: "border-amber-400/25 bg-amber-400/[0.08]" },
  cyan: { icon: "text-cyan-300", box: "border-cyan-400/20 bg-cyan-400/[0.06]" },
  pink: { icon: "text-pink-300", box: "border-pink-400/20 bg-pink-400/[0.06]" },
  emerald: { icon: "text-emerald-300", box: "border-emerald-400/20 bg-emerald-400/[0.06]" },
};

function NavCardLink({ card }: { card: NavCard }) {
  const tone = TONES[card.tone];
  return (
    <Link href={card.href} className="neon-card block p-4 transition hover:-translate-y-0.5 md:p-5">
      <div className="flex items-start justify-between gap-2">
        <span className={`flex h-10 w-10 items-center justify-center rounded-2xl border ${tone.box}`}>
          <card.icon className={`h-5 w-5 ${tone.icon}`} />
        </span>
        {card.badge && card.badge > 0 ? (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-pink-400/90 px-1 text-[10px] font-bold text-white shadow-[0_0_12px_rgba(236,72,153,0.55)]">
            {card.badge > 99 ? "99+" : card.badge}
          </span>
        ) : (
          <ChevronRight className="h-4 w-4 text-white/30" />
        )}
      </div>
      <h3 className="mt-3 font-bold text-white">{card.title}</h3>
      <p className="neon-text-muted mt-0.5 line-clamp-2 text-xs leading-5">{card.text}</p>
    </Link>
  );
}

/** Carte du mix du jour : mon équipe, la file, et le raccourci admin vers la photo du groupe. */
function MixTodayCard({ overview }: { overview: MixOverview }) {
  const game = overview.game;
  if (!game) return null;
  const myTeam = overview.teams.find((t) => t.isMine) ?? null;
  const equipesHref = `/equipes?jeu=${game.slug}`;

  return (
    <section className="neon-card p-5 md:p-6" aria-label="Mix du jour">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300/75">Mix du jour · {game.label}</p>
          <h2 className="neon-title neon-gradient-text mt-2 text-xl font-black md:text-2xl">
            {myTeam ? `Tu es dans ${myTeam.name}` : overview.session ? "Les équipes sont prêtes" : "Prochain mix"}
          </h2>
        </div>
        <Link href={equipesHref} className="neon-button-secondary shrink-0 px-3 py-2 text-sm">
          Voir tout <ChevronRight className="h-4 w-4" />
        </Link>
      </div>

      {overview.games.length > 1 ? (
        <div className="mt-4">
          <GameTabs overview={overview} basePath="/" />
        </div>
      ) : null}

      {myTeam ? (
        <div className="mt-4">
          <TeamsGrid teams={[myTeam]} compact />
        </div>
      ) : null}

      <div className="mt-4">
        <QueuePanel overview={overview} returnTo="home" nested />
      </div>

      {overview.admin?.canManage ? (
        <Link href={`${equipesHref}#photo`} className="neon-card-soft mt-3 flex items-center gap-3 p-3 transition hover:-translate-y-0.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-400/[0.08]">
            <Camera className="h-5 w-5 text-amber-300" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-white">Préparer le mix</span>
            <span className="neon-text-muted block text-xs">
              Photo du groupe, vérifier la file, générer · {overview.pool.length} joueur{overview.pool.length > 1 ? "s" : ""}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 text-white/35" />
        </Link>
      ) : null}
    </section>
  );
}

/** Équipes du jour, visibles sans compte (prénoms seulement). */
function PublicTeams({ overview }: { overview: MixOverview }) {
  const game = overview.game;
  return (
    <section className="neon-card p-5 md:p-6" aria-label="Équipes du jour">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300/75">Ce soir</p>
      <h2 className="neon-title neon-gradient-text mt-2 text-2xl font-black md:text-3xl">Équipes du jour</h2>
      {overview.games.length > 1 ? (
        <div className="mt-4">
          <GameTabs overview={overview} basePath="/" />
        </div>
      ) : null}
      <div className="mt-4">
        {game && overview.teams.length > 0 ? (
          <TeamsGrid teams={overview.teams} />
        ) : (
          <p className="neon-text-muted text-sm">
            Pas encore d’équipes aujourd’hui{game ? ` sur ${game.label}` : ""}. Elles s’afficheront ici dès la génération.
          </p>
        )}
      </div>
    </section>
  );
}
