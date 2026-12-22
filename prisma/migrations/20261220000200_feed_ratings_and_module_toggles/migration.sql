-- Refonte (déc. 2026) : fil d'actualité (publications, médias, likes,
-- commentaires), notes étoiles entre joueurs, lien direct sur les
-- notifications, et modules activables par le super admin.
--
-- Données : la rubrique Ranked et le Classement sont masqués (peu utilisés),
-- réactivables dans /admin/settings. Les inscriptions n'exigent plus de
-- validation admin par défaut (le joueur accepte le règlement puis entre),
-- réactivable aussi dans /admin/settings.

-- CreateEnum
CREATE TYPE "PostMediaType" AS ENUM ('IMAGE', 'VIDEO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityAction" ADD VALUE 'POST_DELETED';
ALTER TYPE "ActivityAction" ADD VALUE 'RATING_DELETED';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'POST_PUBLISHED';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "url" TEXT;

-- AlterTable
ALTER TABLE "SiteConfig" ADD COLUMN     "badgesEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "discordEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "feedEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "gta6Enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "livesEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "playerRatingsEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "pointsEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "rankingEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requireRegistrationApproval" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "warzoneRankedMixEnabled" SET DEFAULT false;

-- CreateTable
CREATE TABLE "Post" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "notifyAll" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostMedia" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "type" "PostMediaType" NOT NULL,
    "path" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostLike" (
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostLike_pkey" PRIMARY KEY ("postId","userId")
);

-- CreateTable
CREATE TABLE "PostComment" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerRating" (
    "id" TEXT NOT NULL,
    "raterId" TEXT NOT NULL,
    "ratedId" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlayerRating_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Post_createdAt_idx" ON "Post"("createdAt");

-- CreateIndex
CREATE INDEX "Post_authorId_idx" ON "Post"("authorId");

-- CreateIndex
CREATE INDEX "PostMedia_postId_idx" ON "PostMedia"("postId");

-- CreateIndex
CREATE INDEX "PostLike_userId_idx" ON "PostLike"("userId");

-- CreateIndex
CREATE INDEX "PostComment_postId_createdAt_idx" ON "PostComment"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "PostComment_authorId_idx" ON "PostComment"("authorId");

-- CreateIndex
CREATE INDEX "PlayerRating_ratedId_idx" ON "PlayerRating"("ratedId");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerRating_raterId_ratedId_key" ON "PlayerRating"("raterId", "ratedId");

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostMedia" ADD CONSTRAINT "PostMedia_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostLike" ADD CONSTRAINT "PostLike_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostLike" ADD CONSTRAINT "PostLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostComment" ADD CONSTRAINT "PostComment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostComment" ADD CONSTRAINT "PostComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerRating" ADD CONSTRAINT "PlayerRating_raterId_fkey" FOREIGN KEY ("raterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerRating" ADD CONSTRAINT "PlayerRating_ratedId_fkey" FOREIGN KEY ("ratedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Note toujours comprise entre 1 et 5 étoiles, même en cas de bug applicatif.
ALTER TABLE "PlayerRating" ADD CONSTRAINT "PlayerRating_stars_range" CHECK ("stars" BETWEEN 1 AND 5);

-- Rubrique Ranked masquée sur le site existant (la nouvelle valeur par
-- défaut ne s'applique qu'aux nouvelles lignes).
UPDATE "SiteConfig" SET "warzoneRankedMixEnabled" = false;
