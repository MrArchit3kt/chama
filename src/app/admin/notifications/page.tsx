export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { PushTestButton } from "@/components/admin/push-test-button";
import { requireAdmin } from "@/server/auth/session";
import { db } from "@/lib/prisma";
import { isPushConfigured } from "@/lib/push";
import { deviceLabel } from "@/lib/push-shared";

type Health = "ok" | "failing" | "none";

const FILTERS: { key: "tous" | Health; label: string }[] = [
  { key: "tous", label: "Tous" },
  { key: "failing", label: "En échec" },
  { key: "none", label: "Aucun appareil" },
  { key: "ok", label: "Reçoivent" },
];

const HEALTH_ORDER: Record<Health, number> = { failing: 0, none: 1, ok: 2 };

function formatDate(value: Date | null) {
  if (!value) return "jamais";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(value);
}

/**
 * Qui reçoit vraiment les notifications push ? Par joueur : ses appareils
 * abonnés, le dernier envoi réussi, la dernière erreur, et un bouton de test.
 * Un appareil "en échec" a raté ses derniers envois (souvent : notifications
 * coupées dans les réglages du téléphone) ; un abonnement expiré est supprimé
 * automatiquement au premier envoi.
 */
export default async function AdminNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ filtre?: string; q?: string }>;
}) {
  const admin = await requireAdmin("players");
  if (!admin) redirect("/");

  const sp = (await searchParams) ?? {};
  const filter = FILTERS.some((f) => f.key === sp.filtre) ? (sp.filtre as (typeof FILTERS)[number]["key"]) : "tous";
  const query = (sp.q ?? "").trim().toLowerCase().slice(0, 50);

  const players = await db.user.findMany({
    where: { status: "ACTIVE", registrationStatus: "APPROVED" },
    select: {
      id: true,
      displayName: true,
      username: true,
      pushSubscriptions: {
        select: {
          id: true,
          userAgent: true,
          lastSeenAt: true,
          lastSuccessAt: true,
          lastFailureAt: true,
          lastError: true,
          failureCount: true,
        },
        orderBy: { lastSeenAt: "desc" },
      },
    },
    orderBy: { displayName: "asc" },
  });

  const rows = players.map((player) => {
    const devices = player.pushSubscriptions;
    const health: Health =
      devices.length === 0 ? "none" : devices.some((d) => d.failureCount === 0) ? "ok" : "failing";
    return { ...player, devices, health };
  });

  const counts = {
    ok: rows.filter((r) => r.health === "ok").length,
    failing: rows.filter((r) => r.health === "failing").length,
    none: rows.filter((r) => r.health === "none").length,
  };

  const visible = rows
    .filter((r) => filter === "tous" || r.health === filter)
    .filter((r) => !query || r.displayName.toLowerCase().includes(query) || r.username.toLowerCase().includes(query))
    .sort((a, b) => HEALTH_ORDER[a.health] - HEALTH_ORDER[b.health] || a.displayName.localeCompare(b.displayName, "fr"));

  const configured = isPushConfigured();
  const hrefFor = (key: string) => {
    const params = new URLSearchParams();
    if (key !== "tous") params.set("filtre", key);
    if (query) params.set("q", query);
    const qs = params.toString();
    return `/admin/notifications${qs ? `?${qs}` : ""}`;
  };

  return (
    <SiteShell>
      <div className="grid gap-4 md:gap-6">
        <PageHeader
          eyebrow="Admin"
          title="Notifications push"
          description="Qui reçoit les notifications, sur quel appareil, et pourquoi certains ne les reçoivent pas."
        >
          <p className={`mt-3 text-sm font-semibold ${configured ? "text-emerald-300" : "text-rose-300"}`}>
            {configured
              ? "✅ Envoi configuré sur le serveur."
              : "❌ Clés VAPID absentes sur le serveur : aucune notification ne peut partir."}
          </p>
        </PageHeader>

        <div className="grid grid-cols-3 gap-2 md:gap-4">
          <div className="neon-card p-3 md:p-5">
            <p className="text-2xl font-black text-emerald-300">{counts.ok}</p>
            <p className="neon-text-muted text-xs">reçoivent</p>
          </div>
          <div className="neon-card p-3 md:p-5">
            <p className="text-2xl font-black text-rose-300">{counts.failing}</p>
            <p className="neon-text-muted text-xs">en échec</p>
          </div>
          <div className="neon-card p-3 md:p-5">
            <p className="text-2xl font-black text-white/70">{counts.none}</p>
            <p className="neon-text-muted text-xs">aucun appareil</p>
          </div>
        </div>

        <details className="neon-card p-4 md:p-5">
          <summary className="cursor-pointer text-sm font-bold text-white">Un joueur ne reçoit rien ? Les causes fréquentes</summary>
          <ul className="neon-text-muted mt-3 grid list-disc gap-1.5 pl-5 text-xs leading-5">
            <li>
              <b className="text-white/80">iPhone :</b> il faut ajouter CHAMA à l’écran d’accueil (Partager → « Sur l’écran
              d’accueil »), l’ouvrir depuis l’icône, puis activer les notifications dans le profil. Depuis Safari seul, c’est
              impossible (iOS 16.4 minimum).
            </li>
            <li>
              <b className="text-white/80">Lien ouvert depuis Instagram, Facebook, Snapchat… :</b> ces navigateurs intégrés ne
              gèrent pas les notifications. Ouvrir le site dans Safari ou Chrome.
            </li>
            <li>
              <b className="text-white/80">« En échec » :</b> le téléphone a coupé les notifications du navigateur ou de
              l’appli, ou le mode Ne pas déranger est actif. Le joueur doit vérifier les réglages de son téléphone.
            </li>
            <li>
              <b className="text-white/80">Aucun appareil :</b> il n’a jamais accepté, ou a refusé. Il peut tout réactiver
              dans Profil → Notifications, qui lui explique quoi faire sur son appareil.
            </li>
            <li>Chaque appareil s’active séparément : téléphone et PC comptent chacun.</li>
          </ul>
        </details>

        <div className="neon-card grid gap-3 p-4 md:p-5">
          <form action="/admin/notifications" className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            {filter !== "tous" ? <input type="hidden" name="filtre" value={filter} /> : null}
            <input name="q" defaultValue={query} placeholder="Chercher un joueur" aria-label="Chercher un joueur" />
            <button type="submit" className="neon-button px-4 text-xs">
              OK
            </button>
          </form>
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {FILTERS.map((f) => (
              <Link key={f.key} href={hrefFor(f.key)} className="chip shrink-0" data-active={filter === f.key ? "true" : undefined}>
                {f.label}
              </Link>
            ))}
          </div>

          {visible.length === 0 ? (
            <p className="neon-text-muted py-4 text-center text-sm">Aucun joueur dans cette catégorie.</p>
          ) : (
            <ul className="grid gap-2">
              {visible.map((player) => (
                <li key={player.id} className="rounded-xl border border-white/8 bg-white/2 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {player.displayName} <span className="font-normal text-white/45">@{player.username}</span>
                      </p>
                      <p
                        className={`text-xs ${
                          player.health === "ok" ? "text-emerald-300" : player.health === "failing" ? "text-rose-300" : "text-white/50"
                        }`}
                      >
                        {player.health === "ok"
                          ? "Reçoit les notifications"
                          : player.health === "failing"
                            ? "Abonné mais les envois échouent"
                            : "Aucun appareil abonné"}
                      </p>
                    </div>
                    {configured && player.devices.length > 0 ? <PushTestButton userId={player.id} /> : null}
                  </div>

                  {player.devices.length > 0 ? (
                    <ul className="mt-2 grid gap-1.5">
                      {player.devices.map((device) => (
                        <li key={device.id} className="rounded-lg bg-black/20 px-2.5 py-1.5 text-xs leading-5">
                          <p className="font-semibold text-white/80">
                            {device.failureCount === 0 ? "🟢" : "🔴"} {deviceLabel(device.userAgent)}
                          </p>
                          <p className="neon-text-muted">
                            Dernier envoi réussi : {formatDate(device.lastSuccessAt)} · vu sur le site : {formatDate(device.lastSeenAt)}
                          </p>
                          {device.failureCount > 0 && device.lastError ? (
                            <p className="text-rose-300">
                              {device.failureCount} échec{device.failureCount > 1 ? "s" : ""} d’affilée ({formatDate(device.lastFailureAt)}) :{" "}
                              {device.lastError}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </SiteShell>
  );
}
