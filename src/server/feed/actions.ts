"use server";

import { db } from "@/lib/prisma";
import { getSessionUser } from "@/server/auth/session";
import { getSiteFeatures } from "@/lib/site-features";
import { rateLimit } from "@/lib/rate-limit";
import { logServerError } from "@/lib/log-error";
import { logActivity } from "@/lib/activity-log";
import { deleteMediaFile } from "@/lib/media-storage";
import { MAX_COMMENT_LENGTH, type FeedComment, type FeedPost } from "@/lib/feed-types";
import { getFeedPage, toComment } from "@/server/feed/queries";

/**
 * Actions du fil d'actualité appelées depuis les composants clients
 * (like, commentaire, suppression, page suivante). La création d'une
 * publication passe par /api/feed/posts (envoi de fichiers volumineux).
 */

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;

async function requireFeedUser(): Promise<ActiveUser | null> {
  const [user, features] = await Promise.all([getSessionUser(), getSiteFeatures()]);
  if (!user || !features.feed) return null;
  if (user.status !== "ACTIVE" || user.registrationStatus !== "APPROVED" || !user.hasAcceptedRules) return null;
  return user;
}

const isAdmin = (role: string) => role === "ADMIN" || role === "SUPER_ADMIN";

export async function toggleLike(postId: string): Promise<{ ok: boolean; liked: boolean; likeCount: number }> {
  const user = await requireFeedUser();
  if (!user || typeof postId !== "string") return { ok: false, liked: false, likeCount: 0 };

  try {
    const existing = await db.postLike.findUnique({ where: { postId_userId: { postId, userId: user.id } } });
    if (existing) {
      await db.postLike.delete({ where: { postId_userId: { postId, userId: user.id } } });
    } else {
      await db.postLike.create({ data: { postId, userId: user.id } });
    }
    const likeCount = await db.postLike.count({ where: { postId } });
    return { ok: true, liked: !existing, likeCount };
  } catch (error) {
    await logServerError("FEED_TOGGLE_LIKE_ERROR", error, { userId: user.id });
    return { ok: false, liked: false, likeCount: 0 };
  }
}

export async function addComment(
  postId: string,
  rawBody: string,
): Promise<{ ok: true; comment: FeedComment } | { ok: false; message: string }> {
  const user = await requireFeedUser();
  if (!user) return { ok: false, message: "Connecte-toi pour commenter." };

  const body = String(rawBody ?? "").trim().slice(0, MAX_COMMENT_LENGTH);
  if (!body) return { ok: false, message: "Ton commentaire est vide." };
  if (!rateLimit(`feed-comment:${user.id}`, 30, 10 * 60 * 1000)) {
    return { ok: false, message: "Doucement ! Réessaie dans quelques minutes." };
  }

  try {
    const post = await db.post.findUnique({ where: { id: postId }, select: { id: true } });
    if (!post) return { ok: false, message: "Cette publication n’existe plus." };

    const comment = await db.postComment.create({
      data: { postId, authorId: user.id, body },
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: { select: { id: true, displayName: true, username: true, role: true } },
      },
    });
    return { ok: true, comment: toComment(comment, { id: user.id, role: user.role }) };
  } catch (error) {
    await logServerError("FEED_ADD_COMMENT_ERROR", error, { userId: user.id });
    return { ok: false, message: "Erreur serveur, réessaie." };
  }
}

export async function deleteComment(commentId: string): Promise<{ ok: boolean }> {
  const user = await requireFeedUser();
  if (!user) return { ok: false };

  const comment = await db.postComment.findUnique({ where: { id: commentId }, select: { authorId: true } });
  if (!comment) return { ok: true };
  if (comment.authorId !== user.id && !isAdmin(user.role)) return { ok: false };

  await db.postComment.delete({ where: { id: commentId } });
  return { ok: true };
}

export async function deletePost(postId: string): Promise<{ ok: boolean }> {
  const user = await requireFeedUser();
  if (!user) return { ok: false };

  const post = await db.post.findUnique({
    where: { id: postId },
    select: {
      authorId: true,
      body: true,
      media: { select: { path: true } },
      author: { select: { displayName: true, username: true } },
    },
  });
  if (!post) return { ok: true };
  if (post.authorId !== user.id && !isAdmin(user.role)) return { ok: false };

  try {
    await db.post.delete({ where: { id: postId } });
    await Promise.all(post.media.map((m) => deleteMediaFile(m.path)));

    // Modération : on garde une trace quand un admin supprime le post d'un autre.
    if (post.authorId !== user.id) {
      await logActivity({
        action: "POST_DELETED",
        actorId: user.id,
        actorLabel: `${user.name} (@${user.username})`,
        targetId: post.authorId,
        targetLabel: `${post.author.displayName} (@${post.author.username})`,
        metadata: { extrait: post.body.slice(0, 120) || "(photo/vidéo)" },
      });
    }
    return { ok: true };
  } catch (error) {
    await logServerError("FEED_DELETE_POST_ERROR", error, { userId: user.id });
    return { ok: false };
  }
}

export async function loadMorePosts(before: string): Promise<{ posts: FeedPost[]; hasMore: boolean }> {
  const user = await requireFeedUser();
  if (!user) return { posts: [], hasMore: false };
  return getFeedPage({ id: user.id, role: user.role }, before);
}
