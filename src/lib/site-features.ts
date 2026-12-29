import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import type { SiteFeatures } from "@/lib/site-features-shared";

export type { SiteFeatures };

const DEFAULT_FEATURES: SiteFeatures = {
  feed: true,
  ratings: true,
  ranking: false,
  points: true,
  lives: true,
  gta6: true,
  badges: true,
  discord: true,
  socials: true,
  contact: true,
  competitions: true,
  registrations: true,
  requireApproval: false,
  mix: { WARZONE: true, WARZONE_RANKED: false, BO7: true, ROCKET_LEAGUE: true, VERSUS: true },
};

/**
 * Modules activés sur le site (SiteConfig), lus une seule fois par rendu
 * grâce à cache() : la navigation, la page et les garde-fous partagent la
 * même lecture. Best-effort : en cas d'erreur DB (build, base indisponible),
 * on retombe sur les valeurs par défaut plutôt que de casser tout le site.
 */
export const getSiteFeatures = cache(async (): Promise<SiteFeatures> => {
  try {
    const c = await db.siteConfig.findUnique({
      where: { id: "main" },
      select: {
        feedEnabled: true,
        playerRatingsEnabled: true,
        rankingEnabled: true,
        pointsEnabled: true,
        livesEnabled: true,
        gta6Enabled: true,
        badgesEnabled: true,
        discordEnabled: true,
        socialsEnabled: true,
        contactEnabled: true,
        competitionsEnabled: true,
        registrationsEnabled: true,
        requireRegistrationApproval: true,
        warzoneMixEnabled: true,
        warzoneRankedMixEnabled: true,
        bo7MixEnabled: true,
        rocketLeagueMixEnabled: true,
        versusMixEnabled: true,
      },
    });
    if (!c) return DEFAULT_FEATURES;

    return {
      feed: c.feedEnabled,
      ratings: c.playerRatingsEnabled,
      ranking: c.rankingEnabled,
      points: c.pointsEnabled,
      lives: c.livesEnabled,
      gta6: c.gta6Enabled,
      badges: c.badgesEnabled,
      discord: c.discordEnabled,
      socials: c.socialsEnabled,
      contact: c.contactEnabled,
      competitions: c.competitionsEnabled,
      registrations: c.registrationsEnabled,
      requireApproval: c.requireRegistrationApproval,
      mix: {
        WARZONE: c.warzoneMixEnabled,
        WARZONE_RANKED: c.warzoneRankedMixEnabled,
        BO7: c.bo7MixEnabled,
        ROCKET_LEAGUE: c.rocketLeagueMixEnabled,
        VERSUS: c.versusMixEnabled,
      },
    };
  } catch {
    return DEFAULT_FEATURES;
  }
});

type ToggleableFeature = Exclude<keyof SiteFeatures, "mix" | "requireApproval" | "registrations">;

/** À appeler en tête d'une page joueur : module désactivé -> retour à l'accueil. */
export async function requireFeature(feature: ToggleableFeature) {
  const features = await getSiteFeatures();
  if (!features[feature]) redirect("/");
}
