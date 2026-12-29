export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { CompetitionForm } from "@/components/competitions/competition-form";
import { requireAdmin } from "@/server/auth/session";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { db } from "@/lib/prisma";
import {
  defaultFormValues,
  formValuesFromCompetition,
  formValuesFromTemplate,
  parseCompetitionForm,
  parseTemplateConfig,
  templateConfigFromData,
  type CompetitionFormValues,
} from "@/lib/competition-config";

/**
 * Nouvel événement : vierge, depuis un modèle (?modele=) ou en reprenant
 * un événement existant (?depuis=), recalé sur la prochaine date du même jour.
 */
export default async function NewCompetitionPage({ searchParams }: { searchParams: Promise<{ modele?: string; depuis?: string }> }) {
  const admin = await requireAdmin("competitions");
  if (!admin) redirect("/");
  if (!hasAdminPermission(admin.role, admin.adminPermissions, "competitions.manage")) redirect("/admin/tournois?error=forbidden");

  const sp = (await searchParams) ?? {};
  const now = new Date();
  let initial: CompetitionFormValues = defaultFormValues(now);
  let source: string | null = null;

  if (sp.modele) {
    const template = await db.competitionTemplate.findUnique({ where: { id: sp.modele.slice(0, 64) }, select: { name: true, config: true } });
    const config = template ? parseTemplateConfig(template.config) : null;
    if (template && config) {
      initial = formValuesFromTemplate(config, now);
      source = `Modèle « ${template.name} »`;
    }
  } else if (sp.depuis) {
    const c = await db.competition.findUnique({ where: { id: sp.depuis.slice(0, 64) } });
    if (c) {
      const parsed = parseCompetitionForm(formValuesFromCompetition(c, now));
      if (parsed.ok) {
        initial = formValuesFromTemplate(templateConfigFromData(parsed.data), now);
        source = `Copie de « ${c.name} »`;
      }
    }
  }

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4">
        <Link href="/admin/tournois" className="btn-ghost inline-flex w-fit items-center gap-1.5 px-2 py-1 text-sm text-white/70">
          <ArrowLeft className="h-4 w-4" /> Matchs & tournois
        </Link>
        <PageHeader
          eyebrow={source ?? "Nouvel événement"}
          title="Créer un match ou un tournoi"
          tone="amber"
          description="L’événement est d’abord enregistré en brouillon : tu le publies ensuite pour ouvrir la fiche aux joueurs."
        />
        <CompetitionForm initial={initial} submitLabel="Créer le brouillon" />
      </div>
    </SiteShell>
  );
}
