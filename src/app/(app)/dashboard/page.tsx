import { redirect } from "next/navigation";

/** Ancienne destination par défaut (accès refusé, etc.) : tout mène à l'accueil. */
export default function DashboardPage() {
  redirect("/");
}
