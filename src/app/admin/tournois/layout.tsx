import { requireFeature } from "@/lib/site-features";

/** Module « Matchs & tournois » : désactivable par le super admin (Réglages du site). */
export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  await requireFeature("competitions");
  return children;
}
