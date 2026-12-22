import { redirect } from "next/navigation";

/** Ancienne adresse de l'accueil (gardée pour les favoris / l'appli installée). */
export default function LegacyHomePage() {
  redirect("/");
}
