export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { requireAuth } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { db } from "@/lib/prisma";
import { getRatingSummaries } from "@/server/ratings/queries";
import { MemberList } from "@/components/members/member-list";

export default async function MembresPage() {
  const sessionUser = await requireAuth();
  if (!sessionUser) redirect("/?callbackUrl=/membres");

  const features = await getSiteFeatures();
  const [members, ratings] = await Promise.all([
    db.user.findMany({
      where: { status: "ACTIVE", registrationStatus: "APPROVED" },
      select: { id: true, displayName: true, username: true, role: true, isOnline: true, warzoneUsername: true },
      orderBy: [{ isOnline: "desc" }, { displayName: "asc" }],
    }),
    features.ratings ? getRatingSummaries() : Promise.resolve(new Map()),
  ]);

  const onlineCount = members.filter((m) => m.isOnline).length;

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4">
        <PageHeader
          eyebrow="Communauté"
          title="Membres"
          description={features.ratings ? "Touche un joueur pour voir sa fiche et lui laisser une note." : "Tous les membres actifs de CHAMA."}
        >
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="neon-badge">{members.length} membre{members.length > 1 ? "s" : ""}</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {onlineCount} en ligne
            </span>
          </div>
        </PageHeader>

        <MemberList
          showRatings={features.ratings}
          members={members.map((m) => ({
            id: m.id,
            name: m.displayName,
            username: m.username,
            isOnline: m.isOnline,
            isAdmin: m.role === "ADMIN" || m.role === "SUPER_ADMIN",
            gameName: m.warzoneUsername,
            rating: ratings.get(m.id) ?? null,
          }))}
        />
      </div>
    </SiteShell>
  );
}
