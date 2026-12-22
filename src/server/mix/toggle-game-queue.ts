"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/prisma";
import { requireAuth } from "@/server/auth/session";
import { mixGameFromKey } from "@/lib/mix-games";

const ALLOWED = ["WARZONE", "WARZONE_RANKED", "BO7", "ROCKET_LEAGUE", "VERSUS"] as const;
type MixGame = (typeof ALLOWED)[number];

function gameFrom(v: unknown): MixGame | null {
  if (typeof v !== "string") return null;
  const g = v.trim().toUpperCase();
  return (ALLOWED as readonly string[]).includes(g) ? (g as MixGame) : null;
}

// `toHome` : bouton "Je suis prêt" de l'accueil ou de la page Équipes -> on
// y revient, sur le même jeu (?jeu=), au lieu de la page détaillée du jeu.
function backTo(game: MixGame, toHome: string | null = null) {
  if (toHome) return `${toHome}?jeu=${mixGameFromKey(game).slug}&`;
  if (game === "WARZONE") return "/warzone";
  if (game === "WARZONE_RANKED") return "/ranked";
  if (game === "BO7") return "/bo7";
  if (game === "VERSUS") return "/versus";
  return "/rocket-league";
}

export async function toggleGameQueue(formData: FormData) {
  const user = await requireAuth();
  if (!user) redirect("/");

  const game = gameFrom(formData.get("game"));
  if (!game) redirect("/profil?error=server");
  const returnTo = formData.get("returnTo");
  const toHome = returnTo === "home" ? "/" : returnTo === "equipes" ? "/equipes" : null;

  const me = await db.user.findUnique({
    where: { id: user.id },
    select: {
      id: true,
      status: true,
      registrationStatus: true,
      isAvailableForWarzoneMix: true,
      isAvailableForWarzoneRankedMix: true,
      isAvailableForBO7Mix: true,
      isAvailableForRocketLeagueMix: true,
      isAvailableForVersusMix: true,
    },
  });

  if (!me || me.status !== "ACTIVE" || me.registrationStatus !== "APPROVED") {
    redirect(toHome ? `${backTo(game, toHome)}error=banned` : `${backTo(game)}?error=banned`);
  }

  // toggle la file choisie, et coupe toutes les autres (une seule file à la fois)
  const nextWarzone = game === "WARZONE" ? !me.isAvailableForWarzoneMix : false;
  const nextWarzoneRanked =
    game === "WARZONE_RANKED" ? !me.isAvailableForWarzoneRankedMix : false;
  const nextBO7 = game === "BO7" ? !me.isAvailableForBO7Mix : false;
  const nextRL = game === "ROCKET_LEAGUE" ? !me.isAvailableForRocketLeagueMix : false;
  const nextVersus = game === "VERSUS" ? !me.isAvailableForVersusMix : false;

  const nextGlobal = nextWarzone || nextWarzoneRanked || nextBO7 || nextRL || nextVersus;

  await db.user.update({
    where: { id: me.id },
    data: {
      isAvailableForWarzoneMix: nextWarzone,
      isAvailableForWarzoneRankedMix: nextWarzoneRanked,
      isAvailableForBO7Mix: nextBO7,
      isAvailableForRocketLeagueMix: nextRL,
      isAvailableForVersusMix: nextVersus,
      isAvailableForMix: nextGlobal,
      isOnline: true,
      lastSeenAt: new Date(),
    },
  });

  redirect(
    toHome
      ? `${backTo(game, toHome)}queue=${nextGlobal ? "joined" : "left"}`
      : `${backTo(game)}?success=1`,
  );
}
