import { requireFeature } from "@/lib/site-features";

/** Module « Réseaux » : désactivable par le super admin (Réglages du site). */
export default async function ModuleLayout({ children }: { children: React.ReactNode }) {
  await requireFeature("socials");
  return children;
}
