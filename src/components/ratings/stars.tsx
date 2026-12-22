import { Star } from "lucide-react";

/** Étoiles en lecture seule (moyenne arrondie à la demi-étoile). */
export function Stars({ value, size = 14, className = "" }: { value: number; size?: number; className?: string }) {
  const rounded = Math.round(value * 2) / 2;
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} aria-label={`${value.toLocaleString("fr-FR")} sur 5`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = rounded >= i ? 1 : rounded >= i - 0.5 ? 0.5 : 0;
        return (
          <span key={i} className="relative inline-block" style={{ width: size, height: size }}>
            <Star className="absolute inset-0 text-white/20" style={{ width: size, height: size }} />
            {fill > 0 ? (
              <span className="absolute inset-0 overflow-hidden" style={{ width: fill === 1 ? size : size / 2 }}>
                <Star className="fill-amber-400 text-amber-400" style={{ width: size, height: size }} />
              </span>
            ) : null}
          </span>
        );
      })}
    </span>
  );
}

/** "★ 4,3 (12)" compact pour les listes ; "Pas encore noté" sinon. */
export function RatingPill({ average, count }: { average: number; count: number }) {
  if (count === 0) return <span className="text-[11px] text-white/35">Pas encore noté</span>;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-bold text-white">
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
      {average.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
      <span className="font-medium text-white/45">({count})</span>
    </span>
  );
}
