import type { ReactNode } from "react";
import { KIND_LABELS, STATUS_LABELS } from "@/lib/competition-config";
import type { describeScoring } from "@/lib/competition-scoring";

/** Interrupteur (case à cocher stylée) pour les formulaires envoyés au serveur. */
export function Switch({
  name,
  label,
  hint,
  defaultChecked,
  value = "1",
}: {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  defaultChecked?: boolean;
  value?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-2xl px-1 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-white">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs leading-5 text-white/50">{hint}</span> : null}
      </span>
      <input name={name} type="checkbox" value={value} defaultChecked={defaultChecked} className="peer sr-only" />
      <span
        aria-hidden="true"
        className="relative h-7 w-12 shrink-0 rounded-full bg-white/15 transition peer-checked:bg-[var(--accent)] peer-focus-visible:ring-2 peer-focus-visible:ring-white/50 after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5"
      />
    </label>
  );
}

const STATUS_STYLES = {
  DRAFT: "border-white/15 bg-white/[0.06] text-white/70",
  PUBLISHED: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  FINISHED: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  CANCELLED: "border-rose-400/30 bg-rose-400/10 text-rose-200",
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS_LABELS }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function KindBadge({ kind }: { kind: keyof typeof KIND_LABELS }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
        kind === "TOURNAMENT" ? "border-amber-300/30 bg-amber-300/10 text-amber-200" : "border-cyan-300/30 bg-cyan-300/10 text-cyan-200"
      }`}
    >
      {kind === "TOURNAMENT" ? "🏆 " : "🎮 "}
      {KIND_LABELS[kind]}
    </span>
  );
}

export function Card({ id, title, description, children, actions }: { id?: string; title: string; description?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section id={id} className="neon-card scroll-mt-24 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold text-white">{title}</h2>
          {description ? <p className="neon-text-muted mt-1 text-sm leading-6">{description}</p> : null}
        </div>
        {actions}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-3 py-2 text-sm">
      <dt className="text-white/55">{label}</dt>
      <dd className="font-semibold text-white">{children}</dd>
    </div>
  );
}

/** Barème en clair (fiche joueur, formulaire admin). */
export function ScoringSummary({ summary }: { summary: ReturnType<typeof describeScoring> }) {
  const groups = [
    { title: "Points", items: summary.criteria, tone: "text-white" },
    { title: "Bonus", items: summary.bonuses, tone: "text-emerald-200" },
    { title: "Pénalités", items: summary.penalties, tone: "text-rose-200" },
  ].filter((g) => g.items.length > 0);
  if (groups.length === 0) return <p className="mt-2 text-sm text-white/60">Aucun critère activé.</p>;
  return (
    <div className="mt-3 grid gap-3">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">{g.title}</p>
          <ul className="mt-1.5 grid gap-1.5">
            {g.items.map((item, i) => (
              <li key={`${item.label}-${i}`} className="text-sm leading-6">
                <span className={`font-semibold ${g.tone}`}>{item.label}</span>
                <span className="text-white/65"> · {item.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
