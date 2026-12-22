import type { NextRequest } from "next/server";
import { db } from "@/lib/prisma";
import { getSessionUser } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { rateLimit } from "@/lib/rate-limit";
import { logServerError } from "@/lib/log-error";
import { sendPushToUsers } from "@/lib/push";
import {
  detectMediaType,
  deleteMediaFile,
  saveMediaFile,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
} from "@/lib/media-storage";
import { MAX_MEDIA_PER_POST, MAX_POST_LENGTH } from "@/lib/feed-types";

/**
 * Création d'une publication du fil (texte + photos/vidéos). Route dédiée
 * plutôt qu'une Server Action : les vidéos dépassent la limite de taille
 * des Server Actions, et le client peut suivre la progression de l'envoi.
 *
 * ⚠️ En production, nginx doit accepter ces envois : client_max_body_size
 * 100m (voir DEPLOY.md).
 */

function json(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status });
}

export async function POST(request: NextRequest) {
  const [user, features] = await Promise.all([getSessionUser(), getSiteFeatures()]);
  if (!user || user.status !== "ACTIVE" || user.registrationStatus !== "APPROVED" || !user.hasAcceptedRules) {
    return json(401, { error: "Connecte-toi pour publier." });
  }
  if (!features.feed) return json(403, { error: "Le fil d’actualité est désactivé." });

  if (!rateLimit(`feed-post:${user.id}`, 10, 10 * 60 * 1000)) {
    return json(429, { error: "Trop de publications d’affilée. Réessaie dans quelques minutes." });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { error: "Envoi incomplet. Vérifie ta connexion et réessaie." });
  }

  const body = String(form.get("body") ?? "").trim().slice(0, MAX_POST_LENGTH);
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const notifyAll = isAdmin && form.get("notifyAll") === "1";
  const files = form.getAll("media").filter((f): f is File => f instanceof File && f.size > 0);

  if (!body && files.length === 0) return json(400, { error: "Écris quelque chose ou ajoute une photo/vidéo." });
  if (files.length > MAX_MEDIA_PER_POST) return json(400, { error: `${MAX_MEDIA_PER_POST} fichiers maximum par publication.` });

  const saved: { path: string; mime: string; kind: "IMAGE" | "VIDEO" }[] = [];

  try {
    for (const file of files) {
      const buffer = Buffer.from(await file.arrayBuffer());
      const detected = detectMediaType(buffer);
      if (!detected) {
        await Promise.all(saved.map((s) => deleteMediaFile(s.path)));
        return json(400, { error: `« ${file.name} » n’est pas une photo ou une vidéo prise en charge (JPEG, PNG, WebP, GIF, MP4, MOV).` });
      }
      const limit = detected.kind === "VIDEO" ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (buffer.length > limit) {
        await Promise.all(saved.map((s) => deleteMediaFile(s.path)));
        return json(400, {
          error: `« ${file.name} » est trop lourd (${detected.kind === "VIDEO" ? "80" : "15"} Mo maximum).`,
        });
      }
      saved.push({ path: await saveMediaFile(buffer, detected.mime), mime: detected.mime, kind: detected.kind });
    }

    const post = await db.post.create({
      data: {
        authorId: user.id,
        body,
        notifyAll,
        media: {
          create: saved.map((s, position) => ({ type: s.kind, path: s.path, mimeType: s.mime, position })),
        },
      },
      select: { id: true },
    });

    if (notifyAll) {
      await notifyEveryone(post.id, user, body, saved);
    }

    return json(201, { id: post.id });
  } catch (error) {
    await Promise.all(saved.map((s) => deleteMediaFile(s.path)));
    await logServerError("FEED_CREATE_POST_ERROR", error, { userId: user.id });
    return json(500, { error: "Erreur serveur pendant la publication. Réessaie." });
  }
}

/** Publication admin "notifier tout le monde" : notification in-app + push. Best-effort. */
async function notifyEveryone(
  postId: string,
  author: { id: string; name: string },
  body: string,
  media: { kind: "IMAGE" | "VIDEO" }[],
) {
  try {
    const recipients = await db.user.findMany({
      where: { status: "ACTIVE", registrationStatus: "APPROVED", id: { not: author.id } },
      select: { id: true },
    });
    if (recipients.length === 0) return;

    const title = `📣 ${author.name} a publié`;
    const excerpt = body
      ? body.length > 140
        ? `${body.slice(0, 137)}…`
        : body
      : media.some((m) => m.kind === "VIDEO")
        ? "Nouvelle vidéo sur le fil"
        : "Nouvelle photo sur le fil";
    const url = `/p/${postId}`;

    await db.notification.createMany({
      data: recipients.map((r) => ({
        userId: r.id,
        type: "POST_PUBLISHED",
        channel: "IN_APP",
        status: "PENDING",
        title,
        message: excerpt,
        url,
      })),
    });

    await sendPushToUsers(
      recipients.map((r) => r.id),
      { title, body: excerpt, url },
    );
  } catch (error) {
    await logServerError("FEED_NOTIFY_ALL_ERROR", error, { userId: author.id });
  }
}
