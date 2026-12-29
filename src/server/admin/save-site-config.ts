"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { requireAdmin } from "@/server/auth/session";
import { logServerError } from "@/lib/log-error";
import { logActivity } from "@/lib/activity-log";
import { hasAdminPermission } from "@/lib/admin-permissions";

const SITE_THEMES = [
  "DEFAULT",
  "HALLOWEEN",
  "CHRISTMAS",
  "PINK_OCTOBER",
  "OCEAN",
  "EMERALD",
  "AMETHYST",
  "CRIMSON",
  "ICE",
  "SUNSET",
  "INDIGO",
  "SILVER",
  "NEON",
] as const;

export async function saveSiteConfig(formData: FormData) {
  const admin = await requireAdmin("settings");

  if (!admin) {
    redirect("/");
  }

  if (!hasAdminPermission(admin.role, admin.adminPermissions, "settings.manage")) {
    redirect("/admin/settings?error=forbidden");
  }

  const siteName = String(formData.get("siteName") ?? "").trim();
  const homeHeadline = String(formData.get("homeHeadline") ?? "").trim();
  const homeDescription = String(formData.get("homeDescription") ?? "").trim();
  const homeHeroImageUrl = String(formData.get("homeHeroImageUrl") ?? "").trim();
  const discordInviteUrl = String(formData.get("discordInviteUrl") ?? "").trim();
  const whatsappInviteUrl = String(formData.get("whatsappInviteUrl") ?? "").trim();
  const themeRaw = String(formData.get("theme") ?? "DEFAULT").trim();
  const theme = SITE_THEMES.includes(themeRaw as (typeof SITE_THEMES)[number])
    ? (themeRaw as (typeof SITE_THEMES)[number])
    : "DEFAULT";

  // ✅ Délai anti-reroll des mix (minutes) — borné 0-180 pour éviter une
  // valeur absurde (0 = désactive le délai, pas de minimum imposé sinon).
  const cooldownRaw = Number(formData.get("mixRegenerateCooldownMinutes"));
  const mixRegenerateCooldownMinutes = Number.isFinite(cooldownRaw)
    ? Math.min(180, Math.max(0, Math.round(cooldownRaw)))
    : 20;

  if (!siteName) {
    redirect("/admin/settings?error=validation");
  }

  // Modules du site (fil, notes, classement, mix...) : seul le super admin
  // décide de ce qui est activé. Pour un autre admin, ces cases sont
  // ignorées et l'état actuel est conservé.
  const isSuperAdmin = admin.role === "SUPER_ADMIN";
  const on = (name: string) => formData.get(name) === "on";
  const modules = isSuperAdmin
    ? {
        feedEnabled: on("feedEnabled"),
        playerRatingsEnabled: on("playerRatingsEnabled"),
        rankingEnabled: on("rankingEnabled"),
        pointsEnabled: on("pointsEnabled"),
        competitionsEnabled: on("competitionsEnabled"),
        livesEnabled: on("livesEnabled"),
        gta6Enabled: on("gta6Enabled"),
        badgesEnabled: on("badgesEnabled"),
        discordEnabled: on("discordEnabled"),
        socialsEnabled: on("socialsEnabled"),
        contactEnabled: on("contactEnabled"),
        registrationsEnabled: on("registrationsEnabled"),
        requireRegistrationApproval: on("requireRegistrationApproval"),
        warzoneMixEnabled: on("warzoneMixEnabled"),
        warzoneRankedMixEnabled: on("warzoneRankedMixEnabled"),
        bo7MixEnabled: on("bo7MixEnabled"),
        rocketLeagueMixEnabled: on("rocketLeagueMixEnabled"),
        versusMixEnabled: on("versusMixEnabled"),
      }
    : {};

  const general = {
    siteName,
    homeHeadline: homeHeadline || siteName,
    homeDescription: homeDescription || "Communauté gaming",
    homeHeroImageUrl: homeHeroImageUrl || null,
    discordInviteUrl: discordInviteUrl || null,
    whatsappInviteUrl: whatsappInviteUrl || null,
    mixRegenerateCooldownMinutes,
    theme,
  };

  try {
    await db.siteConfig.upsert({
      where: { id: "main" },
      update: { ...general, ...modules },
      create: {
        id: "main",
        ...general,
        ...modules,
      },
    });

    // ✅ SiteConfig (thème, visibilité des onglets mix...) est lu par le
    // layout racine et par SiteShell sur TOUTE page — sans ça, une page déjà
    // visitée dans la session (cache de navigation côté client de Next)
    // peut continuer à afficher l'ancien état jusqu'à sa propre expiration.
    revalidatePath("/", "layout");

    await logActivity({
      action: "SITE_CONFIG_UPDATED",
      actorId: admin.id,
      actorLabel: `${admin.name} (@${admin.username})`,
      targetLabel: siteName,
    });
  } catch (error) {
    await logServerError("SAVE_SITE_CONFIG_ERROR", error);
    redirect("/admin/settings?error=server");
  }

  redirect("/admin/settings?success=1");
}