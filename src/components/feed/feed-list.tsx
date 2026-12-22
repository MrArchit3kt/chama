"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import type { FeedPost } from "@/lib/feed-types";
import { loadMorePosts } from "@/server/feed/actions";
import { PostCard } from "@/components/feed/post-card";

/**
 * Liste du fil. La première page vient du serveur (et se met à jour après
 * une publication via router.refresh) ; les pages suivantes sont chargées
 * à la demande avec "Voir plus".
 */
export function FeedList({ initialPosts, initialHasMore }: { initialPosts: FeedPost[]; initialHasMore: boolean }) {
  const [older, setOlder] = useState<FeedPost[]>([]);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  const firstIds = new Set(initialPosts.map((p) => p.id));
  const posts = [...initialPosts, ...older.filter((p) => !firstIds.has(p.id))].filter((p) => !removed.has(p.id));

  function more() {
    const last = posts[posts.length - 1];
    if (!last) return;
    startTransition(async () => {
      const page = await loadMorePosts(last.id);
      setOlder((list) => [...list, ...page.posts]);
      setHasMore(page.hasMore);
    });
  }

  if (posts.length === 0) {
    return (
      <div className="neon-card p-6 text-center">
        <p className="font-bold text-white">Le fil est encore vide</p>
        <p className="neon-text-muted mt-1 text-sm">Lance-toi : poste une photo de ta dernière game ou un petit mot à l’équipe.</p>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {posts.map((post) => (
        <PostCard
          key={post.id}
          post={post}
          onDeleted={(id) => setRemoved((set) => new Set(set).add(id))}
        />
      ))}
      {hasMore ? (
        <button type="button" onClick={more} disabled={pending} className="neon-button-secondary mx-auto h-11 rounded-full px-6 text-sm">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Voir plus
        </button>
      ) : (
        <p className="py-4 text-center text-xs text-white/35">Tu as tout vu 👀</p>
      )}
    </div>
  );
}
