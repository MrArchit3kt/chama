import type { StandingRow } from "@/lib/competition-scoring";

const MEDALS = ["🥇", "🥈", "🥉"];

/** Classement : rang, équipe, points par match, total (défile à l'horizontale sur mobile). */
export function StandingsTable({ rows, matchCount, highlightTeamId }: { rows: StandingRow[]; matchCount: number; highlightTeamId?: string | null }) {
  if (rows.length === 0) return <p className="mt-3 text-sm text-white/60">Le classement apparaîtra dès les premiers résultats.</p>;
  const anyBonus = rows.some((r) => r.consistencyBonus > 0);

  return (
    <div className="no-scrollbar -mx-1 mt-3 overflow-x-auto px-1">
      <table className="w-full min-w-max border-separate border-spacing-y-1.5 text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-[0.12em] text-white/45">
            <th className="px-2 font-semibold">#</th>
            <th className="px-2 font-semibold">Équipe</th>
            {matchCount > 1
              ? Array.from({ length: matchCount }, (_, i) => (
                  <th key={i} className="px-2 text-center font-semibold">
                    M{i + 1}
                  </th>
                ))
              : null}
            {anyBonus ? <th className="px-2 text-center font-semibold">Bonus</th> : null}
            <th className="px-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const mine = highlightTeamId === row.teamId;
            return (
              <tr key={row.teamId} className={mine ? "bg-amber-400/[0.12]" : "bg-white/[0.03]"}>
                <td className="rounded-l-xl px-2 py-2 font-black text-amber-200">{row.rank <= 3 ? MEDALS[row.rank - 1] : row.rank}</td>
                <td className="max-w-[11rem] truncate px-2 py-2 font-semibold text-white">
                  {row.name}
                  {mine ? <span className="ml-1.5 text-xs text-amber-200">(toi)</span> : null}
                </td>
                {matchCount > 1
                  ? row.matches.map((m, i) => (
                      <td key={i} className="px-2 py-2 text-center text-white/75">
                        {m === null ? "–" : m}
                      </td>
                    ))
                  : null}
                {anyBonus ? <td className="px-2 py-2 text-center text-emerald-200">{row.consistencyBonus ? `+${row.consistencyBonus}` : "–"}</td> : null}
                <td className="rounded-r-xl px-2 py-2 text-right font-black text-white">{row.total}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
