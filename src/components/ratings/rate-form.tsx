"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { Lock, Star } from "lucide-react";
import { ratePlayer, removeMyRating, type RateState } from "@/server/ratings/actions";

const LABELS = ["", "Pas top", "Bof", "Correct", "Bon coéquipier", "Excellent !"];

/** Formulaire de note (1-5 étoiles + commentaire réservé aux admins). */
export function RateForm({
  ratedId,
  ratedName,
  initialStars,
  initialComment,
}: {
  ratedId: string;
  ratedName: string;
  initialStars: number | null;
  initialComment: string | null;
}) {
  const [state, formAction, pending] = useActionState<RateState, FormData>(ratePlayer, { status: "idle" });
  const [stars, setStars] = useState(initialStars ?? 0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState(initialComment ?? "");
  const [hasRating, setHasRating] = useState(initialStars !== null);
  const [removing, startRemove] = useTransition();
  const shown = hover || stars;

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!stars) return;
        const data = new FormData();
        data.set("ratedId", ratedId);
        data.set("stars", String(stars));
        data.set("comment", comment);
        startTransition(() => formAction(data));
        setHasRating(true);
      }}
    >
      <div>
        <div className="flex items-center gap-1" onMouseLeave={() => setHover(0)} role="radiogroup" aria-label={`Note pour ${ratedName}`}>
          {[1, 2, 3, 4, 5].map((i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={stars === i}
              aria-label={`${i} étoile${i > 1 ? "s" : ""}`}
              onMouseEnter={() => setHover(i)}
              onClick={() => setStars(i)}
              className="p-1 transition active:scale-90"
            >
              <Star className={`h-9 w-9 ${shown >= i ? "fill-amber-400 text-amber-400" : "text-white/25"}`} />
            </button>
          ))}
        </div>
        <p className="mt-1 h-5 text-sm font-semibold text-white/70">{LABELS[shown] ?? ""}</p>
      </div>

      <label className="grid gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-white/55">
          <Lock className="h-3.5 w-3.5" /> Commentaire (facultatif) — visible seulement par les admins
        </span>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="Comment ça s’est passé avec ce joueur ?"
          className="resize-none rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/25"
        />
      </label>

      {state.status !== "idle" ? (
        <p className={`text-sm ${state.status === "saved" ? "text-emerald-300" : "text-red-300"}`}>{state.message}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={!stars || pending} className="neon-button h-11 rounded-full px-5 text-sm disabled:opacity-40">
          {hasRating ? "Mettre à jour ma note" : "Envoyer ma note"}
        </button>
        {hasRating ? (
          <button
            type="button"
            disabled={removing}
            onClick={() =>
              startRemove(async () => {
                const res = await removeMyRating(ratedId);
                if (res.ok) {
                  setHasRating(false);
                  setStars(0);
                  setComment("");
                }
              })
            }
            className="btn-ghost h-11 rounded-full px-4 text-sm"
          >
            Retirer ma note
          </button>
        ) : null}
      </div>
    </form>
  );
}
