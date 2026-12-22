import { requireFeature } from "@/lib/site-features";

/** Module « Badges » : désactivable par le super admin (Réglages du site). */
export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  await requireFeature("badges");
  return children;
}
