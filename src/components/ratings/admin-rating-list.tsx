"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteRating } from "@/server/ratings/actions";
import { Stars } from "@/components/ratings/stars";

export type AdminRatingRow = {
  id: string;
  stars: number;
  comment: string | null;
  updatedAt: string;
  raterName: string;
  raterUsername: string;
};

/** Avis détaillés d'un joueur, pour les admins seulement (avec suppression). */
export function AdminRatingList({ ratings }: { ratings: AdminRatingRow[] }) {
  const [rows, setRows] = useState(ratings);
  const [pending, startTransition] = useTransition();

  if (rows.length === 0) return <p className="neon-text-muted text-sm">Aucun avis pour l’instant.</p>;

  return (
    <ul className="grid gap-2">
      {rows.map((r) => (
        <li key={r.id} className="rounded-xl bg-white/[0.04] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Stars value={r.stars} size={13} />
              <span className="truncate text-xs font-semibold text-white/70">
                {r.raterName} <span className="text-white/40">@{r.raterUsername}</span>
              </span>
            </div>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!window.confirm("Supprimer cet avis ? La moyenne du joueur sera recalculée.")) return;
                startTransition(async () => {
                  const res = await deleteRating(r.id);
                  if (res.ok) setRows((list) => list.filter((x) => x.id !== r.id));
                });
              }}
              className="btn-ghost h-8 w-8 shrink-0 rounded-full p-0 text-white/45 hover:text-red-300"
              aria-label="Supprimer cet avis"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          {r.comment ? <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-white/85">{r.comment}</p> : null}
          <p className="mt-1 text-[11px] text-white/35">
            {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(r.updatedAt))}
          </p>
        </li>
      ))}
    </ul>
  );
}
