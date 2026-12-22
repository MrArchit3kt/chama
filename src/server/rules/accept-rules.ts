"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import { getSessionUser } from "@/server/auth/session";
import { logServerError } from "@/lib/log-error";

/**
 * Dernière étape de l'inscription (/bienvenue) : le joueur accepte le
 * règlement en vigueur, puis entre sur le site.
 */
export async function acceptRules() {
  const user = await getSessionUser();
  if (!user) redirect("/");

  try {
    const activeRules = await db.rulesVersion.findFirst({
      where: { isActive: true },
      orderBy: { versionNumber: "desc" },
      select: { id: true },
    });

    await db.user.update({
      where: { id: user.id },
      data: { acceptedRulesAt: new Date(), acceptedRulesVersionId: activeRules?.id ?? null },
    });
  } catch (error) {
    await logServerError("ACCEPT_RULES_ERROR", error, { userId: user.id });
    redirect("/bienvenue?error=server");
  }

  redirect("/?bienvenue=1");
}
