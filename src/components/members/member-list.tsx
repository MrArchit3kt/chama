"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Avatar } from "@/components/feed/avatar";
import { RatingPill } from "@/components/ratings/stars";

export type MemberRow = {
  id: string;
  name: string;
  username: string;
  isOnline: boolean;
  isAdmin: boolean;
  gameName: string | null;
  rating: { average: number; count: number } | null;
};

/** Liste des membres avec recherche instantanée (pseudo, nom, pseudo en jeu). */
export function MemberList({ members, showRatings }: { members: MemberRow[]; showRatings: boolean }) {
  const [query, setQuery] = useState("");
  const [onlineOnly, setOnlineOnly] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter(
      (m) =>
        (!onlineOnly || m.isOnline) &&
        (!q ||
          m.name.toLowerCase().includes(q) ||
          m.username.toLowerCase().includes(q) ||
          (m.gameName ?? "").toLowerCase().includes(q)),
    );
  }, [members, query, onlineOnly]);

  return (
    <div className="grid gap-3">
      <div className="flex gap-2">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un joueur"
            aria-label="Rechercher un joueur"
            className="h-11 w-full rounded-full border border-white/10 bg-white/[0.04] pl-9 pr-4 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/25"
          />
        </label>
        <button type="button" className="chip h-11 px-4 text-sm" data-active={onlineOnly} onClick={() => setOnlineOnly((v) => !v)}>
          En ligne
        </button>
      </div>

      {filtered.length === 0 ? (
        <p className="neon-text-muted px-1 text-sm">Aucun joueur ne correspond.</p>
      ) : (
        <ul className="neon-card divide-y divide-white/[0.06] overflow-hidden p-0">
          {filtered.map((m) => (
            <li key={m.id}>
              <Link href={`/membres/${encodeURIComponent(m.username)}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04]">
                <span className="relative">
                  <Avatar name={m.name} size={42} />
                  <span
                    className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[rgb(var(--surface))] ${m.isOnline ? "bg-emerald-400" : "bg-white/25"}`}
                    aria-label={m.isOnline ? "En ligne" : "Hors ligne"}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-white">{m.name}</span>
                    {m.isAdmin ? <span className="accent-text text-[10px] font-extrabold uppercase">admin</span> : null}
                  </span>
                  <span className="block truncate text-xs text-white/45">
                    @{m.username}
                    {m.gameName ? ` · ${m.gameName}` : ""}
                  </span>
                </span>
                {showRatings ? <RatingPill average={m.rating?.average ?? 0} count={m.rating?.count ?? 0} /> : null}
                <ChevronRight className="h-4 w-4 shrink-0 text-white/30" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
