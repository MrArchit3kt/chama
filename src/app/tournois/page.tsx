export const dynamic = "force-dynamic";

import Link from "next/link";
import { CalendarDays, CheckCircle2, ChevronRight, Users } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { KindBadge, StatusBadge } from "@/components/competitions/ui";
import { requireAuth } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { hasAdminSectionAccess } from "@/lib/admin-permissions";
import { listPublicCompetitions, type CompetitionListItem } from "@/server/competitions/queries";
import { effectiveRegistrationClose, formatParisDateTime, registrationPhase } from "@/lib/competition-dates";
import { teamSizeLabel } from "@/lib/competition-teams";

export default async function CompetitionsPage() {
  const user = await requireAuth();
  const now = new Date();
  const { upcoming, past } = await listPublicCompetitions(now);
  const mine = user
    ? new Set(
        (
          await db.competitionRegistration.findMany({
            where: { userId: user.id, competitionId: { in: [...upcoming, ...past].map((c) => c.id) } },
            select: { competitionId: true },
          })
        ).map((r) => r.competitionId),
      )
    : new Set<string>();
  const isCompetitionAdmin = user ? hasAdminSectionAccess(user.role, user.adminPermissions, "competitions") : false;

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4 pb-24">
        <PageHeader eyebrow="Compétitions" title="Matchs & tournois" tone="amber" description="Inscris-toi, découvre le barème et suis le classement en direct.">
          {isCompetitionAdmin ? (
            <Link href="/admin/tournois" className="neon-button-secondary mt-4 inline-flex px-3 py-2 text-sm">
              Gérer les événements
            </Link>
          ) : null}
        </PageHeader>

        <section className="grid gap-3">
          <h2 className="px-1 text-sm font-bold uppercase tracking-[0.16em] text-white/55">À venir</h2>
          {upcoming.length === 0 ? (
            <p className="neon-card-soft p-4 text-sm text-white/60">Rien de prévu pour l’instant. Active les notifications pour être prévenu du prochain !</p>
          ) : (
            upcoming.map((c) => <Row key={c.id} c={c} registered={mine.has(c.id)} now={now} />)
          )}
        </section>

        {past.length > 0 ? (
          <section className="grid gap-3">
            <h2 className="px-1 text-sm font-bold uppercase tracking-[0.16em] text-white/55">Derniers résultats</h2>
            {past.map((c) => (
              <Row key={c.id} c={c} registered={mine.has(c.id)} now={now} />
            ))}
          </section>
        ) : null}
      </div>
    </SiteShell>
  );
}

function Row({ c, registered, now }: { c: CompetitionListItem; registered: boolean; now: Date }) {
  const phase = registrationPhase(c, now);
  const closes = effectiveRegistrationClose(c);
  const full = c.maxParticipants !== null && c._count.registrations >= c.maxParticipants;
  const status =
    c.status === "PUBLISHED"
      ? phase === "open"
        ? full
          ? "Complet"
          : closes
            ? `Inscriptions jusqu’au ${formatParisDateTime(closes)}`
            : "Inscriptions ouvertes"
        : phase === "upcoming" && c.registrationOpensAt
          ? `Inscriptions à partir du ${formatParisDateTime(c.registrationOpensAt)}`
          : "Inscriptions closes"
      : null;

  return (
    <Link href={`/tournois/${c.id}`} className="neon-card block p-4 transition hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <KindBadge kind={c.kind} />
            {c.status !== "PUBLISHED" ? <StatusBadge status={c.status} /> : null}
            {registered ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-bold text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" /> Inscrit
              </span>
            ) : null}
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
              {c.maxParticipants ? ` / ${c.maxParticipants}` : ""}
            </span>
            <span>
              {teamSizeLabel(c.teamSize)}
              {c.game ? ` · ${c.game}` : ""}
            </span>
          </p>
          {status ? <p className={`mt-1.5 text-xs font-semibold ${phase === "open" && !full ? "text-emerald-200" : "text-white/50"}`}>{status}</p> : null}
        </div>
        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-white/30" />
      </div>
    </Link>
  );
}
