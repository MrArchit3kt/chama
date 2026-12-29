export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ClipboardList, Copy, ExternalLink, Pencil, Shuffle, UserPlus } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { Flash } from "@/components/ui/flash";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { AutoSubmitSelect } from "@/components/competitions/auto-submit-select";
import { Card, InfoRow, KindBadge, ScoringSummary, StatusBadge, Switch } from "@/components/competitions/ui";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { db } from "@/lib/prisma";
import { getCompetitionDetail, standingsFor } from "@/server/competitions/queries";
import { deleteCompetition, publishCompetition, saveCompetitionAsTemplate, setCompetitionStatus } from "@/server/competitions/admin-actions";
import { adminAddPlayer, adminRemovePlayer, createTeam, deleteTeam, generateTeams, moveMember, renameTeam } from "@/server/competitions/team-actions";
import { competitionFlash } from "@/lib/competition-flash";
import { FORMATION_LABELS } from "@/lib/competition-config";
import { describeScoring, parseScoring } from "@/lib/competition-scoring";
import { effectiveRegistrationClose, formatParisDateTime, formatParisTime, registrationPhase } from "@/lib/competition-dates";
import { teamSizeLabel } from "@/lib/competition-teams";

const PHASE_TEXT = {
  draft: "Brouillon : les joueurs ne voient pas encore la fiche.",
  upcoming: "Publié : les inscriptions ne sont pas encore ouvertes.",
  open: "Inscriptions ouvertes.",
  closed: "Inscriptions closes.",
} as const;

export default async function AdminCompetitionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const admin = await requireAdmin("competitions");
  if (!admin) redirect("/");
  const { id } = await params;
  const sp = (await searchParams) ?? {};

  const c = await getCompetitionDetail(id);
  if (!c) notFound();

  const can = {
    manage: hasAdminPermission(admin.role, admin.adminPermissions, "competitions.manage"),
    teams: hasAdminPermission(admin.role, admin.adminPermissions, "competitions.teams"),
    results: hasAdminPermission(admin.role, admin.adminPermissions, "competitions.results"),
  };
  const now = new Date();
  const phase = registrationPhase(c, now);
  const closesAt = effectiveRegistrationClose(c);
  const flash = competitionFlash(sp);
  const scoring = parseScoring(c.scoring);
  const standings = c.results.length > 0 ? standingsFor(c) : [];
  const solos = c.registrations.filter((r) => !r.teamId);
  const registeredIds = new Set(c.registrations.map((r) => r.userId));

  const candidates = can.teams
    ? (
        await db.user.findMany({
          where: { status: "ACTIVE", registrationStatus: "APPROVED" },
          orderBy: { displayName: "asc" },
          select: { id: true, displayName: true, username: true },
          take: 1000,
        })
      ).filter((u) => !registeredIds.has(u.id))
    : [];

  const hasTeams = c.teams.length > 0;
  const hasResults = c.results.length > 0;

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4 pb-24">
        <Link href="/admin/tournois" className="btn-ghost inline-flex w-fit items-center gap-1.5 px-2 py-1 text-sm text-white/70">
          <ArrowLeft className="h-4 w-4" /> Matchs & tournois
        </Link>

        <header className="neon-card p-5 md:p-7">
          <div className="flex flex-wrap items-center gap-1.5">
            <KindBadge kind={c.kind} />
            <StatusBadge status={c.status} />
            {c.game ? <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs font-semibold text-white/70">{c.game}</span> : null}
          </div>
          <h1 className="neon-title neon-gradient-text mt-3 text-2xl font-black md:text-3xl">{c.name}</h1>
          {c.startsAt ? (
            <p className="mt-2 text-sm text-white/75">
              {formatParisDateTime(c.startsAt)}
              {c.endsAt ? ` → ${formatParisTime(c.endsAt)}` : ""}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-white/55">{PHASE_TEXT[phase]}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {can.manage ? (
              <Link href={`/admin/tournois/${c.id}/modifier`} className="neon-button-secondary inline-flex items-center gap-1.5 px-3 py-2 text-sm">
                <Pencil className="h-4 w-4" /> Modifier
              </Link>
            ) : null}
            {can.results ? (
              <Link href={`/admin/tournois/${c.id}/resultats`} className="neon-button-secondary inline-flex items-center gap-1.5 px-3 py-2 text-sm">
                <ClipboardList className="h-4 w-4" /> Résultats
              </Link>
            ) : null}
            <Link href={`/tournois/${c.id}`} className="neon-button-secondary inline-flex items-center gap-1.5 px-3 py-2 text-sm">
              <ExternalLink className="h-4 w-4" /> Fiche joueur
            </Link>
          </div>
        </header>

        {flash ? <Flash tone={flash.tone} text={flash.text} /> : null}

        {/* Publication */}
        {can.manage || can.results ? (
          <Card title="Publication">
            {c.status === "DRAFT" && can.manage ? (
              <form action={publishCompetition} className="grid gap-3">
                <input type="hidden" name="id" value={c.id} />
                <Switch name="notify" defaultChecked label="Annoncer à tous les joueurs" hint="Notification sur le site + push, avec la date et la clôture des inscriptions." />
                <button type="submit" className="neon-button px-4 py-3 font-bold">
                  Publier la fiche
                </button>
              </form>
            ) : null}

            {c.status === "PUBLISHED" ? (
              <div className="grid gap-3">
                {(can.manage || can.results) && (hasResults || (c.startsAt !== null && c.startsAt <= now)) ? (
                  <form action={setCompetitionStatus} className="grid gap-2 rounded-2xl border border-white/[0.07] p-3">
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="status" value="FINISHED" />
                    <Switch name="notify" defaultChecked label="Prévenir les inscrits du classement final" />
                    <button type="submit" className="neon-button px-4 py-2.5 font-bold">
                      Terminer l’événement
                    </button>
                  </form>
                ) : null}
                {can.manage ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <form action={setCompetitionStatus}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="status" value="DRAFT" />
                      <button type="submit" className="neon-button-secondary w-full px-3 py-2.5 text-sm">
                        Repasser en brouillon
                      </button>
                    </form>
                    <form action={setCompetitionStatus}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="status" value="CANCELLED" />
                      <input type="hidden" name="notify" value="1" />
                      <ConfirmDeleteButton
                        confirmTitle="Annuler l’événement ?"
                        confirmDescription="Les inscrits seront prévenus. Tu pourras le rouvrir plus tard."
                        confirmLabel="Annuler l’événement"
                        className="btn-ghost w-full px-3 py-2.5 text-sm text-rose-300"
                      >
                        Annuler l’événement
                      </ConfirmDeleteButton>
                    </form>
                  </div>
                ) : null}
              </div>
            ) : null}

            {(c.status === "FINISHED" || c.status === "CANCELLED") && can.manage ? (
              <form action={setCompetitionStatus}>
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="status" value="PUBLISHED" />
                <button type="submit" className="neon-button-secondary w-full px-4 py-2.5 text-sm">
                  Rouvrir (repasser en publié)
                </button>
              </form>
            ) : null}
            {c.status === "DRAFT" && !can.manage ? <p className="text-sm text-white/60">Un admin avec la permission « créer et publier » doit publier la fiche.</p> : null}
          </Card>
        ) : null}

        {/* Inscrits */}
        <Card
          id="inscrits"
          title={`Inscrits (${c.registrations.length}${c.maxParticipants ? ` / ${c.maxParticipants}` : ""})`}
          description={
            closesAt
              ? `${phase === "closed" ? "Clôturées le" : "Clôture le"} ${formatParisDateTime(closesAt)}${c.registrationOpensAt ? ` · ouverture ${formatParisDateTime(c.registrationOpensAt)}` : ""}`
              : undefined
          }
        >
          {c.registrations.length === 0 ? (
            <p className="text-sm text-white/60">Personne pour l’instant.</p>
          ) : (
            <ul className="grid gap-1.5">
              {c.registrations.map((r) => {
                const team = c.teams.find((t) => t.id === r.teamId);
                return (
                  <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{r.user.displayName}</p>
                      <p className="truncate text-xs text-white/50">
                        @{r.user.username}
                        {team ? ` · ${team.name}` : c.teamSize > 1 ? " · sans équipe" : ""}
                      </p>
                    </div>
                    {can.teams ? (
                      <form action={adminRemovePlayer}>
                        <input type="hidden" name="competitionId" value={c.id} />
                        <input type="hidden" name="registrationId" value={r.id} />
                        <ConfirmDeleteButton
                          confirmTitle={`Retirer ${r.user.displayName} ?`}
                          confirmDescription="Le joueur n’est plus inscrit (il peut se réinscrire tant que c’est ouvert)."
                          confirmLabel="Retirer"
                          className="btn-ghost px-2.5 py-1.5 text-sm text-rose-300"
                          aria-label={`Retirer ${r.user.displayName}`}
                        >
                          ✕
                        </ConfirmDeleteButton>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {can.teams && candidates.length > 0 ? (
            <form action={adminAddPlayer} className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <input type="hidden" name="competitionId" value={c.id} />
              <select name="userId" required defaultValue="" aria-label="Joueur à ajouter" className="w-full px-3 py-2.5 text-sm">
                <option value="" disabled>
                  Ajouter un joueur…
                </option>
                {candidates.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.displayName} (@{u.username})
                  </option>
                ))}
              </select>
              <button type="submit" className="neon-button-secondary inline-flex items-center gap-1.5 px-3 py-2.5 text-sm">
                <UserPlus className="h-4 w-4" /> Ajouter
              </button>
            </form>
          ) : null}
        </Card>

        {/* Équipes */}
        <Card
          id="equipes"
          title={`Équipes (${c.teams.length})`}
          description={`${teamSizeLabel(c.teamSize)}${c.teamSize > 1 ? ` · ${FORMATION_LABELS[c.teamFormation].toLowerCase()}` : ""}${c.teamsGeneratedAt ? ` · tirage du ${formatParisDateTime(c.teamsGeneratedAt)}` : ""}`}
        >
          {can.teams && c.registrations.length > 0 ? (
            <form action={generateTeams} className="mb-4 grid gap-2 rounded-2xl border border-white/[0.07] p-3">
              <input type="hidden" name="competitionId" value={c.id} />
              <Switch name="notify" defaultChecked label="Prévenir chaque joueur de son équipe" />
              <div className="grid gap-2 sm:grid-cols-2">
                {c.teamFormation === "FREE" && c.teamSize > 1 ? (
                  <>
                    <button type="submit" name="mode" value="complete" className="neon-button inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-bold">
                      <Shuffle className="h-4 w-4" /> Compléter au hasard ({solos.length} seul{solos.length > 1 ? "s" : ""})
                    </button>
                    {!hasResults ? (
                      <ConfirmDeleteButton
                        name="mode"
                        value="replace"
                        confirmTitle="Tout re-tirer au sort ?"
                        confirmDescription="Les équipes formées par les joueurs seront défaites et tout le monde sera réparti au hasard."
                        confirmLabel="Tout re-tirer"
                        className="neon-button-secondary px-3 py-2.5 text-sm"
                      >
                        Tout re-tirer au sort
                      </ConfirmDeleteButton>
                    ) : null}
                  </>
                ) : (
                  <>
                    {!hasResults ? (
                      hasTeams ? (
                        <ConfirmDeleteButton
                          name="mode"
                          value="replace"
                          confirmTitle="Refaire le tirage ?"
                          confirmDescription="Toutes les équipes actuelles (et tes retouches à la main) seront remplacées."
                          confirmLabel="Refaire le tirage"
                          className="neon-button inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-bold"
                        >
                          <Shuffle className="h-4 w-4" /> Refaire le tirage
                        </ConfirmDeleteButton>
                      ) : (
                        <button type="submit" name="mode" value="replace" className="neon-button inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-bold">
                          <Shuffle className="h-4 w-4" /> {c.teamSize === 1 ? "Créer les équipes (1 par joueur)" : "Tirer au sort les équipes"}
                        </button>
                      )
                    ) : null}
                    {hasTeams && solos.length > 0 ? (
                      <button type="submit" name="mode" value="complete" className="neon-button-secondary px-3 py-2.5 text-sm">
                        Placer les {solos.length} nouveau{solos.length > 1 ? "x" : ""} inscrit{solos.length > 1 ? "s" : ""}
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </form>
          ) : null}

          {!hasTeams ? (
            <p className="text-sm text-white/60">
              {c.teamFormation === "FREE" && c.teamSize > 1
                ? "Aucune équipe : les joueurs peuvent en créer depuis la fiche, ou tu les génères ici."
                : "Pas encore d’équipes : lance le tirage quand les inscriptions sont closes."}
            </p>
          ) : (
            <div className="grid gap-3">
              {c.teams.map((team) => {
                const full = team.members.length === c.teamSize;
                return (
                  <div key={team.id} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between gap-2">
                      {can.teams ? (
                        <form action={renameTeam} className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-2">
                          <input type="hidden" name="competitionId" value={c.id} />
                          <input type="hidden" name="teamId" value={team.id} />
                          <input name="name" defaultValue={team.name} maxLength={40} aria-label="Nom de l’équipe" className="w-full px-3 py-2 text-sm font-bold" />
                          <button type="submit" className="btn-ghost px-2.5 py-2 text-xs text-white/70">
                            Renommer
                          </button>
                        </form>
                      ) : (
                        <p className="font-bold text-white">{team.name}</p>
                      )}
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${full ? "bg-emerald-400/10 text-emerald-200" : "bg-amber-400/10 text-amber-200"}`}>
                        {team.members.length}/{c.teamSize}
                      </span>
                    </div>
                    <ul className="mt-2 grid gap-1.5">
                      {team.members.map((m) => (
                        <MemberRow key={m.id} competitionId={c.id} registrationId={m.id} name={m.user.displayName} captain={team.captainId === m.userId} teamId={team.id} teams={c.teams} canEdit={can.teams} />
                      ))}
                      {team.members.length === 0 ? <li className="text-xs text-white/45">Équipe vide</li> : null}
                    </ul>
                    {can.teams ? (
                      <form action={deleteTeam} className="mt-2 flex justify-end">
                        <input type="hidden" name="competitionId" value={c.id} />
                        <input type="hidden" name="teamId" value={team.id} />
                        <ConfirmDeleteButton
                          confirmTitle={`Supprimer « ${team.name} » ?`}
                          confirmDescription="Ses joueurs restent inscrits, sans équipe. Les résultats de cette équipe seront effacés."
                          className="btn-ghost px-2.5 py-1.5 text-xs text-rose-300"
                        >
                          Supprimer l’équipe
                        </ConfirmDeleteButton>
                      </form>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          {solos.length > 0 && c.teamSize > 1 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-white/10 p-3">
              <p className="text-sm font-bold text-white">Sans équipe ({solos.length})</p>
              <ul className="mt-2 grid gap-1.5">
                {solos.map((r) => (
                  <MemberRow key={r.id} competitionId={c.id} registrationId={r.id} name={r.user.displayName} captain={false} teamId="" teams={c.teams} canEdit={can.teams} />
                ))}
              </ul>
            </div>
          ) : null}

          {can.teams ? (
            <form action={createTeam} className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <input type="hidden" name="competitionId" value={c.id} />
              <input name="name" required minLength={2} maxLength={40} placeholder="Nouvelle équipe…" aria-label="Nom de la nouvelle équipe" className="w-full px-3 py-2.5 text-sm" />
              <button type="submit" className="neon-button-secondary px-3 py-2.5 text-sm">
                Créer
              </button>
            </form>
          ) : null}
        </Card>

        {/* Classement */}
        <Card
          title="Classement"
          actions={
            can.results ? (
              <Link href={`/admin/tournois/${c.id}/resultats`} className="neon-button-secondary px-3 py-2 text-sm">
                Saisir les résultats
              </Link>
            ) : null
          }
        >
          {standings.length === 0 ? (
            <p className="text-sm text-white/60">Aucun résultat saisi pour l’instant.</p>
          ) : (
            <ol className="grid gap-1.5">
              {standings.map((row) => (
                <li key={row.teamId} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-sm">
                  <span className="font-black text-amber-200">{row.rank}</span>
                  <span className="truncate font-semibold text-white">{row.name}</span>
                  <span className="font-black text-white">{row.total} pts</span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        {/* Réglages */}
        <Card title="Réglages">
          <dl className="divide-y divide-white/[0.06]">
            <InfoRow label="Format">
              {teamSizeLabel(c.teamSize)}
              {c.teamSize > 1 ? ` · équipes ${FORMATION_LABELS[c.teamFormation].toLowerCase()}` : ""}
            </InfoRow>
            <InfoRow label="Matchs">{c.matchCount}</InfoRow>
            <InfoRow label="Participants max">{c.maxParticipants ?? "Illimité"}</InfoRow>
            {c.template ? <InfoRow label="Modèle">{c.template.name}</InfoRow> : null}
          </dl>
          <ScoringSummary summary={describeScoring(scoring)} />
        </Card>

        {can.manage ? (
          <Card title="Autres actions">
            <div className="grid gap-3">
              <form action={saveCompetitionAsTemplate} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <input type="hidden" name="id" value={c.id} />
                <input name="templateName" required minLength={2} maxLength={60} defaultValue={c.template?.name ?? c.name} aria-label="Nom du modèle" className="w-full px-3 py-2.5 text-sm" />
                <button type="submit" className="neon-button-secondary px-3 py-2.5 text-sm">
                  Enregistrer comme modèle
                </button>
              </form>
              <Link href={`/admin/tournois/nouveau?depuis=${c.id}`} className="neon-button-secondary inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm">
                <Copy className="h-4 w-4" /> Créer un nouvel événement à partir de celui-ci
              </Link>
              <form action={deleteCompetition}>
                <input type="hidden" name="id" value={c.id} />
                <ConfirmDeleteButton
                  confirmTitle="Supprimer définitivement ?"
                  confirmDescription={`L’événement, ses ${c.registrations.length} inscription(s), ses équipes et ses résultats seront effacés.`}
                  className="btn-ghost w-full px-3 py-2.5 text-sm text-rose-300"
                >
                  Supprimer l’événement
                </ConfirmDeleteButton>
              </form>
            </div>
          </Card>
        ) : null}
      </div>
    </SiteShell>
  );
}

function MemberRow({
  competitionId,
  registrationId,
  name,
  captain,
  teamId,
  teams,
  canEdit,
}: {
  competitionId: string;
  registrationId: string;
  name: string;
  captain: boolean;
  teamId: string;
  teams: { id: string; name: string }[];
  canEdit: boolean;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <span className="truncate text-sm text-white">
        {name}
        {captain ? <span className="ml-1.5 text-xs text-amber-200">capitaine</span> : null}
      </span>
      {canEdit ? (
        <form action={moveMember}>
          <input type="hidden" name="competitionId" value={competitionId} />
          <input type="hidden" name="registrationId" value={registrationId} />
          <AutoSubmitSelect name="teamId" defaultValue={teamId} aria-label={`Équipe de ${name}`} className="max-w-[9.5rem] px-2 py-1.5 text-xs">
            <option value="">Sans équipe</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </AutoSubmitSelect>
        </form>
      ) : null}
    </li>
  );
}
