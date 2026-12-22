"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Heart, Megaphone, MessageCircle, MoreHorizontal, Share2, Trash2 } from "lucide-react";
import type { FeedComment, FeedPost } from "@/lib/feed-types";
import { deletePost, toggleLike } from "@/server/feed/actions";
import { Avatar } from "@/components/feed/avatar";
import { CommentForm, CommentItem } from "@/components/feed/comments";
import { formatRelative } from "@/components/feed/feed-utils";

type PostCardProps = {
  post: FeedPost;
  /** Page d'une publication : tous les commentaires affichés, champ ouvert. */
  allComments?: FeedComment[];
  onDeleted?: (id: string) => void;
};

export function PostCard({ post, allComments, onDeleted }: PostCardProps) {
  const router = useRouter();
  const [liked, setLiked] = useState(post.likedByMe);
  const [likeCount, setLikeCount] = useState(post.likeCount);
  const [comments, setComments] = useState<FeedComment[]>(allComments ?? post.previewComments);
  const [commentCount, setCommentCount] = useState(post.commentCount);
  const [showCommentForm, setShowCommentForm] = useState(Boolean(allComments));
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [pending, startTransition] = useTransition();
  const isDetail = Boolean(allComments);

  function like() {
    // Optimiste : le cœur réagit tout de suite, le serveur confirme ensuite.
    const nextLiked = !liked;
    setLiked(nextLiked);
    setLikeCount((c) => c + (nextLiked ? 1 : -1));
    startTransition(async () => {
      const res = await toggleLike(post.id);
      if (res.ok) {
        setLiked(res.liked);
        setLikeCount(res.likeCount);
      } else {
        setLiked(!nextLiked);
        setLikeCount((c) => c + (nextLiked ? -1 : 1));
      }
    });
  }

  async function share() {
    const url = `${window.location.origin}/p/${post.id}`;
    const text = post.body ? post.body.slice(0, 120) : `Publication de ${post.author.name}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "CHAMA", text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote("Lien copié !");
    } catch (error) {
      // Partage annulé par l'utilisateur : rien à signaler.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareNote("Impossible de partager ici.");
    }
    window.setTimeout(() => setShareNote(null), 2500);
  }

  function remove() {
    setMenuOpen(false);
    if (!window.confirm("Supprimer cette publication ? C’est définitif.")) return;
    startTransition(async () => {
      const res = await deletePost(post.id);
      if (!res.ok) return;
      setDeleted(true);
      onDeleted?.(post.id);
      if (isDetail) router.push("/");
    });
  }

  if (deleted) return null;

  return (
    <article className="neon-card overflow-hidden p-0">
      <header className="flex items-center gap-3 px-4 pt-4">
        <Avatar name={post.author.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-white">
            {post.author.name}
            {post.author.isAdmin ? (
              <span className="accent-soft-bg accent-text ml-2 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase">
                admin
              </span>
            ) : null}
          </p>
          <p className="text-xs text-white/45">
            <Link href={`/p/${post.id}`} className="hover:underline">
              <time dateTime={post.createdAt} suppressHydrationWarning>
                {formatRelative(post.createdAt)}
              </time>
            </Link>
            {post.notifyAll ? (
              <span className="ml-2 inline-flex items-center gap-1 text-white/55">
                <Megaphone className="h-3 w-3" /> annonce
              </span>
            ) : null}
          </p>
        </div>
        {post.canDelete ? (
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="btn-ghost h-9 w-9 rounded-full p-0"
              aria-label="Options de la publication"
              aria-expanded={menuOpen}
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            {menuOpen ? (
              <div className="absolute right-0 top-10 z-10 w-48 overflow-hidden rounded-xl border border-white/10 bg-[rgb(var(--surface-2))] shadow-xl">
                <button
                  type="button"
                  onClick={remove}
                  disabled={pending}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-red-300 hover:bg-white/5"
                >
                  <Trash2 className="h-4 w-4" /> Supprimer
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      {post.body ? (
        <p className="whitespace-pre-wrap break-words px-4 pt-3 text-[15px] leading-relaxed text-white/90">{post.body}</p>
      ) : null}

      {post.media.length > 0 ? <MediaCarousel media={post.media} onDoubleTap={() => !liked && like()} /> : null}

      <div className="flex items-center gap-1 px-2 pt-2">
        <button
          type="button"
          onClick={like}
          className="btn-ghost h-10 gap-1.5 rounded-full px-3 text-sm"
          aria-pressed={liked}
          aria-label={liked ? "Retirer le j’aime" : "J’aime"}
        >
          <Heart className={`h-5 w-5 transition ${liked ? "scale-110 fill-rose-500 text-rose-500" : ""}`} />
          <span className="tabular-nums">{likeCount > 0 ? likeCount : ""}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowCommentForm(true)}
          className="btn-ghost h-10 gap-1.5 rounded-full px-3 text-sm"
          aria-label="Commenter"
        >
          <MessageCircle className="h-5 w-5" />
          <span className="tabular-nums">{commentCount > 0 ? commentCount : ""}</span>
        </button>
        <button type="button" onClick={share} className="btn-ghost h-10 gap-1.5 rounded-full px-3 text-sm" aria-label="Partager">
          <Share2 className="h-5 w-5" />
        </button>
        {shareNote ? <span className="text-xs text-white/60">{shareNote}</span> : null}
      </div>

      <div className="grid gap-3 px-4 pb-4 pt-1">
        {!isDetail && commentCount > comments.length ? (
          <Link href={`/p/${post.id}`} className="text-sm font-semibold text-white/50 hover:text-white/80">
            Voir les {commentCount} commentaires
          </Link>
        ) : null}

        {comments.length > 0 ? (
          <ul className="grid gap-2.5">
            {comments.map((c) => (
              <CommentItem
                key={c.id}
                comment={c}
                onDeleted={(id) => {
                  setComments((list) => list.filter((x) => x.id !== id));
                  setCommentCount((n) => Math.max(0, n - 1));
                }}
              />
            ))}
          </ul>
        ) : null}

        {showCommentForm ? (
          <CommentForm
            postId={post.id}
            autoFocus={!isDetail}
            onAdded={(comment) => {
              setComments((list) => [...list, comment]);
              setCommentCount((n) => n + 1);
            }}
          />
        ) : null}
      </div>
    </article>
  );
}

function MediaCarousel({ media, onDoubleTap }: { media: FeedPost["media"]; onDoubleTap: () => void }) {
  const [index, setIndex] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const [burst, setBurst] = useState(false);

  function handleTap() {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      onDoubleTap();
      setBurst(true);
      window.setTimeout(() => setBurst(false), 700);
    }
    lastTap.current = now;
  }

  function goTo(i: number) {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  }

  return (
    <div className="relative mt-3">
      <div
        ref={scroller}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto bg-black"
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
      >
        {media.map((m) => (
          <div key={m.id} className="flex w-full shrink-0 snap-center items-center justify-center" onClick={handleTap}>
            {m.type === "VIDEO" ? (
              <video
                src={m.url}
                controls
                playsInline
                preload="metadata"
                className="max-h-[75vh] w-full bg-black object-contain"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- médias privés servis par /media (pas d'optimiseur)
              <img src={m.url} alt="" loading="lazy" className="max-h-[75vh] w-full object-contain" />
            )}
          </div>
        ))}
      </div>

      {burst ? (
        <Heart className="pointer-events-none absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 animate-ping fill-white text-white opacity-80" />
      ) : null}

      {media.length > 1 ? (
        <>
          <span className="absolute right-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-xs font-bold text-white">
            {index + 1}/{media.length}
          </span>
          <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
            {media.map((m, i) => (
              <button
                key={m.id}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Média ${i + 1}`}
                className={`h-1.5 rounded-full transition-all ${i === index ? "w-4 bg-white" : "w-1.5 bg-white/50"}`}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
