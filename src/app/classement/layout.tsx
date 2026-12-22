import { requireFeature } from "@/lib/site-features";

/** Module « Classement » : désactivable par le super admin (Réglages du site). */
export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  await requireFeature("ranking");
  return children;
}
