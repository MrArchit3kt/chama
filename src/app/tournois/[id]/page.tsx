export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, LogIn, Settings, UserPlus, Users } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { Flash } from "@/components/ui/flash";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Card, InfoRow, KindBadge, ScoringSummary, StatusBadge } from "@/components/competitions/ui";
import { StandingsTable } from "@/components/competitions/standings-table";
import { requireAuth } from "@/server/auth/session";
import { hasAdminSectionAccess } from "@/lib/admin-permissions";
import { db } from "@/lib/prisma";
import { getCompetitionDetail, standingsFor, type CompetitionDetail } from "@/server/competitions/queries";
import { leaveCompetition, registerForCompetition } from "@/server/competitions/player-actions";
import { competitionFlash } from "@/lib/competition-flash";
import { FORMATION_LABELS } from "@/lib/competition-config";
import { describeScoring, parseScoring } from "@/lib/competition-scoring";
import { effectiveRegistrationClose, formatParisDate, formatParisDateTime, formatParisTime, registrationPhase, type RegistrationPhase } from "@/lib/competition-dates";
import { teamSizeLabel } from "@/lib/competition-teams";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const c = await db.competition.findUnique({ where: { id: id.slice(0, 64) }, select: { name: true, status: true } }).catch(() => null);
  return { title: c && c.status !== "DRAFT" ? c.name : "Matchs & tournois" };
}

/**
 * Fiche d'un match / tournoi, générée à partir de sa configuration :
 * horaires, inscriptions, équipes, barème, règles et classement.
 * Lisible sans compte ; il faut être connecté pour s'inscrire.
 */
export default async function CompetitionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { id } = await params;
  const sp = (await searchParams) ?? {};
  const [user, c] = await Promise.all([requireAuth(), getCompetitionDetail(id)]);
  if (!c) notFound();
  const isCompetitionAdmin = user ? hasAdminSectionAccess(user.role, user.adminPermissions, "competitions") : false;
  if (c.status === "DRAFT" && !isCompetitionAdmin) notFound();

  const now = new Date();
  const phase = registrationPhase(c, now);
  const myReg = user ? c.registrations.find((r) => r.userId === user.id) : undefined;
  const myTeam = myReg?.teamId ? c.teams.find((t) => t.id === myReg.teamId) : undefined;
  const standings = c.results.length > 0 ? standingsFor(c) : [];
  const scoring = parseScoring(c.scoring);
  const closes = effectiveRegistrationClose(c);
  const flash = competitionFlash(sp);
  const rules = (c.rules ?? "").split("\n").map((l) => l.trim()).filter(Boolean);

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4 pb-24">
        <Link href="/tournois" className="btn-ghost inline-flex w-fit items-center gap-1.5 px-2 py-1 text-sm text-white/70">
          <ArrowLeft className="h-4 w-4" /> Matchs & tournois
        </Link>

        <header className="neon-card p-5 md:p-7">
          <div className="flex flex-wrap items-center gap-1.5">
            <KindBadge kind={c.kind} />
            {c.status !== "PUBLISHED" ? <StatusBadge status={c.status} /> : null}
            {c.game ? <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs font-semibold text-white/70">{c.game}</span> : null}
          </div>
          <h1 className="neon-title neon-gradient-text mt-3 text-2xl font-black md:text-3xl">{c.name}</h1>
          {c.startsAt ? (
            <p className="mt-2 text-base font-semibold text-white first-letter:uppercase">
              {formatParisDate(c.startsAt)} · {formatParisTime(c.startsAt)}
              {c.endsAt ? ` – ${formatParisTime(c.endsAt)}` : ""}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-white/60">
            {teamSizeLabel(c.teamSize)} · {c.matchCount} match{c.matchCount > 1 ? "s" : ""} · {c.registrations.length}
            {c.maxParticipants ? ` / ${c.maxParticipants}` : ""} inscrit{c.registrations.length > 1 ? "s" : ""}
          </p>
          {c.description ? <p className="neon-text-muted mt-3 whitespace-pre-line text-sm leading-6">{c.description}</p> : null}
          {isCompetitionAdmin ? (
            <Link href={`/admin/tournois/${c.id}`} className="neon-button-secondary mt-4 inline-flex items-center gap-1.5 px-3 py-2 text-sm">
              <Settings className="h-4 w-4" /> Gérer
            </Link>
          ) : null}
        </header>

        {c.status === "DRAFT" ? <Flash tone="info" text="Aperçu admin : ce brouillon n’est pas encore visible des joueurs." /> : null}
        {flash ? <Flash tone={flash.tone} text={flash.text} /> : null}

        <RegistrationCard c={c} phase={phase} closes={closes} loggedIn={Boolean(user)} myReg={myReg} myTeam={myTeam} />

        {standings.length > 0 ? (
          <Card title={c.status === "FINISHED" ? "Classement final" : "Classement en direct"}>
            <StandingsTable rows={standings} matchCount={c.matchCount} highlightTeamId={myTeam?.id} />
          </Card>
        ) : null}

        <TeamsCard c={c} myTeamId={myTeam?.id} />

        <Card title="Horaires">
          <dl className="divide-y divide-white/[0.06]">
            {c.startsAt ? <InfoRow label="Début">{formatParisDateTime(c.startsAt)}</InfoRow> : null}
            {c.endsAt ? <InfoRow label="Fin prévue">{formatParisDateTime(c.endsAt)}</InfoRow> : null}
            <InfoRow label="Ouverture des inscriptions">{c.registrationOpensAt ? formatParisDateTime(c.registrationOpensAt) : "Dès la publication"}</InfoRow>
            <InfoRow label="Clôture (date butoir)">{closes ? formatParisDateTime(closes) : "Au début du match"}</InfoRow>
          </dl>
        </Card>

        <Card title="Barème" description={`${c.matchCount > 1 ? `Les points des ${c.matchCount} matchs s’additionnent. ` : ""}En cas d’égalité : meilleur TOP, puis le plus d’éliminations.`}>
          <ScoringSummary summary={describeScoring(scoring)} />
        </Card>

        {rules.length > 0 ? (
          <Card title="Règles particulières">
            <ul className="grid gap-2">
              {rules.map((rule, i) => (
                <li key={i} className="flex gap-2 text-sm leading-6 text-white/80">
                  <span className="text-amber-300">•</span>
                  <span>{rule.replace(/^[-•*]\s*/, "")}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </SiteShell>
  );
}

function RegistrationCard({
  c,
  phase,
  closes,
  loggedIn,
  myReg,
  myTeam,
}: {
  c: CompetitionDetail;
  phase: RegistrationPhase;
  closes: Date | null;
  loggedIn: boolean;
  myReg?: CompetitionDetail["registrations"][number];
  myTeam?: CompetitionDetail["teams"][number];
}) {
  const open = phase === "open";
  const full = c.maxParticipants !== null && c.registrations.length >= c.maxParticipants;
  const freeTeams = c.teamFormation === "FREE" && c.teamSize > 1;
  const joinable = c.teams.filter((t) => t.members.length < c.teamSize && t.id !== myTeam?.id);
  const maxTeams = c.maxParticipants !== null ? Math.max(1, Math.floor(c.maxParticipants / c.teamSize)) : null;
  const canCreateTeam = maxTeams === null || c.teams.length < maxTeams;
  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;

  const headline =
    c.status === "CANCELLED"
      ? "Cet événement est annulé."
      : c.status === "FINISHED"
        ? "Événement terminé, merci à tous !"
        : phase === "upcoming" && c.registrationOpensAt
          ? `Les inscriptions ouvrent le ${formatParisDateTime(c.registrationOpensAt)}.`
          : open
            ? closes
              ? `Inscriptions ouvertes jusqu’au ${formatParisDateTime(closes)}.`
              : "Inscriptions ouvertes."
            : "Les inscriptions sont closes.";

  return (
    <Card id="inscription" title="Inscription" description={headline}>
      {myReg ? (
        <div className="grid gap-3">
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.08] p-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <div className="min-w-0 text-sm">
              <p className="font-bold text-emerald-100">Tu es inscrit !</p>
              <p className="mt-0.5 text-emerald-100/80">
                {myTeam
                  ? `Ton équipe : ${myTeam.name}${myTeam.members.length > 1 ? ` (avec ${myTeam.members.filter((m) => m.userId !== myReg.userId).map((m) => m.user.displayName).join(", ")})` : ""}.`
                  : c.teamSize === 1
                    ? "Tu joues en solo."
                    : freeTeams && open
                      ? "Pas encore d’équipe : crée la tienne, rejoins-en une, ou reste seul et on te placera au tirage."
                      : "Ton équipe sera tirée au sort : tu seras prévenu."}
              </p>
            </div>
          </div>

          {open && freeTeams && !myTeam ? <TeamChoices competitionId={c.id} joinable={joinable} teamSize={c.teamSize} canCreateTeam={canCreateTeam} hidden={hidden} /> : null}

          {open ? (
            <div className="flex flex-wrap gap-2">
              {myTeam && freeTeams ? (
                <form action={leaveCompetition}>
                  {hidden("competitionId", c.id)}
                  {hidden("teamOnly", "1")}
                  <button type="submit" className="neon-button-secondary px-3 py-2 text-sm">
                    Quitter mon équipe
                  </button>
                </form>
              ) : null}
              <form action={leaveCompetition}>
                {hidden("competitionId", c.id)}
                <ConfirmDeleteButton
                  confirmTitle="Te désinscrire ?"
                  confirmDescription={closes ? `Tu peux te réinscrire jusqu’au ${formatParisDateTime(closes)} s’il reste de la place.` : undefined}
                  confirmLabel="Me désinscrire"
                  className="btn-ghost px-3 py-2 text-sm text-rose-300"
                >
                  Me désinscrire
                </ConfirmDeleteButton>
              </form>
            </div>
          ) : c.status === "PUBLISHED" ? (
            <p className="text-xs text-white/50">Date butoir passée : pour te désinscrire, préviens un admin.</p>
          ) : null}
        </div>
      ) : open ? (
        !loggedIn ? (
          <Link href={`/?callbackUrl=${encodeURIComponent(`/tournois/${c.id}`)}`} className="neon-button inline-flex w-full items-center justify-center gap-2 px-4 py-3 font-bold">
            <LogIn className="h-4 w-4" /> Connecte-toi pour t’inscrire
          </Link>
        ) : full ? (
          <p className="rounded-2xl bg-white/[0.05] p-3 text-sm font-semibold text-white/75">C’est complet ({c.maxParticipants} joueurs).</p>
        ) : (
          <div className="grid gap-3">
            <form action={registerForCompetition}>
              {hidden("competitionId", c.id)}
              {hidden("choice", "solo")}
              <button type="submit" className="neon-button inline-flex w-full items-center justify-center gap-2 px-4 py-3 font-bold">
                <UserPlus className="h-4 w-4" /> {freeTeams ? "M’inscrire seul (placé au tirage)" : "Je m’inscris"}
              </button>
            </form>
            {freeTeams ? <TeamChoices competitionId={c.id} joinable={joinable} teamSize={c.teamSize} canCreateTeam={canCreateTeam} hidden={hidden} /> : null}
            {!freeTeams && c.teamSize > 1 ? <p className="text-xs leading-5 text-white/55">Les équipes ({teamSizeLabel(c.teamSize).toLowerCase()}) sont tirées au sort après la clôture.</p> : null}
          </div>
        )
      ) : null}
    </Card>
  );
}

function TeamChoices({
  competitionId,
  joinable,
  teamSize,
  canCreateTeam,
  hidden,
}: {
  competitionId: string;
  joinable: CompetitionDetail["teams"];
  teamSize: number;
  canCreateTeam: boolean;
  hidden: (name: string, value: string) => React.ReactNode;
}) {
  return (
    <div className="grid gap-3 rounded-2xl border border-white/[0.08] p-3">
      {canCreateTeam ? (
        <form action={registerForCompetition} className="grid gap-2">
          {hidden("competitionId", competitionId)}
          {hidden("choice", "create")}
          <p className="text-sm font-bold text-white">Créer mon équipe</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <input name="teamName" required minLength={2} maxLength={40} placeholder="Nom de l’équipe" aria-label="Nom de l’équipe" className="w-full px-3 py-2.5 text-sm" />
            <button type="submit" className="neon-button-secondary px-3 py-2.5 text-sm font-bold">
              Créer
            </button>
          </div>
        </form>
      ) : (
        <p className="text-xs text-white/55">Le nombre maximum d’équipes est atteint : rejoins une équipe existante.</p>
      )}
      {joinable.length > 0 ? (
        <div className="grid gap-2">
          <p className="text-sm font-bold text-white">Rejoindre une équipe</p>
          {joinable.map((team) => (
            <form key={team.id} action={registerForCompetition} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2">
              {hidden("competitionId", competitionId)}
              {hidden("choice", "join")}
              {hidden("teamId", team.id)}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{team.name}</p>
                <p className="truncate text-xs text-white/50">
                  {team.members.map((m) => m.user.displayName).join(", ") || "Vide"} · {team.members.length}/{teamSize}
                </p>
              </div>
              <button type="submit" className="neon-button-secondary px-3 py-2 text-sm">
                Rejoindre
              </button>
            </form>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function TeamsCard({ c, myTeamId }: { c: CompetitionDetail; myTeamId?: string }) {
  const solos = c.registrations.filter((r) => !r.teamId);
  if (c.registrations.length === 0) {
    return (
      <Card title="Participants">
        <p className="text-sm text-white/60">Personne n’est encore inscrit. Sois le premier !</p>
      </Card>
    );
  }
  if (c.teams.length === 0 || c.teamSize === 1) {
    return (
      <Card title={`Participants (${c.registrations.length})`} description={c.teamSize > 1 ? `Équipes ${FORMATION_LABELS[c.teamFormation].toLowerCase()} : elles apparaîtront ici.` : undefined}>
        <ul className="flex flex-wrap gap-2">
          {c.registrations.map((r) => (
            <li key={r.id} className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-sm text-white">
              {r.user.displayName}
            </li>
          ))}
        </ul>
      </Card>
    );
  }
  return (
    <Card title={`Équipes (${c.teams.length})`}>
      <div className="grid gap-2 sm:grid-cols-2">
        {c.teams.map((team) => (
          <div key={team.id} className={`rounded-2xl border p-3 ${team.id === myTeamId ? "border-amber-300/40 bg-amber-300/[0.07]" : "border-white/[0.08] bg-white/[0.02]"}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="truncate font-bold text-white">{team.name}</p>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-white/50">
                <Users className="h-3.5 w-3.5" /> {team.members.length}/{c.teamSize}
              </span>
            </div>
            <p className="mt-1 text-sm text-white/70">{team.members.map((m) => m.user.displayName).join(", ") || "En attente de joueurs"}</p>
          </div>
        ))}
      </div>
      {solos.length > 0 ? (
        <p className="mt-3 text-xs leading-5 text-white/55">
          Sans équipe pour l’instant : {solos.map((r) => r.user.displayName).join(", ")}.
        </p>
      ) : null}
    </Card>
  );
}
