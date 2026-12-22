/**
 * Données du fil d'actualité telles qu'envoyées aux composants clients
 * (dates en texte ISO : sérialisables entre serveur et client).
 */

export type FeedAuthor = {
  id: string;
  name: string;
  username: string;
  isAdmin: boolean;
};

export type FeedMedia = {
  id: string;
  type: "IMAGE" | "VIDEO";
  url: string;
};

export type FeedComment = {
  id: string;
  body: string;
  createdAt: string;
  author: FeedAuthor;
  canDelete: boolean;
};

export type FeedPost = {
  id: string;
  body: string;
  createdAt: string;
  notifyAll: boolean;
  author: FeedAuthor;
  media: FeedMedia[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  previewComments: FeedComment[];
  canDelete: boolean;
};

export const FEED_PAGE_SIZE = 12;
export const MAX_POST_LENGTH = 2000;
export const MAX_COMMENT_LENGTH = 600;
export const MAX_MEDIA_PER_POST = 10;
