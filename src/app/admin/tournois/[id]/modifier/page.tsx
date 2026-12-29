export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { Flash } from "@/components/ui/flash";
import { CompetitionForm } from "@/components/competitions/competition-form";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { db } from "@/lib/prisma";
import { formValuesFromCompetition } from "@/lib/competition-config";

export default async function EditCompetitionPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin("competitions");
  if (!admin) redirect("/");
  const { id } = await params;
  if (!hasAdminPermission(admin.role, admin.adminPermissions, "competitions.manage")) redirect(`/admin/tournois/${id}?error=forbidden`);

  const c = await db.competition.findUnique({
    where: { id },
    include: { _count: { select: { registrations: true, results: true } }, template: { select: { name: true } } },
  });
  if (!c) notFound();

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4">
        <Link href={`/admin/tournois/${id}`} className="btn-ghost inline-flex w-fit items-center gap-1.5 px-2 py-1 text-sm text-white/70">
          <ArrowLeft className="h-4 w-4" /> {c.name}
        </Link>
        <PageHeader eyebrow="Modifier" title={c.name} tone="amber" />
        {c._count.registrations > 0 ? (
          <Flash
            tone="info"
            text={`${c._count.registrations} joueur${c._count.registrations > 1 ? "s sont déjà inscrits" : " est déjà inscrit"} : ils gardent leur place. Changer la taille des équipes ne refait pas les équipes existantes.${c._count.results > 0 ? " Le classement se recalcule avec le nouveau barème." : ""}`}
          />
        ) : null}
        <CompetitionForm initial={formValuesFromCompetition(c, new Date())} competitionId={c.id} initialTemplateName={undefined} submitLabel="Enregistrer les modifications" />
      </div>
    </SiteShell>
  );
}
