import { CheckCircle2, Info, TriangleAlert } from "lucide-react";

/** Bandeau de confirmation / d'erreur en haut de page. */
export function Flash({ tone, text }: { tone: "success" | "error" | "info"; text: string }) {
  const styles =
    tone === "success"
      ? "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-200"
      : tone === "error"
        ? "border-rose-400/25 bg-rose-400/[0.08] text-rose-200"
        : "border-white/10 bg-white/[0.05] text-white/85";
  const Icon = tone === "success" ? CheckCircle2 : tone === "error" ? TriangleAlert : Info;

  return (
    <div className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium ${styles}`} role="status">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{text}</span>
    </div>
  );
}
