export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SiteShell } from "@/components/layout/site-shell";
import { requireAuth } from "@/server/auth/session";
import { requireFeature } from "@/lib/site-features";
import { getPostWithComments } from "@/server/feed/queries";
import { PostCard } from "@/components/feed/post-card";

/** Une publication et tous ses commentaires (lien partagé, notification). */
export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireAuth();
  if (!user) redirect(`/?callbackUrl=${encodeURIComponent(`/p/${id}`)}`);
  await requireFeature("feed");

  const data = await getPostWithComments({ id: user.id, role: user.role }, id);
  if (!data) notFound();

  return (
    <SiteShell width="narrow">
      <div className="grid gap-3">
        <Link href="/" className="btn-ghost h-9 w-fit gap-1.5 rounded-full px-3 text-sm">
          <ArrowLeft className="h-4 w-4" /> Fil d’actualité
        </Link>
        <PostCard post={data.post} allComments={data.comments} />
      </div>
    </SiteShell>
  );
}
