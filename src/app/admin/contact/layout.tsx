import { requireFeature } from "@/lib/site-features";

/** Module « Contact » : désactivable par le super admin (Réglages du site). */
export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  await requireFeature("contact");
  return children;
}
