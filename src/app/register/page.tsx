import { redirect } from "next/navigation";

/** Ancienne page d'inscription : le formulaire est désormais sur l'accueil. */
export default function RegisterPage() {
  redirect("/?onglet=inscription");
}
