import {
  Home,
  LayoutDashboard,
  UserCircle2,
  UserCheck,
  Users,
  UsersRound,
  Shuffle,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";

export type NavLink = {
  href: string;
  label: string;
  icon: LucideIcon;
};

export type MixVisibility = {
  WARZONE: boolean;
  WARZONE_RANKED: boolean;
  BO7: boolean;
  ROCKET_LEAGUE: boolean;
  VERSUS: boolean;
};

/** Associe chaque route joueur à sa clé de visibilité (voir mix-visibility.ts
 * pour la lecture en base) — ici volontairement dans un module sans
 * "server-only" : MobileNav (composant client) doit pouvoir l'importer. */
export const MIX_PATH_VISIBILITY_KEY: Record<string, keyof MixVisibility> = {
  "/warzone": "WARZONE",
  "/ranked": "WARZONE_RANKED",
  "/bo7": "BO7",
  "/rocket-league": "ROCKET_LEAGUE",
  "/versus": "VERSUS",
};

/**
 * Source unique pour la navigation principale et admin, utilisée à la fois
 * par la sidebar desktop et le menu mobile — évite qu'un lien ajouté d'un
 * côté soit oublié de l'autre.
 *
 * Volontairement court : tout le reste (jeux, points, lives, règlement...)
 * est accessible depuis les cartes de l'accueil et l'en-tête.
 */
export const mainLinks: NavLink[] = [
  { href: "/", label: "Accueil", icon: Home },
  { href: "/equipes", label: "Équipes du jour", icon: UsersRound },
  { href: "/membres", label: "Membres", icon: Users },
  { href: "/profil", label: "Mon profil", icon: UserCircle2 },
];

/** Le reste de l'admin (contact, points, badges...) est sur le tableau de bord. */
export const adminLinks: NavLink[] = [
  { href: "/admin", label: "Tableau de bord", icon: LayoutDashboard },
  { href: "/admin/mix", label: "Mix", icon: Shuffle },
  { href: "/admin/players", label: "Joueurs", icon: Users },
  { href: "/admin/registrations", label: "Inscriptions", icon: UserCheck },
  { href: "/admin/settings", label: "Réglages du site", icon: SlidersHorizontal },
];

/**
 * ✅ Visible uniquement par les SUPER_ADMIN (voir isSuperAdmin dans
 * site-sidebar.tsx / mobile-nav.tsx) : journal d'activité global du site
 * et gestion des permissions déléguées aux admins.
 */
export const superAdminLinks: NavLink[] = [
  { href: "/admin/activity", label: "Journal d’activité", icon: ScrollText },
  { href: "/admin/permissions", label: "Permissions admins", icon: ShieldCheck },
];
