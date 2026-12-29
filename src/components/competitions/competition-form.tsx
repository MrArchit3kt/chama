"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { saveCompetition, type SaveCompetitionState } from "@/server/competitions/admin-actions";
import { type CompetitionFormValues } from "@/lib/competition-config";
import {
  CRITERIA,
  CRITERION_KEYS,
  describeScoring,
  type CompetitionScoring,
  type Criterion,
  type CriterionKey,
  type CustomRule,
} from "@/lib/competition-scoring";
import {
  WEEKDAY_ORDER,
  WEEKDAY_SHORT,
  formatYmd,
  isHm,
  isYmd,
  nextDateForWeekday,
  parisLocalInputToUtc,
  parisToUtc,
  utcToParisLocalInput,
  weekdayOfYmd,
} from "@/lib/competition-dates";
import { teamSizeLabel } from "@/lib/competition-teams";
import { ScoringSummary } from "@/components/competitions/ui";

type Props = {
  initial: CompetitionFormValues;
  competitionId?: string;
  initialTemplateName?: string;
  submitLabel: string;
};

/* ===========================
   Petits champs
   =========================== */

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="chip" data-active={active} aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  );
}

function OnOff({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition focus-visible:ring-2 focus-visible:ring-white/50 ${on ? "bg-[var(--accent)]" : "bg-white/15"}`}
    >
      <span className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition ${on ? "translate-x-5" : ""}`} />
    </button>
  );
}

/**
 * Champ numérique tolérant à la saisie (« - » en cours de frappe, champ
 * vidé) : n'envoie une valeur que lorsqu'elle est lisible.
 */
function NumField({
  value,
  onChange,
  min = 0,
  max = 10_000_000,
  nullable = false,
  negative = false,
  label,
  placeholder,
  className = "w-20",
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  nullable?: boolean;
  negative?: boolean;
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    const shown = text === "" || text === "-" ? null : Number(text);
    if (shown !== value) setText(value === null ? "" : String(value));
  }
  const lower = negative ? -Math.abs(max) : min;

  return (
    <input
      type="text"
      inputMode={negative ? "text" : "numeric"}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      className={`${className} ${/(^|\s)px-/.test(className) ? "" : "px-3"} py-2 text-center text-sm font-semibold`}
      onChange={(e) => {
        const t = e.target.value.replace(negative ? /[^0-9-]/g : /[^0-9]/g, "").replace(/(?!^)-/g, "");
        setText(t);
        if (t === "" || t === "-") {
          if (nullable && t === "") onChange(null);
          return;
        }
        const n = Math.min(max, Math.max(lower, parseInt(t, 10)));
        if (Number.isFinite(n)) onChange(n);
      }}
      onBlur={() => setText(value === null ? "" : String(value))}
    />
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
      <span className="text-sm font-semibold text-white">{label}</span>
      {children}
      {hint ? <span className="text-xs leading-5 text-white/50">{hint}</span> : null}
    </label>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="neon-card p-4 md:p-6">
      <h2 className="text-lg font-extrabold text-white">{title}</h2>
      {description ? <p className="neon-text-muted mt-1 text-sm leading-6">{description}</p> : null}
      <div className="mt-4 grid gap-4">{children}</div>
    </section>
  );
}

function RuleRow({ title, hint, on, onToggle, children }: { title: string; hint?: string; on: boolean; onToggle: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className={`rounded-2xl border p-3 transition ${on ? "border-[rgba(var(--theme-1-rgb),0.28)] bg-white/[0.03]" : "border-white/[0.07]"}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <p className={`text-sm font-bold ${on ? "text-white" : "text-white/60"}`}>{title}</p>
          {hint ? <p className="mt-0.5 text-xs leading-5 text-white/45">{hint}</p> : null}
        </div>
        <OnOff on={on} onChange={onToggle} label={`${title} : ${on ? "activé" : "désactivé"}`} />
      </div>
      {on && children ? <div className="mt-3 grid gap-3">{children}</div> : null}
    </div>
  );
}

function Inline({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">{children}</div>;
}

const newId = () => Math.random().toString(36).slice(2, 10);

/* ===========================
   Formulaire
   =========================== */

export function CompetitionForm({ initial, competitionId, initialTemplateName, submitLabel }: Props) {
  const [values, setValues] = useState<CompetitionFormValues>(initial);
  const [saveTemplate, setSaveTemplate] = useState(Boolean(initialTemplateName));
  const [templateName, setTemplateName] = useState(initialTemplateName ?? "");
  const [state, formAction, pending] = useActionState<SaveCompetitionState, FormData>(saveCompetition, { status: "idle" });

  const set = <K extends keyof CompetitionFormValues>(key: K, value: CompetitionFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));
  const setScoring = (fn: (s: CompetitionScoring) => CompetitionScoring) => setValues((v) => ({ ...v, scoring: fn(v.scoring) }));
  const setCriterion = (key: CriterionKey, patch: Partial<Criterion>) =>
    setScoring((s) => ({ ...s, criteria: { ...s.criteria, [key]: { ...s.criteria[key], ...patch } } }));

  /** Change la date / l'heure de début en gardant les mêmes écarts pour les inscriptions. */
  const moveSchedule = (date: string, startTime: string) =>
    setValues((v) => {
      const next = { ...v, date, startTime, weekday: isYmd(date) ? weekdayOfYmd(date) : v.weekday };
      const before = isYmd(v.date) && isHm(v.startTime) ? parisToUtc(v.date, v.startTime) : null;
      const after = isYmd(date) && isHm(startTime) ? parisToUtc(date, startTime) : null;
      if (before && after) {
        const delta = after.getTime() - before.getTime();
        const shift = (input: string) => {
          const at = input ? parisLocalInputToUtc(input) : null;
          return at ? utcToParisLocalInput(new Date(at.getTime() + delta)) : input;
        };
        next.registrationOpensAt = shift(v.registrationOpensAt);
        next.registrationClosesAt = shift(v.registrationClosesAt);
      }
      return next;
    });

  const closeBefore = (minutes: number | null) => {
    if (minutes === null) return set("registrationClosesAt", "");
    const start = isYmd(values.date) && isHm(values.startTime) ? parisToUtc(values.date, values.startTime) : null;
    if (start) set("registrationClosesAt", utcToParisLocalInput(new Date(start.getTime() - minutes * 60_000)));
  };
  const closesMinutesBefore = (() => {
    const start = isYmd(values.date) && isHm(values.startTime) ? parisToUtc(values.date, values.startTime) : null;
    const closes = values.registrationClosesAt ? parisLocalInputToUtc(values.registrationClosesAt) : null;
    if (!start) return undefined;
    if (!closes) return null;
    return Math.round((start.getTime() - closes.getTime()) / 60_000);
  })();

  const summary = describeScoring(values.scoring);
  const { bonuses, penalties } = values.scoring;

  return (
    <form action={formAction} className="grid gap-4 pb-28">
      {competitionId ? <input type="hidden" name="id" value={competitionId} /> : null}
      <input type="hidden" name="payload" value={JSON.stringify(values)} />
      {saveTemplate ? <input type="hidden" name="saveTemplate" value="1" /> : null}
      <input type="hidden" name="templateName" value={templateName} />

      {/* 1. Événement */}
      <Section title="1. L’événement">
        <div className="flex flex-wrap gap-2">
          <Chip active={values.kind === "FRIENDLY"} onClick={() => set("kind", "FRIENDLY")}>
            🎮 Match amical
          </Chip>
          <Chip active={values.kind === "TOURNAMENT"} onClick={() => set("kind", "TOURNAMENT")}>
            🏆 Tournoi
          </Chip>
        </div>
        <Field label="Nom de l’événement">
          <input
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={80}
            required
            placeholder="Ex. Tournoi du vendredi"
            className="w-full px-4 py-3"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Jeu">
            <input value={values.game} onChange={(e) => set("game", e.target.value)} maxLength={40} placeholder="Facultatif" className="w-full px-4 py-3" />
          </Field>
          <Field label="Nombre de matchs">
            <NumField label="Nombre de matchs" value={values.matchCount} min={1} max={20} onChange={(n) => set("matchCount", n ?? 1)} className="w-full" />
          </Field>
        </div>
        <Field label="Nombre maximum de participants" hint="En joueurs. Laisse vide pour ne pas limiter.">
          <NumField
            label="Nombre maximum de participants"
            value={values.maxParticipants}
            nullable
            min={1}
            max={500}
            placeholder="Illimité"
            onChange={(n) => set("maxParticipants", n)}
            className="w-full"
          />
        </Field>
        <Field label="Description" hint="Présentation affichée en haut de la fiche.">
          <textarea value={values.description} onChange={(e) => set("description", e.target.value)} maxLength={3000} rows={3} className="w-full px-4 py-3" />
        </Field>
        <Field label="Règles particulières" hint="Une règle par ligne : elles s’affichent telles quelles sur la fiche.">
          <textarea value={values.rules} onChange={(e) => set("rules", e.target.value)} maxLength={5000} rows={5} className="w-full px-4 py-3" />
        </Field>
      </Section>

      {/* 2. Équipes */}
      <Section title="2. Les équipes">
        <div>
          <p className="mb-2 text-sm font-semibold text-white">Taille des équipes</p>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4].map((size) => (
              <Chip key={size} active={values.teamSize === size} onClick={() => set("teamSize", size)}>
                {teamSizeLabel(size)}
              </Chip>
            ))}
          </div>
        </div>
        {values.teamSize > 1 ? (
          <div>
            <p className="mb-2 text-sm font-semibold text-white">Composition</p>
            <div className="flex flex-wrap gap-2">
              <Chip active={values.teamFormation === "RANDOM"} onClick={() => set("teamFormation", "RANDOM")}>
                🎲 Aléatoires
              </Chip>
              <Chip active={values.teamFormation === "FREE"} onClick={() => set("teamFormation", "FREE")}>
                🤝 Constituées librement
              </Chip>
            </div>
            <p className="mt-2 text-xs leading-5 text-white/55">
              {values.teamFormation === "RANDOM"
                ? "Chacun s’inscrit seul ; tu tires les équipes au sort quand les inscriptions sont closes."
                : "Les joueurs créent ou rejoignent une équipe. Ceux inscrits seuls complètent les équipes au tirage."}{" "}
              Tu pourras toujours modifier les équipes à la main.
            </p>
          </div>
        ) : (
          <p className="text-xs leading-5 text-white/55">Solo : chaque joueur joue pour lui, une « équipe » par joueur.</p>
        )}
      </Section>

      {/* 3. Barème */}
      <Section title="3. Système de points" description="Active les critères qui comptent et règle leur valeur ou leur barème.">
        {CRITERION_KEYS.map((key) => {
          const meta = CRITERIA[key];
          const c = values.scoring.criteria[key];
          const mode = meta.tiersOnly ? "tiers" : c.mode;
          return (
            <RuleRow key={key} title={meta.label} hint={meta.hint} on={c.enabled} onToggle={(on) => setCriterion(key, { enabled: on })}>
              {!meta.tiersOnly ? (
                <div className="flex flex-wrap gap-2">
                  <Chip active={mode === "unit"} onClick={() => setCriterion(key, { mode: "unit" })}>
                    Par unité
                  </Chip>
                  <Chip
                    active={mode === "tiers"}
                    onClick={() =>
                      setCriterion(key, {
                        mode: "tiers",
                        tiers: c.tiers.length > 0 ? c.tiers : [{ min: 0, max: null, points: 1 }],
                      })
                    }
                  >
                    Par tranches
                  </Chip>
                </div>
              ) : null}
              {mode === "unit" ? (
                <Inline>
                  <NumField label={`Points pour ${meta.label}`} value={c.points} negative onChange={(n) => setCriterion(key, { points: n ?? 0 })} className="w-16" />
                  <span>pt{Math.abs(c.points) > 1 ? "s" : ""} par</span>
                  {c.per > 1 || key === "damage" || key === "score" ? (
                    <NumField label={`Tranche pour ${meta.label}`} value={c.per} min={1} onChange={(n) => setCriterion(key, { per: n ?? 1 })} className="w-20" />
                  ) : null}
                  <span>{c.per > 1 ? meta.units : meta.unit}</span>
                  {c.per === 1 && key !== "damage" && key !== "score" ? (
                    <button type="button" onClick={() => setCriterion(key, { per: 2 })} className="text-xs text-white/45 underline">
                      par tranche
                    </button>
                  ) : null}
                </Inline>
              ) : (
                <TierEditor criterion={key} tiers={c.tiers} onChange={(tiers) => setCriterion(key, { tiers })} />
              )}
            </RuleRow>
          );
        })}
      </Section>

      {/* 4. Bonus */}
      <Section title="4. Bonus">
        <RuleRow
          title="Bonus de classement"
          hint="À chaque match terminé dans le TOP choisi."
          on={bonuses.placement.enabled}
          onToggle={(on) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, placement: { ...s.bonuses.placement, enabled: on } } }))}
        >
          <Inline>
            <span>+</span>
            <NumField label="Points du bonus de classement" value={bonuses.placement.points} onChange={(n) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, placement: { ...s.bonuses.placement, points: n ?? 0 } } }))} />
            <span>pts si TOP</span>
            <NumField label="TOP requis" value={bonuses.placement.maxPlacement} min={1} max={500} onChange={(n) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, placement: { ...s.bonuses.placement, maxPlacement: n ?? 1 } } }))} className="w-16" />
            <span>ou mieux</span>
          </Inline>
        </RuleRow>
        <RuleRow
          title="TOP identiques sur plusieurs matchs"
          hint="Récompense la régularité, une seule fois sur l’événement."
          on={bonuses.consistency.enabled}
          onToggle={(on) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, consistency: { ...s.bonuses.consistency, enabled: on } } }))}
        >
          <Inline>
            <span>+</span>
            <NumField label="Points du bonus de régularité" value={bonuses.consistency.points} onChange={(n) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, consistency: { ...s.bonuses.consistency, points: n ?? 0 } } }))} />
            <span>pts si TOP</span>
            <NumField label="TOP de régularité" value={bonuses.consistency.maxPlacement} min={1} max={500} onChange={(n) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, consistency: { ...s.bonuses.consistency, maxPlacement: n ?? 1 } } }))} className="w-16" />
            <span>ou mieux sur</span>
            <NumField label="Nombre de matchs" value={bonuses.consistency.matches} min={2} max={50} onChange={(n) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, consistency: { ...s.bonuses.consistency, matches: n ?? 2 } } }))} className="w-16" />
            <span>matchs</span>
          </Inline>
        </RuleRow>
        <RuleRow
          title="Zéro élimination (mode survivant)"
          hint="Pour une équipe qui finit un match sans aucun kill."
          on={bonuses.survivor.enabled}
          onToggle={(on) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, survivor: { ...s.bonuses.survivor, enabled: on } } }))}
        >
          <Inline>
            <span>+</span>
            <NumField label="Points du mode survivant" value={bonuses.survivor.points} onChange={(n) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, survivor: { ...s.bonuses.survivor, points: n ?? 0 } } }))} />
            <span>pts, si TOP</span>
            <NumField
              label="TOP requis pour le mode survivant"
              value={bonuses.survivor.maxPlacement}
              nullable
              min={1}
              max={500}
              placeholder="tous"
              onChange={(n) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, survivor: { ...s.bonuses.survivor, maxPlacement: n } } }))}
              className="w-20"
            />
            <span>ou mieux (vide = peu importe)</span>
          </Inline>
        </RuleRow>
        <CustomRules
          kind="bonus"
          rules={bonuses.custom}
          onChange={(custom) => setScoring((s) => ({ ...s, bonuses: { ...s.bonuses, custom } }))}
        />
      </Section>

      {/* 5. Pénalités */}
      <Section title="5. Pénalités" description="Les pénalités se retirent du total. Tu les coches au moment de saisir les résultats.">
        <RuleRow
          title="Nombre de morts"
          hint="Au-delà d’un seuil, chaque mort coûte des points."
          on={penalties.deaths.enabled}
          onToggle={(on) => setScoring((s) => ({ ...s, penalties: { ...s.penalties, deaths: { ...s.penalties.deaths, enabled: on } } }))}
        >
          <Inline>
            <span>−</span>
            <NumField label="Points retirés par mort" value={penalties.deaths.points} onChange={(n) => setScoring((s) => ({ ...s, penalties: { ...s.penalties, deaths: { ...s.penalties.deaths, points: n ?? 0 } } }))} />
            <span>pt(s) par mort au-delà de</span>
            <NumField label="Seuil de morts" value={penalties.deaths.threshold} max={100000} onChange={(n) => setScoring((s) => ({ ...s, penalties: { ...s.penalties, deaths: { ...s.penalties.deaths, threshold: n ?? 0 } } }))} className="w-16" />
          </Inline>
        </RuleRow>
        {(
          [
            ["quit", "Abandon de partie", "L’équipe quitte avant la fin."],
            ["latePhoto", "Retard dans la transmission des photos", "Les captures du résultat arrivent en retard."],
            ["rules", "Non-respect des règles", "Par infraction constatée."],
          ] as const
        ).map(([key, title, hint]) => (
          <RuleRow
            key={key}
            title={title}
            hint={hint}
            on={penalties[key].enabled}
            onToggle={(on) => setScoring((s) => ({ ...s, penalties: { ...s.penalties, [key]: { ...s.penalties[key], enabled: on } } }))}
          >
            <Inline>
              <span>−</span>
              <NumField label={`Points retirés : ${title}`} value={penalties[key].points} onChange={(n) => setScoring((s) => ({ ...s, penalties: { ...s.penalties, [key]: { ...s.penalties[key], points: n ?? 0 } } }))} />
              <span>pts{key === "rules" ? " par infraction" : ""}</span>
            </Inline>
          </RuleRow>
        ))}
        <CustomRules
          kind="penalty"
          rules={penalties.custom}
          onChange={(custom) => setScoring((s) => ({ ...s, penalties: { ...s.penalties, custom } }))}
        />
      </Section>

      <section className="neon-card-soft p-4 md:p-5">
        <p className="eyebrow">Ce que verront les joueurs</p>
        <ScoringSummary summary={summary} />
      </section>

      {/* 6. Dates */}
      <Section title="6. Dates et horaires">
        <div>
          <p className="mb-2 text-sm font-semibold text-white">Jour de la semaine</p>
          <div className="grid grid-cols-7 gap-1.5">
            {WEEKDAY_ORDER.map((wd) => {
              const active = values.weekday === wd;
              return (
                <button
                  key={wd}
                  type="button"
                  aria-pressed={active}
                  onClick={() => moveSchedule(nextDateForWeekday(wd, new Date(), values.startTime), values.startTime)}
                  className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                    active ? "border-[rgba(var(--theme-2-rgb),0.5)] bg-[rgba(var(--theme-1-rgb),0.2)] text-white" : "border-white/10 bg-white/[0.03] text-white/70"
                  }`}
                >
                  {WEEKDAY_SHORT[wd]}
                </button>
              );
            })}
          </div>
          {isYmd(values.date) ? <p className="mt-2 text-sm text-white/70">Prochaine date : <strong className="text-white">{formatYmd(values.date)}</strong></p> : null}
        </div>
        <Field label="Date">
          <input type="date" value={values.date} onChange={(e) => moveSchedule(e.target.value, values.startTime)} required className="w-full min-w-0 px-3 py-2.5 text-sm" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Début">
            <input type="time" value={values.startTime} onChange={(e) => moveSchedule(values.date, e.target.value)} required className="w-full min-w-0 px-3 py-2.5 text-sm" />
          </Field>
          <Field label="Fin prévue">
            <input type="time" value={values.endTime} onChange={(e) => set("endTime", e.target.value)} className="w-full min-w-0 px-3 py-2.5 text-sm" />
          </Field>
        </div>

        <div className="grid gap-2">
          <p className="text-sm font-semibold text-white">Ouverture des inscriptions</p>
          <div className="flex flex-wrap gap-2">
            <Chip active={values.registrationOpensAt === ""} onClick={() => set("registrationOpensAt", "")}>
              Dès la publication
            </Chip>
            <Chip
              active={values.registrationOpensAt !== ""}
              onClick={() => values.registrationOpensAt === "" && set("registrationOpensAt", utcToParisLocalInput(new Date(Date.now() + 3_600_000)).slice(0, 14) + "00")}
            >
              À une date précise
            </Chip>
          </div>
          {values.registrationOpensAt !== "" ? (
            <input
              type="datetime-local"
              aria-label="Ouverture des inscriptions"
              value={values.registrationOpensAt}
              onChange={(e) => set("registrationOpensAt", e.target.value)}
              className="w-full min-w-0 px-3 py-2.5 text-sm"
            />
          ) : null}
        </div>

        <div className="grid gap-2">
          <p className="text-sm font-semibold text-white">Clôture des inscriptions</p>
          <p className="-mt-1 text-xs leading-5 text-white/50">C’est aussi la date butoir pour se désinscrire.</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                [null, "Au début du match"],
                [15, "15 min avant"],
                [30, "30 min avant"],
                [60, "1 h avant"],
                [24 * 60, "La veille"],
              ] as const
            ).map(([minutes, label]) => (
              <Chip key={label} active={closesMinutesBefore === minutes} onClick={() => closeBefore(minutes)}>
                {label}
              </Chip>
            ))}
          </div>
          <input
            type="datetime-local"
            aria-label="Clôture des inscriptions"
            value={values.registrationClosesAt}
            onChange={(e) => set("registrationClosesAt", e.target.value)}
            className="w-full min-w-0 px-3 py-2.5 text-sm"
          />
        </div>
      </Section>

      {/* 7. Modèle */}
      <Section title="7. Modèle réutilisable">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div>
            <p className="text-sm font-bold text-white">Enregistrer aussi comme modèle</p>
            <p className="mt-0.5 text-xs leading-5 text-white/50">
              Garde tous les réglages (barème, équipes, jour, horaires) pour recréer cet événement en deux clics.
            </p>
          </div>
          <OnOff
            on={saveTemplate}
            label="Enregistrer comme modèle"
            onChange={(on) => {
              setSaveTemplate(on);
              if (on && !templateName) setTemplateName(values.name);
            }}
          />
        </div>
        {saveTemplate ? (
          <Field label="Nom du modèle" hint="Un modèle du même nom est remplacé.">
            <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} maxLength={60} className="w-full px-4 py-3" placeholder="Ex. Tournoi du vendredi (4×4)" />
          </Field>
        ) : null}
      </Section>

      <div className="sticky z-20" style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <div className="neon-card grid gap-2 p-3" style={{ background: "rgb(16 13 7)" }}>
          {state.status === "error" ? (
            <p key={state.at} role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-200">
              {state.message}
            </p>
          ) : null}
          <button type="submit" disabled={pending} className="neon-button flex w-full items-center justify-center gap-2 px-4 py-3 font-bold disabled:opacity-60">
            <Save className="h-4 w-4" />
            {pending ? "Enregistrement…" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}

function TierEditor({ criterion, tiers, onChange }: { criterion: CriterionKey; tiers: CompetitionScoring["criteria"]["kills"]["tiers"]; onChange: (t: typeof tiers) => void }) {
  const isPlacement = criterion === "placement";
  const update = (i: number, patch: Partial<(typeof tiers)[number]>) => onChange(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const add = () => {
    const last = tiers[tiers.length - 1];
    const start = last ? (last.max ?? last.min) + 1 : isPlacement ? 1 : 0;
    onChange([...tiers.map((t, j) => (j === tiers.length - 1 && t.max === null ? { ...t, max: t.min } : t)), { min: start, max: isPlacement ? start : null, points: 0 }]);
  };

  return (
    <div className="grid gap-2">
      {tiers.length === 0 ? <p className="text-xs text-white/50">Aucune tranche : ajoute-en une.</p> : null}
      {tiers.map((tier, i) => (
        <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-white/75">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-7 text-xs font-semibold text-white/55">{isPlacement ? "TOP" : "De"}</span>
            <NumField label="Début de la tranche" value={tier.min} min={isPlacement ? 1 : 0} onChange={(n) => update(i, { min: n ?? 0 })} className={isPlacement ? "w-12 px-1" : "w-[4.5rem] px-1"} />
            <span className="text-xs text-white/55">à</span>
            <NumField label="Fin de la tranche" value={tier.max} nullable placeholder="+" onChange={(n) => update(i, { max: n })} className={isPlacement ? "w-12 px-1" : "w-[4.5rem] px-1"} />
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="text-white/40">→</span>
            <NumField label="Points de la tranche" value={tier.points} negative onChange={(n) => update(i, { points: n ?? 0 })} className="w-14 px-1" />
            <span className="text-xs text-white/55">pts</span>
            <button type="button" onClick={() => onChange(tiers.filter((_, j) => j !== i))} className="btn-ghost p-1.5 text-white/45 hover:text-rose-300" aria-label="Supprimer la tranche">
              <Trash2 className="h-4 w-4" />
            </button>
          </span>
        </div>
      ))}
      <button type="button" onClick={add} disabled={tiers.length >= 30} className="neon-button-secondary flex w-fit items-center gap-1.5 px-3 py-2 text-sm">
        <Plus className="h-4 w-4" /> Ajouter une tranche
      </button>
    </div>
  );
}

function CustomRules({ kind, rules, onChange }: { kind: "bonus" | "penalty"; rules: CustomRule[]; onChange: (r: CustomRule[]) => void }) {
  const update = (i: number, patch: Partial<CustomRule>) => onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="grid gap-2 rounded-2xl border border-dashed border-white/10 p-3">
      <p className="text-sm font-bold text-white">{kind === "bonus" ? "Bonus supplémentaires" : "Pénalités supplémentaires"}</p>
      <p className="-mt-1 text-xs leading-5 text-white/50">
        {kind === "bonus" ? "Ex. MVP du match, défi réussi…" : "Ex. AFK, mauvais comportement…"} Tu indiques combien de fois à la saisie des résultats.
      </p>
      {rules.map((rule, i) => (
        <div key={rule.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
          <input value={rule.label} onChange={(e) => update(i, { label: e.target.value })} maxLength={60} placeholder="Nom" aria-label="Nom" className="w-full px-3 py-2 text-sm" />
          <div className="flex items-center gap-1 text-sm text-white/70">
            <span>{kind === "bonus" ? "+" : "−"}</span>
            <NumField label="Points" value={rule.points} onChange={(n) => update(i, { points: n ?? 0 })} className="w-16" />
          </div>
          <button type="button" onClick={() => onChange(rules.filter((_, j) => j !== i))} className="btn-ghost p-2 text-white/50 hover:text-rose-300" aria-label="Supprimer">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={rules.length >= 10}
        onClick={() => onChange([...rules, { id: newId(), label: "", points: 5 }])}
        className="neon-button-secondary flex w-fit items-center gap-1.5 px-3 py-2 text-sm"
      >
        <Plus className="h-4 w-4" /> {kind === "bonus" ? "Créer un bonus" : "Créer une pénalité"}
      </button>
    </div>
  );
}
