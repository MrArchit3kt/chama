import type { ReactNode } from "react";

// Classes écrites en toutes lettres : Tailwind ne génère que ce qu'il lit.
const TONES = {
  cyan: "text-cyan-300/75",
  pink: "text-pink-300/75",
  emerald: "text-emerald-300/75",
  amber: "text-amber-300/75",
} as const;

/** En-tête de page au format historique du site (carte néon, titre en dégradé). */
export function PageHeader({
  eyebrow,
  title,
  description,
  tone = "cyan",
  children,
}: {
  eyebrow: string;
  title: string;
  description?: ReactNode;
  tone?: keyof typeof TONES;
  children?: ReactNode;
}) {
  return (
    <div className="neon-card p-5 md:p-8">
      <p className={`text-sm font-semibold uppercase tracking-[0.18em] ${TONES[tone]}`}>{eyebrow}</p>
      <h1 className="neon-title neon-gradient-text mt-3 text-2xl font-black md:text-3xl">{title}</h1>
      {description ? <p className="neon-text-muted mt-3 max-w-3xl text-sm leading-6 md:text-base md:leading-7">{description}</p> : null}
      {children}
    </div>
  );
}
