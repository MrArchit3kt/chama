export const dynamic = "force-dynamic";
import { redirect } from "next/navigation";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { saveSiteConfig } from "@/server/admin/save-site-config";

// ⚠️ Classes Tailwind écrites en toutes lettres (pas d'interpolation) : le
// scan statique de Tailwind ne détecte que du texte littéral dans le code
// source, une classe construite dynamiquement (`has-checked:border-${c}`)
// ne serait jamais générée.
const THEME_OPTIONS: { value: string; label: string; accentClass: string }[] = [
  { value: "DEFAULT", label: "🪙 Chama", accentClass: "has-checked:border-amber-400/40 has-checked:bg-amber-400/6" },
  { value: "HALLOWEEN", label: "🎃 Halloween", accentClass: "has-checked:border-orange-400/40 has-checked:bg-orange-400/6" },
  { value: "CHRISTMAS", label: "🎄 Noël", accentClass: "has-checked:border-emerald-400/40 has-checked:bg-emerald-400/6" },
  { value: "PINK_OCTOBER", label: "🎗️ Octobre Rose", accentClass: "has-checked:border-pink-400/40 has-checked:bg-pink-400/6" },
  { value: "OCEAN", label: "🌊 Océan", accentClass: "has-checked:border-sky-400/40 has-checked:bg-sky-400/6" },
  { value: "EMERALD", label: "💚 Émeraude", accentClass: "has-checked:border-green-400/40 has-checked:bg-green-400/6" },
  { value: "AMETHYST", label: "💜 Améthyste", accentClass: "has-checked:border-purple-400/40 has-checked:bg-purple-400/6" },
  { value: "CRIMSON", label: "❤️ Carmin", accentClass: "has-checked:border-red-400/40 has-checked:bg-red-400/6" },
  { value: "ICE", label: "🧊 Glace", accentClass: "has-checked:border-cyan-400/40 has-checked:bg-cyan-400/6" },
  { value: "SUNSET", label: "🌅 Coucher de soleil", accentClass: "has-checked:border-orange-400/40 has-checked:bg-orange-400/6" },
  { value: "INDIGO", label: "🔮 Indigo", accentClass: "has-checked:border-indigo-400/40 has-checked:bg-indigo-400/6" },
  { value: "SILVER", label: "⚪ Argent", accentClass: "has-checked:border-slate-400/40 has-checked:bg-slate-400/6" },
  { value: "NEON", label: "🌈 Néon (ancien thème)", accentClass: "has-checked:border-fuchsia-400/40 has-checked:bg-fuchsia-400/6" },
];

function getErrorMessage(error?: string) {
  switch (error) {
    case "forbidden":
      return "Tu n’as pas les droits pour effectuer cette action.";
    case "validation":
      return "Le nom du site est obligatoire.";
    case "server":
      return "Erreur serveur pendant la sauvegarde.";
    default:
      return null;
  }
}

type ToggleProps = { name: string; label: string; hint?: string; defaultChecked: boolean; disabled: boolean };

/** Interrupteur on/off (case à cocher stylée), lisible au doigt sur mobile. */
function Toggle({ name, label, hint, defaultChecked, disabled }: ToggleProps) {
  return (
    <label className={`flex items-center gap-3 px-4 py-3 ${disabled ? "opacity-60" : "cursor-pointer hover:bg-white/[0.03]"}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-white">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs leading-5 text-white/50">{hint}</span> : null}
      </span>
      <input name={name} type="checkbox" defaultChecked={defaultChecked} disabled={disabled} className="peer sr-only" />
      <span
        aria-hidden="true"
        className="relative h-7 w-12 shrink-0 rounded-full bg-white/15 transition peer-checked:bg-[var(--accent)] peer-focus-visible:ring-2 peer-focus-visible:ring-white/50 after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5"
      />
    </label>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="neon-card overflow-hidden p-0">
      <div className="px-4 pb-2 pt-4 md:px-5">
        <h2 className="text-base font-extrabold text-white">{title}</h2>
        {description ? <p className="neon-text-muted mt-1 text-xs leading-5">{description}</p> : null}
      </div>
      <div className="divide-y divide-white/[0.06]">{children}</div>
    </section>
  );
}

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const admin = await requireAdmin("settings");

  if (!admin) {
    redirect("/");
  }

  const config = await db.siteConfig.findUnique({
    where: { id: "main" },
  });

  const sp = (await searchParams) ?? {};
  const errorMessage = getErrorMessage(sp.error);
  const isSuccess = sp.success === "1";
  const isSuperAdmin = admin.role === "SUPER_ADMIN";
  const locked = !isSuperAdmin;

  return (
    <SiteShell width="narrow">
      <form action={saveSiteConfig} className="grid gap-4 pb-24">
        <PageHeader
          eyebrow="Admin Settings"
          title="Réglages du site"
          description="Ce qui est désactivé disparaît pour les joueurs (menu et pages), sans rien supprimer : tu peux le réactiver à tout moment."
        />

        {errorMessage ? <p className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-300">{errorMessage}</p> : null}
        {isSuccess ? (
          <p className="rounded-xl bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-300">Réglages enregistrés.</p>
        ) : null}

        <Section
          title="Modules du site"
          description={
            isSuperAdmin
              ? "Active seulement ce que la communauté utilise : le site reste plus simple."
              : "Réservé au super admin : tu vois l’état actuel, sans pouvoir le changer."
          }
        >
          <Toggle name="feedEnabled" label="Fil d’actualité" hint="Publications, photos, vidéos, likes et commentaires sur l’accueil." defaultChecked={config?.feedEnabled ?? true} disabled={locked} />
          <Toggle name="playerRatingsEnabled" label="Notes entre joueurs" hint="Étoiles sur les fiches joueurs. Commentaires visibles des admins uniquement." defaultChecked={config?.playerRatingsEnabled ?? true} disabled={locked} />
          <Toggle name="rankingEnabled" label="Classement" hint="Masqué par défaut depuis la refonte." defaultChecked={config?.rankingEnabled ?? false} disabled={locked} />
          <Toggle
            name="competitionsEnabled"
            label="Matchs & tournois"
            hint="Matchs amicaux et tournois avec inscriptions, équipes et barème de points (/tournois)."
            defaultChecked={config?.competitionsEnabled ?? true}
            disabled={locked}
          />
          <Toggle name="pointsEnabled" label="Ancien module Points" hint="Tableaux de points et tournois de la première version." defaultChecked={config?.pointsEnabled ?? true} disabled={locked} />
          <Toggle name="badgesEnabled" label="Badges" defaultChecked={config?.badgesEnabled ?? true} disabled={locked} />
          <Toggle name="livesEnabled" label="Lives (Twitch)" defaultChecked={config?.livesEnabled ?? true} disabled={locked} />
          <Toggle name="gta6Enabled" label="Page GTA 6" defaultChecked={config?.gta6Enabled ?? true} disabled={locked} />
          <Toggle name="socialsEnabled" label="Réseaux sociaux" defaultChecked={config?.socialsEnabled ?? true} disabled={locked} />
          <Toggle name="contactEnabled" label="Contact" defaultChecked={config?.contactEnabled ?? true} disabled={locked} />
          <Toggle name="discordEnabled" label="Outils Discord (admin)" defaultChecked={config?.discordEnabled ?? true} disabled={locked} />
        </Section>

        <Section title="Inscriptions">
          <Toggle name="registrationsEnabled" label="Inscriptions ouvertes" defaultChecked={config?.registrationsEnabled ?? true} disabled={locked} />
          <Toggle
            name="requireRegistrationApproval"
            label="Valider chaque inscription à la main"
            hint="Désactivé : le joueur entre dès qu’il a accepté le règlement. Activé : un admin doit approuver son compte."
            defaultChecked={config?.requireRegistrationApproval ?? false}
            disabled={locked}
          />
        </Section>

        <Section title="Jeux proposés au mix" description="Un jeu désactivé disparaît côté joueurs ; son administration reste accessible pour le préparer.">
          <Toggle name="warzoneMixEnabled" label="Warzone" defaultChecked={config?.warzoneMixEnabled ?? true} disabled={locked} />
          <Toggle name="bo7MixEnabled" label="BO7" defaultChecked={config?.bo7MixEnabled ?? true} disabled={locked} />
          <Toggle name="rocketLeagueMixEnabled" label="Rocket League" defaultChecked={config?.rocketLeagueMixEnabled ?? true} disabled={locked} />
          <Toggle name="versusMixEnabled" label="Versus" defaultChecked={config?.versusMixEnabled ?? true} disabled={locked} />
          <Toggle name="warzoneRankedMixEnabled" label="Warzone Ranked" hint="Masqué par défaut depuis la refonte." defaultChecked={config?.warzoneRankedMixEnabled ?? false} disabled={locked} />
        </Section>

        <section className="neon-card grid gap-4 p-4 md:p-5">
          <h2 className="text-base font-extrabold text-white">Général</h2>

          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-white">Nom du site</span>
            <input name="siteName" type="text" required defaultValue={config?.siteName ?? "CHAMA"} className="w-full px-4 py-3" />
          </label>

          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-white">Titre du bandeau d’accueil</span>
            <input name="homeHeadline" type="text" defaultValue={config?.homeHeadline ?? "CHAMA"} className="w-full px-4 py-3" />
          </label>

          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-white">Texte du bandeau d’accueil</span>
            <textarea name="homeDescription" rows={2} defaultValue={config?.homeDescription ?? "Communauté gaming"} className="w-full px-4 py-3" />
          </label>

          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-white">Image du bandeau (URL ou chemin public)</span>
            <input name="homeHeroImageUrl" type="text" defaultValue={config?.homeHeroImageUrl ?? "/images/CHAMA-hero.jpg"} placeholder="/images/CHAMA-hero.jpg" className="w-full px-4 py-3" />
          </label>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold text-white">Lien Discord</span>
              <input name="discordInviteUrl" type="text" defaultValue={config?.discordInviteUrl ?? ""} placeholder="https://discord.gg/..." className="w-full px-4 py-3" />
            </label>
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold text-white">Lien WhatsApp</span>
              <input name="whatsappInviteUrl" type="text" defaultValue={config?.whatsappInviteUrl ?? ""} placeholder="https://chat.whatsapp.com/..." className="w-full px-4 py-3" />
            </label>
          </div>

          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-white">Délai minimum entre deux générations d’un même mix</span>
            <span className="neon-text-muted text-xs leading-5">
              Empêche de régénérer en boucle pour tomber sur les équipes voulues. 0 = pas de délai. Le super admin
              n’est jamais bloqué.
            </span>
            <span className="flex items-center gap-2 sm:max-w-xs">
              <input name="mixRegenerateCooldownMinutes" type="number" min={0} max={180} defaultValue={config?.mixRegenerateCooldownMinutes ?? 20} className="w-full px-4 py-2.5 text-sm" />
              <span className="neon-text-muted shrink-0 text-sm">minutes</span>
            </span>
          </label>

          <div className="grid gap-2">
            <span className="text-sm font-semibold text-white">Thème</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {THEME_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5 transition ${opt.accentClass}`}
                >
                  <input
                    type="radio"
                    name="theme"
                    value={opt.value}
                    defaultChecked={opt.value === "DEFAULT" ? !config?.theme || config.theme === "DEFAULT" : config?.theme === opt.value}
                    className="h-4 w-4"
                  />
                  <span className="text-sm text-white">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>
        </section>

        <div className="fixed inset-x-0 bottom-[calc(var(--bottombar-h)+env(safe-area-inset-bottom))] z-30 border-t border-white/10 bg-[rgba(var(--surface),0.95)] px-4 py-3 backdrop-blur lg:bottom-0">
          <div className="mx-auto flex max-w-2xl justify-end">
            <button type="submit" className="neon-button h-11 w-full rounded-full px-6 text-sm sm:w-auto">
              Enregistrer les réglages
            </button>
          </div>
        </div>
      </form>
    </SiteShell>
  );
}
