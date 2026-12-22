import { NextResponse } from "next/server";
import { getSessionUser } from "@/server/auth/session";
import { savePushSubscription } from "@/lib/push";

/**
 * Appelé par le service worker (public/sw.js) quand le navigateur renouvelle
 * de lui-même l'abonnement push (événement "pushsubscriptionchange") : sans
 * ça, le serveur garderait l'ancien abonnement et le joueur ne recevrait
 * plus rien sans le savoir. Authentifié par le cookie de session.
 */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });

  let body: { subscription?: unknown; oldEndpoint?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const ok = await savePushSubscription(
    user.id,
    (body.subscription ?? null) as Parameters<typeof savePushSubscription>[1],
    request.headers.get("user-agent"),
    typeof body.oldEndpoint === "string" ? body.oldEndpoint : null,
  );
  return NextResponse.json({ ok }, { status: ok ? 200 : 400 });
}
