export const dynamic = "force-dynamic";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { PageHeader } from "@/components/ui/page-header";
import { requireAuth } from "@/server/auth/session";
import { db } from "@/lib/prisma";

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(value);
}

function getNotificationTypeLabel(type: string) {
  switch (type) {
    case "EVENT_PUBLISHED":
      return "Événement";
    case "EVENT_UPDATED":
      return "Événement modifié";
    case "EVENT_REMINDER":
      return "Rappel";
    case "WARNING_RECEIVED":
      return "Avertissement";
    case "BAN_APPLIED":
      return "Ban";
    case "BAN_LIFTED":
      return "Ban levé";
    case "RULES_UPDATED":
      return "Règlement";
    case "POST_PUBLISHED":
      return "Annonce";
    case "TOURNAMENT_PUBLISHED":
      return "Tournoi";
    case "TOURNAMENT_STARTING_SOON":
      return "Rappel tournoi";
    case "INFO":
      return "Info";
    default:
      return "Info";
  }
}

/** Un lien de notification n'est suivi que s'il reste sur le site. */
function safeUrl(url: string | null) {
  return url && url.startsWith("/") && !url.startsWith("//") ? url : null;
}

export default async function NotificationsPage() {
  const user = await requireAuth();

  if (!user) {
    redirect("/?callbackUrl=/notifications");
  }

  // Lues d'abord, marquées ensuite : on peut encore signaler les nouvelles.
  const notifications = await db.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, title: true, message: true, type: true, createdAt: true, readAt: true, url: true },
  });

  await db.notification.updateMany({
    where: { userId: user.id, readAt: null },
    data: { readAt: new Date(), status: "READ" },
  });

  return (
    <SiteShell width="narrow">
      <div className="grid gap-4">
        <PageHeader eyebrow="Alertes" tone="pink" title="Mes notifications" description="Annonces, événements et messages de l’équipe." />

        {notifications.length === 0 ? (
          <div className="neon-card p-5">
            <p className="neon-text-muted text-sm">Aucune alerte pour le moment.</p>
          </div>
        ) : (
          <ul className="neon-card divide-y divide-white/[0.06] overflow-hidden p-0">
            {notifications.map((notification) => {
              const isNew = !notification.readAt;
              const href = safeUrl(notification.url);
              const content = (
                <>
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isNew ? "bg-[var(--accent)]" : "bg-transparent"}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-white/45">
                      {getNotificationTypeLabel(notification.type)}
                      <span className="font-medium normal-case tracking-normal">· {formatDate(notification.createdAt)}</span>
                    </span>
                    <span className={`mt-0.5 block text-sm ${isNew ? "font-bold text-white" : "font-semibold text-white/85"}`}>
                      {notification.title}
                    </span>
                    {notification.message ? (
                      <span className="mt-0.5 block whitespace-pre-wrap break-words text-sm text-white/60">
                        {notification.message}
                      </span>
                    ) : null}
                  </span>
                  {href ? <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-white/35" /> : null}
                </>
              );

              return (
                <li key={notification.id}>
                  {href ? (
                    <Link href={href} className="flex gap-3 px-4 py-3.5 hover:bg-white/[0.04]">
                      {content}
                    </Link>
                  ) : (
                    <div className="flex gap-3 px-4 py-3.5">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SiteShell>
  );
}
