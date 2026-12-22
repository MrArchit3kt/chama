import "server-only";
import { db } from "@/lib/prisma";
import { mediaUrl } from "@/lib/media-storage";
import { FEED_PAGE_SIZE, type FeedAuthor, type FeedComment, type FeedPost } from "@/lib/feed-types";

export type FeedViewer = { id: string; role: string };

const authorSelect = { id: true, displayName: true, username: true, role: true } as const;

function toAuthor(user: { id: string; displayName: string; username: string; role: string }): FeedAuthor {
  return {
    id: user.id,
    name: user.displayName,
    username: user.username,
    isAdmin: user.role === "ADMIN" || user.role === "SUPER_ADMIN",
  };
}

function isAdminRole(role: string) {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

const postSelect = (viewerId: string) =>
  ({
    id: true,
    body: true,
    createdAt: true,
    notifyAll: true,
    author: { select: authorSelect },
    media: { orderBy: { position: "asc" }, select: { id: true, type: true, path: true } },
    _count: { select: { likes: true, comments: true } },
    likes: { where: { userId: viewerId }, select: { userId: true } },
    comments: {
      orderBy: { createdAt: "desc" },
      take: 2,
      select: { id: true, body: true, createdAt: true, author: { select: authorSelect } },
    },
  }) as const;

type RawPost = {
  id: string;
  body: string;
  createdAt: Date;
  notifyAll: boolean;
  author: { id: string; displayName: string; username: string; role: string };
  media: { id: string; type: "IMAGE" | "VIDEO"; path: string }[];
  _count: { likes: number; comments: number };
  likes: { userId: string }[];
  comments: { id: string; body: string; createdAt: Date; author: { id: string; displayName: string; username: string; role: string } }[];
};

export function toComment(
  comment: { id: string; body: string; createdAt: Date; author: { id: string; displayName: string; username: string; role: string } },
  viewer: FeedViewer,
): FeedComment {
  return {
    id: comment.id,
    body: comment.body,
    createdAt: comment.createdAt.toISOString(),
    author: toAuthor(comment.author),
    canDelete: comment.author.id === viewer.id || isAdminRole(viewer.role),
  };
}

function toPost(post: RawPost, viewer: FeedViewer): FeedPost {
  return {
    id: post.id,
    body: post.body,
    createdAt: post.createdAt.toISOString(),
    notifyAll: post.notifyAll,
    author: toAuthor(post.author),
    media: post.media.map((m) => ({ id: m.id, type: m.type, url: mediaUrl(m.path) })),
    likeCount: post._count.likes,
    commentCount: post._count.comments,
    likedByMe: post.likes.length > 0,
    // Les 2 derniers commentaires, affichés du plus ancien au plus récent.
    previewComments: [...post.comments].reverse().map((c) => toComment(c, viewer)),
    canDelete: post.author.id === viewer.id || isAdminRole(viewer.role),
  };
}

/** Une page du fil, du plus récent au plus ancien ; `before` = id du dernier post déjà affiché. */
export async function getFeedPage(viewer: FeedViewer, before?: string | null): Promise<{ posts: FeedPost[]; hasMore: boolean }> {
  const rows = (await db.post.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: FEED_PAGE_SIZE + 1,
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    select: postSelect(viewer.id),
  })) as RawPost[];

  return {
    posts: rows.slice(0, FEED_PAGE_SIZE).map((p) => toPost(p, viewer)),
    hasMore: rows.length > FEED_PAGE_SIZE,
  };
}

export async function getPostWithComments(viewer: FeedViewer, postId: string) {
  const post = (await db.post.findUnique({ where: { id: postId }, select: postSelect(viewer.id) })) as RawPost | null;
  if (!post) return null;

  const comments = await db.postComment.findMany({
    where: { postId },
    orderBy: { createdAt: "asc" },
    take: 300,
    select: { id: true, body: true, createdAt: true, author: { select: authorSelect } },
  });

  return { post: toPost(post, viewer), comments: comments.map((c) => toComment(c, viewer)) };
}
