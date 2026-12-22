"use client";

import { useState, useTransition } from "react";
import { Send, Trash2 } from "lucide-react";
import type { FeedComment } from "@/lib/feed-types";
import { MAX_COMMENT_LENGTH } from "@/lib/feed-types";
import { addComment, deleteComment } from "@/server/feed/actions";
import { Avatar } from "@/components/feed/avatar";
import { formatRelative } from "@/components/feed/feed-utils";

export function CommentItem({ comment, onDeleted }: { comment: FeedComment; onDeleted: (id: string) => void }) {
  const [pending, startTransition] = useTransition();

  return (
    <li className="flex gap-2.5">
      <Avatar name={comment.author.name} size={30} />
      <div className="min-w-0 flex-1">
        <div className="rounded-2xl bg-white/[0.05] px-3 py-2">
          <p className="text-xs font-bold text-white">
            {comment.author.name}
            {comment.author.isAdmin ? <span className="accent-text ml-1.5 text-[10px] uppercase">admin</span> : null}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-white/85">{comment.body}</p>
        </div>
        <div className="mt-1 flex items-center gap-3 pl-3 text-[11px] text-white/40">
          <time dateTime={comment.createdAt} suppressHydrationWarning>
            {formatRelative(comment.createdAt)}
          </time>
          {comment.canDelete ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!window.confirm("Supprimer ce commentaire ?")) return;
                startTransition(async () => {
                  const res = await deleteComment(comment.id);
                  if (res.ok) onDeleted(comment.id);
                });
              }}
              className="inline-flex items-center gap-1 hover:text-red-300"
            >
              <Trash2 className="h-3 w-3" /> Supprimer
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function CommentForm({
  postId,
  onAdded,
  autoFocus = false,
}: {
  postId: string;
  onAdded: (comment: FeedComment) => void;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    const body = value.trim();
    if (!body || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await addComment(postId, body);
      if (res.ok) {
        setValue("");
        onAdded(res.comment);
      } else {
        setError(res.message);
      }
    });
  }

  return (
    <div>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          maxLength={MAX_COMMENT_LENGTH}
          autoFocus={autoFocus}
          placeholder="Écrire un commentaire…"
          aria-label="Écrire un commentaire"
          className="max-h-32 min-h-[40px] flex-1 resize-none rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-white/25"
        />
        <button
          type="submit"
          disabled={pending || !value.trim()}
          className="neon-button h-10 w-10 shrink-0 rounded-full p-0 disabled:opacity-40"
          aria-label="Envoyer le commentaire"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
      {error ? <p className="mt-1.5 text-xs text-red-300">{error}</p> : null}
    </div>
  );
}
