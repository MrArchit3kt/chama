export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Save } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { Flash } from "@/components/ui/flash";
import { Switch } from "@/components/competitions/ui";
import { StandingsTable } from "@/components/competitions/standings-table";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { getCompetitionDetail, resultsToTeamResults, standingsFor } from "@/server/competitions/queries";
import { saveMatchResults } from "@/server/competitions/results-actions";
import { setCompetitionStatus } from "@/server/competitions/admin-actions";
import { competitionFlash } from "@/lib/competition-flash";
import { CRITERIA, computeMatchPoints, formatPoints, parseScoring, type CriterionKey } from "@/lib/competition-scoring";

export default async function CompetitionResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ match?: string; ok?: string; error?: string; saved?: string }>;
}) {
  const admin = await requireAdmin("competitions");
  if (!admin) redirect("/");
  const { id } = await params;
  if (!hasAdminPermission(admin.role, admin.adminPermissions, "competitions.results")) redirect(`/admin/tournois/${id}?error=forbidden`);

  const c = await getCompetitionDetail(id);
  if (!c) notFound();
  const sp = (await searchParams) ?? {};
  const match = Math.min(c.matchCount, Math.max(1, Number.parseInt(sp.match ?? "1", 10) || 1));
  const scoring = parseScoring(c.scoring);
  const results = resultsToTeamResults(c.results);
  const standings = standingsFor(c);
  const flash =
    sp.ok === "saved" ? { tone: "success" as const, text: `Match ${Number(sp.saved) || match} enregistré.${Number(sp.saved) < c.matchCount ? " Tu peux saisir le suivant." : ""}` } : competitionFlash(sp);

  const crit = scoring.criteria;
  const { bonuses, penalties } = scoring;
  // Champs à saisir : critères actifs + ce dont les bonus/pénalités ont besoin.
  const shown: CriterionKey[] = (["placement", "kills", "assists", "damage", "score", "revives", "deaths"] as const).filter((key) => {
    if (crit[key].enabled) return true;
    if (key === "placement") return bonuses.placement.enabled || bonuses.consistency.enabled || (bonuses.survivor.enabled && bonuses.survivor.maxPlacement !== null);
    if (key === "kills") return bonuses.survivor.enabled;
    if (key === "deaths") return penalties.deaths.enabled;
    return false;
  });

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4 pb-24">
        <Link href={`/admin/tournois/${c.id}`} className="btn-ghost inline-flex w-fit items-center gap-1.5 px-2 py-1 text-sm text-white/70">
          <ArrowLeft className="h-4 w-4" /> {c.name}
        </Link>
        <header className="neon-card p-5">
          <p className="eyebrow">Résultats</p>
          <h1 className="neon-title neon-gradient-text mt-2 text-2xl font-black">{c.name}</h1>
          <p className="mt-2 text-sm text-white/60">Une ligne par équipe. Laisse une ligne vide si l’équipe n’a pas joué ce match.</p>
        </header>

        {flash ? <Flash tone={flash.tone} text={flash.text} /> : null}

        <nav aria-label="Matchs" className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          {Array.from({ length: c.matchCount }, (_, i) => i + 1).map((n) => {
            const done = results.some((r) => r.matchNumber === n);
            return (
              <Link key={n} href={`/admin/tournois/${c.id}/resultats?match=${n}`} className="chip" data-active={n === match} aria-current={n === match ? "page" : undefined}>
                Match {n}
                {done ? " ✓" : ""}
              </Link>
            );
          })}
        </nav>

        {c.teams.length === 0 ? (
          <p className="neon-card-soft p-4 text-sm text-white/65">
            Pas encore d’équipes : <Link href={`/admin/tournois/${c.id}#equipes`} className="font-semibold text-amber-200 underline">génère-les d’abord</Link>.
          </p>
        ) : (
          <form key={match} action={saveMatchResults} className="grid gap-3">
            <input type="hidden" name="competitionId" value={c.id} />
            <input type="hidden" name="matchNumber" value={match} />
            {c.teams.map((team) => {
              const current = results.find((r) => r.teamId === team.id && r.matchNumber === match);
              const points = current ? computeMatchPoints(scoring, current).total : null;
              const field = (name: string) => `r_${team.id}_${name}`;
              return (
                <fieldset key={team.id} className="neon-card p-4">
                  <legend className="sr-only">{team.name}</legend>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-extrabold text-white">{team.name}</p>
                      <p className="truncate text-xs text-white/50">{team.members.map((m) => m.user.displayName).join(", ") || "Équipe vide"}</p>
                    </div>
                    {points !== null ? <span className="shrink-0 rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-black text-amber-200">{formatPoints(points)}</span> : null}
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {shown.map((key) => (
                      <label key={key} className="grid gap-1">
                        <span className="text-xs font-semibold text-white/60">{CRITERIA[key].short}</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={key === "placement" ? 1 : 0}
                          name={field(key)}
                          defaultValue={current ? (key === "placement" ? (current.placement ?? "") : current[key] || "") : ""}
                          placeholder={key === "placement" ? "—" : "0"}
                          className="w-full px-2 py-2 text-center text-sm font-bold"
                        />
                      </label>
                    ))}
                  </div>

                  {penalties.quit.enabled || penalties.latePhoto.enabled || penalties.rules.enabled || bonuses.custom.length > 0 || penalties.custom.length > 0 ? (
                    <div className="mt-3 grid gap-1 border-t border-white/[0.06] pt-2">
                      {penalties.quit.enabled ? (
                        <Switch name={field("quit")} value="on" defaultChecked={current?.quit} label={`Abandon de partie (${formatPoints(-penalties.quit.points)})`} />
                      ) : null}
                      {penalties.latePhoto.enabled ? (
                        <Switch name={field("latePhoto")} value="on" defaultChecked={current?.latePhoto} label={`Photos en retard (${formatPoints(-penalties.latePhoto.points)})`} />
                      ) : null}
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {penalties.rules.enabled ? (
                          <CountField name={field("ruleBreaks")} label="Infractions aux règles" value={current?.ruleBreaks} />
                        ) : null}
                        {bonuses.custom.map((b) => (
                          <CountField key={b.id} name={field(`b_${b.id}`)} label={`${b.label} (${formatPoints(b.points)})`} value={current?.extras.bonus[b.id]} />
                        ))}
                        {penalties.custom.map((p) => (
                          <CountField key={p.id} name={field(`p_${p.id}`)} label={`${p.label} (${formatPoints(-p.points)})`} value={current?.extras.penalty[p.id]} />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </fieldset>
              );
            })}

            <div className="sticky z-20" style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
              <button type="submit" className="neon-button neon-card-solid flex w-full items-center justify-center gap-2 px-4 py-3 font-bold">
                <Save className="h-4 w-4" /> Enregistrer le match {match}
              </button>
            </div>
          </form>
        )}

        <section className="neon-card p-4 md:p-6">
          <h2 className="text-lg font-extrabold text-white">Classement en direct</h2>
          <StandingsTable rows={standings} matchCount={c.matchCount} />
        </section>

        {c.status === "PUBLISHED" && c.results.length > 0 ? (
          <form action={setCompetitionStatus} className="neon-card-soft grid gap-2 p-4">
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="status" value="FINISHED" />
            <Switch name="notify" defaultChecked label="Prévenir les inscrits du classement final" />
            <button type="submit" className="neon-button-secondary px-4 py-2.5 font-bold">
              Tous les matchs sont saisis : terminer l’événement
            </button>
          </form>
        ) : null}
      </div>
    </SiteShell>
  );
}

function CountField({ name, label, value }: { name: string; label: string; value?: number }) {
  return (
    <label className="grid gap-1">
      <span className="line-clamp-2 text-xs font-semibold text-white/60">{label}</span>
      <input type="number" inputMode="numeric" min={0} max={1000} name={name} defaultValue={value || ""} placeholder="0" className="w-full px-2 py-2 text-center text-sm font-bold" />
    </label>
  );
}
