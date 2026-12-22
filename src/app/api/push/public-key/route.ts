import { NextResponse } from "next/server";
import { getVapidPublicKey } from "@/lib/push";

export const dynamic = "force-dynamic";

/** Clé publique VAPID, pour que le service worker puisse se réabonner seul. */
export function GET() {
  return NextResponse.json({ key: getVapidPublicKey() }, { headers: { "Cache-Control": "no-store" } });
}
