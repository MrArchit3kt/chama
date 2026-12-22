export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { requireAuth } from "@/server/auth/session";
import { getMixOverview } from "@/server/mix/mix-overview";
import { isGroupPhotoReadingConfigured } from "@/lib/group-photo-vision";
import { getMixFlash } from "@/lib/mix-messages";
import { Flash } from "@/components/ui/flash";
import { GameTabs } from "@/components/mix/game-tabs";
import { TeamsGrid } from "@/components/mix/teams-grid";
import { AdminMixPanel, QueuePanel } from "@/components/mix/mix-panels";

function formatTime(value: Date) {
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(value);
}

/**
 * Page "Équipes" (onglet du bas) : tout le mix au même endroit —
 * choix du jeu, file d'attente, équipes du jour et, pour un admin, la photo
 * du groupe qui met la file à jour avant chaque génération.
 */
export default async function TeamsPage({
  searchParams,
}: {
  searchParams: Promise<{
    jeu?: string;
    session?: string;
    error?: string;
    wait?: string;
    success?: string;
    queue?: string;
    added?: string;
    removed?: string;
  }>;
}) {
  const user = await requireAuth();
  if (!user) redirect("/?callbackUrl=/equipes");

  const sp = (await searchParams) ?? {};
  const overview = await getMixOverview({
    viewer: { id: user.id, role: user.role, adminPermissions: user.adminPermissions },
    gameSlug: sp.jeu,
    sessionId: sp.session,
  });
  const flash = getMixFlash(sp);
  const game = overview.game;

  return (
    <SiteShell>
      <div className="grid gap-4">
        <PageHeader
          eyebrow="Mix"
          title="Équipes du jour"
          description="Rejoins la file, attends la génération : ton équipe s’affiche ici, et tu reçois une notification."
        />

        <GameTabs overview={overview} basePath="/equipes" />

        {flash ? <Flash tone={flash.tone} text={flash.text} /> : null}

        {!game ? (
          <div className="neon-card p-5">
            <p className="neon-text-muted text-sm">Aucun jeu n’est proposé pour le moment.</p>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
            <div className="order-2 grid gap-4 lg:order-1">
              <section className="neon-card p-4 md:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-extrabold text-white">
                    {overview.session ? `Mix de ${formatTime(overview.session.createdAt)}` : "Pas encore de mix aujourd’hui"}
                  </h2>
                  {overview.sessionsToday.length > 1 ? (
                    <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                      {overview.sessionsToday.map((s) => (
                        <Link
                          key={s.id}
                          href={`/equipes?jeu=${game.slug}&session=${s.id}`}
                          className="chip px-3 py-1 text-xs"
                          data-active={overview.session?.id === s.id}
                          scroll={false}
                        >
                          {formatTime(s.createdAt)}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>

                {overview.teams.length > 0 ? (
                  <div className="mt-4">
                    <TeamsGrid teams={overview.teams} />
                  </div>
                ) : (
                  <p className="neon-text-muted mt-2 text-sm">
                    Dès qu’un admin lance la génération, les équipes apparaissent ici.
                  </p>
                )}

                {overview.session ? (
                  <Link
                    href={`${game.playerPath}?session=${overview.session.id}`}
                    className="mt-4 flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm font-semibold text-white/80 hover:bg-white/[0.07]"
                  >
                    Résultats et stats (kills / morts)
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                ) : null}
              </section>
            </div>

            <div className="order-1 grid gap-4 lg:order-2 lg:sticky lg:top-[calc(var(--topbar-h)+16px)]">
              <AdminMixPanel overview={overview} aiPhotoReading={isGroupPhotoReadingConfigured()} />
              <QueuePanel overview={overview} returnTo="equipes" />
            </div>
          </div>
        )}
      </div>
    </SiteShell>
  );
}
