export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ChevronRight, Copy, Plus, Users } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { Flash } from "@/components/ui/flash";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { KindBadge, StatusBadge } from "@/components/competitions/ui";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { listCompetitionsForAdmin, listTemplates, type CompetitionListItem } from "@/server/competitions/queries";
import { deleteTemplate } from "@/server/competitions/admin-actions";
import { parseTemplateConfig, KIND_LABELS } from "@/lib/competition-config";
import { WEEKDAY_LABELS, formatParisDateTime } from "@/lib/competition-dates";
import { teamSizeLabel } from "@/lib/competition-teams";
import { competitionFlash } from "@/lib/competition-flash";

export default async function AdminCompetitionsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const admin = await requireAdmin("competitions");
  if (!admin) redirect("/");
  const canManage = hasAdminPermission(admin.role, admin.adminPermissions, "competitions.manage");
  const sp = (await searchParams) ?? {};
  const flash = competitionFlash(sp);

  const [competitions, templates] = await Promise.all([listCompetitionsForAdmin(), listTemplates()]);
  const active = competitions.filter((c) => c.status === "DRAFT" || c.status === "PUBLISHED");
  const past = competitions.filter((c) => c.status === "FINISHED" || c.status === "CANCELLED");

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4 pb-24">
        <PageHeader
          eyebrow="Admin"
          title="Matchs & tournois"
          tone="amber"
          description="Crée un match amical ou un tournoi : barème, équipes, horaires et inscriptions. La fiche est générée pour les joueurs dès la publication."
        >
          {canManage ? (
            <Link href="/admin/tournois/nouveau" className="neon-button mt-4 inline-flex items-center gap-2 px-4 py-2.5 font-bold">
              <Plus className="h-4 w-4" /> Nouvel événement
            </Link>
          ) : null}
        </PageHeader>

        {flash ? <Flash tone={flash.tone} text={flash.text} /> : null}

        <section className="grid gap-3">
          <h2 className="px-1 text-sm font-bold uppercase tracking-[0.16em] text-white/55">En préparation et à venir</h2>
          {active.length === 0 ? (
            <p className="neon-card-soft p-4 text-sm text-white/60">Aucun événement en cours. {canManage ? "Crée le premier !" : ""}</p>
          ) : (
            active.map((c) => <CompetitionRow key={c.id} c={c} />)
          )}
        </section>

        <section className="grid gap-3">
          <h2 className="px-1 text-sm font-bold uppercase tracking-[0.16em] text-white/55">Modèles enregistrés</h2>
          {templates.length === 0 ? (
            <p className="neon-card-soft p-4 text-sm leading-6 text-white/60">
              Aucun modèle. En créant un événement, active « Enregistrer aussi comme modèle » pour réutiliser ses réglages.
            </p>
          ) : (
            templates.map((t) => {
              const config = parseTemplateConfig(t.config);
              return (
                <div key={t.id} className="neon-card-soft grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-white">{t.name}</p>
                    <p className="mt-0.5 text-xs leading-5 text-white/55">
                      {config
                        ? [
                            KIND_LABELS[config.kind],
                            teamSizeLabel(config.teamSize),
                            `${config.matchCount} match${config.matchCount > 1 ? "s" : ""}`,
                            config.weekday !== null ? `${WEEKDAY_LABELS[config.weekday].toLowerCase()}${config.startTime ? ` ${config.startTime}` : ""}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : "Modèle illisible"}
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex items-center gap-1">
                      <Link href={`/admin/tournois/nouveau?modele=${t.id}`} className="neon-button-secondary inline-flex items-center gap-1.5 px-3 py-2 text-sm">
                        <Copy className="h-4 w-4" /> Utiliser
                      </Link>
                      <form action={deleteTemplate}>
                        <input type="hidden" name="templateId" value={t.id} />
                        <ConfirmDeleteButton
                          confirmTitle="Supprimer ce modèle ?"
                          confirmDescription="Les événements déjà créés avec ce modèle ne changent pas."
                          className="btn-ghost px-3 py-2 text-sm text-rose-300"
                        >
                          ✕
                        </ConfirmDeleteButton>
                      </form>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </section>

        {past.length > 0 ? (
          <section className="grid gap-3">
            <h2 className="px-1 text-sm font-bold uppercase tracking-[0.16em] text-white/55">Terminés et annulés</h2>
            {past.map((c) => (
              <CompetitionRow key={c.id} c={c} />
            ))}
          </section>
        ) : null}
      </div>
    </SiteShell>
  );
}

function CompetitionRow({ c }: { c: CompetitionListItem }) {
  return (
    <Link href={`/admin/tournois/${c.id}`} className="neon-card block p-4 transition hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <KindBadge kind={c.kind} />
            <StatusBadge status={c.status} />
          </div>
          <p className="mt-2 truncate text-base font-extrabold text-white">{c.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
            {c.startsAt ? (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" /> {formatParisDateTime(c.startsAt)}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" /> {c._count.registrations}
              {c.maxParticipants ? ` / ${c.maxParticipants}` : ""} inscrit{c._count.registrations > 1 ? "s" : ""}
            </span>
            <span>
              {teamSizeLabel(c.teamSize)} · {c.matchCount} match{c.matchCount > 1 ? "s" : ""}
            </span>
          </p>
        </div>
        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-white/30" />
      </div>
    </Link>
  );
}
