export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { requireAuth } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { db } from "@/lib/prisma";
import { rocketLeagueRankLabel } from "@/lib/ranks";
import { getBadgeColorClasses, getBadgeIcon } from "@/lib/badges";
import { getRatingBreakdown, getRatingSummaries } from "@/server/ratings/queries";
import { Avatar } from "@/components/feed/avatar";
import { Stars } from "@/components/ratings/stars";
import { RateForm } from "@/components/ratings/rate-form";
import { AdminRatingList } from "@/components/ratings/admin-rating-list";

/** Fiche d'un joueur : infos de jeu, note moyenne, et formulaire pour le noter. */
export default async function MemberPage({ params }: { params: Promise<{ username: string }> }) {
  const { username: rawUsername } = await params;
  const username = decodeURIComponent(rawUsername);
  const viewer = await requireAuth();
  if (!viewer) redirect(`/?callbackUrl=${encodeURIComponent(`/membres/${username}`)}`);

  const features = await getSiteFeatures();
  const member = await db.user.findUnique({
    where: { username },
    select: {
      id: true,
      displayName: true,
      username: true,
      role: true,
      isOnline: true,
      isChamaMember: true,
      status: true,
      registrationStatus: true,
      warzoneUsername: true,
      rocketLeagueRank: true,
      twitchUsername: true,
      createdAt: true,
      badges: { select: { badge: { select: { id: true, name: true, description: true, icon: true, color: true } } } },
    },
  });
  if (!member || member.registrationStatus !== "APPROVED") notFound();

  const isMe = member.id === viewer.id;
  const viewerIsAdmin = viewer.role === "ADMIN" || viewer.role === "SUPER_ADMIN";

  const [summaries, breakdown, myRating, adminRatings] = features.ratings
    ? await Promise.all([
        getRatingSummaries([member.id]),
        getRatingBreakdown(member.id),
        isMe
          ? Promise.resolve(null)
          : db.playerRating.findUnique({
              where: { raterId_ratedId: { raterId: viewer.id, ratedId: member.id } },
              select: { stars: true, comment: true },
            }),
        viewerIsAdmin
          ? db.playerRating.findMany({
              where: { ratedId: member.id },
              orderBy: { updatedAt: "desc" },
              take: 200,
              select: {
                id: true,
                stars: true,
                comment: true,
                updatedAt: true,
                rater: { select: { displayName: true, username: true } },
              },
            })
          : Promise.resolve(null),
      ])
    : [null, null, null, null];

  const summary = summaries?.get(member.id) ?? { average: 0, count: 0 };

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4">
        <Link href="/membres" className="btn-ghost h-9 w-fit gap-1.5 rounded-full px-3 text-sm">
          <ArrowLeft className="h-4 w-4" /> Membres
        </Link>

        <section className="neon-card p-5">
          <div className="flex items-center gap-4">
            <Avatar name={member.displayName} size={64} />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-extrabold text-white">{member.displayName}</h1>
              <p className="truncate text-sm text-white/50">@{member.username}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className={`inline-flex items-center gap-1 text-xs font-semibold ${member.isOnline ? "text-emerald-300" : "text-white/40"}`}>
                  <span className={`h-2 w-2 rounded-full ${member.isOnline ? "bg-emerald-400" : "bg-white/25"}`} />
                  {member.isOnline ? "En ligne" : "Hors ligne"}
                </span>
                {member.role !== "PLAYER" ? <span className="neon-badge">Admin</span> : null}
                {member.isChamaMember ? <span className="neon-badge">CHAMA</span> : null}
                {member.status === "BANNED" ? <span className="neon-badge text-red-300">Banni</span> : null}
              </div>
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-white/40">Pseudo Warzone</dt>
              <dd className="mt-0.5 truncate font-semibold text-white">{member.warzoneUsername || "—"}</dd>
            </div>
            <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-white/40">Rang Rocket League</dt>
              <dd className="mt-0.5 truncate font-semibold text-white">{rocketLeagueRankLabel(member.rocketLeagueRank)}</dd>
            </div>
            {member.twitchUsername ? (
              <div className="col-span-2 rounded-xl bg-white/[0.04] px-3 py-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-white/40">Twitch</dt>
                <dd className="mt-0.5 truncate font-semibold">
                  <a href={`https://twitch.tv/${member.twitchUsername}`} target="_blank" rel="noreferrer" className="accent-text hover:underline">
                    twitch.tv/{member.twitchUsername}
                  </a>
                </dd>
              </div>
            ) : null}
          </dl>

          {features.badges && member.badges.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {member.badges.map(({ badge }) => {
                const Icon = getBadgeIcon(badge.icon);
                return (
                  <span
                    key={badge.id}
                    title={badge.description}
                    className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getBadgeColorClasses(badge.color)}`}
                  >
                    <Icon className="h-3 w-3" />
                    {badge.name}
                  </span>
                );
              })}
            </div>
          ) : null}
        </section>

        {features.ratings && breakdown ? (
          <section className="neon-card p-5">
            <h2 className="text-base font-extrabold text-white">Avis des joueurs</h2>
            <div className="mt-3 flex items-center gap-5">
              <div className="text-center">
                <p className="text-4xl font-extrabold tabular-nums text-white">
                  {summary.count > 0 ? summary.average.toLocaleString("fr-FR", { minimumFractionDigits: 1 }) : "—"}
                </p>
                <Stars value={summary.average} size={14} className="mt-1" />
                <p className="mt-1 text-xs text-white/45">
                  {summary.count} avis
                </p>
              </div>
              <div className="grid flex-1 gap-1">
                {([5, 4, 3, 2, 1] as const).map((n) => {
                  const count = breakdown[n];
                  const pct = summary.count > 0 ? (count / summary.count) * 100 : 0;
                  return (
                    <div key={n} className="flex items-center gap-2 text-xs text-white/55">
                      <span className="w-2 tabular-nums">{n}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                        <span className="block h-full rounded-full bg-amber-400" style={{ width: `${pct}%` }} />
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ) : null}

        {features.ratings && !isMe && member.status === "ACTIVE" ? (
          <section className="neon-card p-5">
            <h2 className="text-base font-extrabold text-white">{myRating ? "Ta note" : `Noter ${member.displayName}`}</h2>
            <p className="neon-text-muted mt-1 text-sm">Ta note compte dans sa moyenne, visible par tous. Ton nom n’est jamais affiché aux joueurs.</p>
            <div className="mt-3">
              <RateForm
                ratedId={member.id}
                ratedName={member.displayName}
                initialStars={myRating?.stars ?? null}
                initialComment={myRating?.comment ?? null}
              />
            </div>
          </section>
        ) : null}

        {features.ratings && adminRatings ? (
          <section className="neon-card p-5">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
              <Lock className="h-4 w-4" /> Avis détaillés <span className="text-xs font-semibold text-white/40">(admins seulement)</span>
            </h2>
            <div className="mt-3">
              <AdminRatingList
                ratings={adminRatings.map((r) => ({
                  id: r.id,
                  stars: r.stars,
                  comment: r.comment,
                  updatedAt: r.updatedAt.toISOString(),
                  raterName: r.rater.displayName,
                  raterUsername: r.rater.username,
                }))}
              />
            </div>
          </section>
        ) : null}
      </div>
    </SiteShell>
  );
}
