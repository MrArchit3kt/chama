import { requireFeature } from "@/lib/site-features";

/** Module « GTA 6 » : désactivable par le super admin (Réglages du site). */
export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  await requireFeature("gta6");
  return children;
}
