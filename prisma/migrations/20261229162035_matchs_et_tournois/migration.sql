-- Module « Matchs & tournois » : uniquement des ajouts (nouvelles tables,
-- nouvelles valeurs d’énumération, une colonne avec valeur par défaut).
-- Aucune donnée existante n’est modifiée ni supprimée.

-- CreateEnum
CREATE TYPE "CompetitionKind" AS ENUM ('FRIENDLY', 'TOURNAMENT');

-- CreateEnum
CREATE TYPE "CompetitionTeamFormation" AS ENUM ('RANDOM', 'FREE');

-- CreateEnum
CREATE TYPE "CompetitionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'FINISHED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_CREATED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_UPDATED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_PUBLISHED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_STATUS_CHANGED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_DELETED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_TEMPLATE_SAVED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_TEMPLATE_DELETED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_JOINED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_LEFT';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_REGISTRATION_EDITED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_TEAMS_GENERATED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_TEAMS_EDITED';
ALTER TYPE "ActivityAction" ADD VALUE 'COMPETITION_RESULTS_SAVED';

-- AlterTable
ALTER TABLE "SiteConfig" ADD COLUMN     "competitionsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Competition" (
    "id" TEXT NOT NULL,
    "kind" "CompetitionKind" NOT NULL DEFAULT 'TOURNAMENT',
    "name" TEXT NOT NULL,
    "game" TEXT,
    "description" TEXT,
    "rules" TEXT,
    "matchCount" INTEGER NOT NULL DEFAULT 1,
    "maxParticipants" INTEGER,
    "teamSize" INTEGER NOT NULL DEFAULT 1,
    "teamFormation" "CompetitionTeamFormation" NOT NULL DEFAULT 'RANDOM',
    "scoring" JSONB NOT NULL,
    "weekday" INTEGER,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "registrationOpensAt" TIMESTAMP(3),
    "registrationClosesAt" TIMESTAMP(3),
    "status" "CompetitionStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "teamsGeneratedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "startingSoonNotifiedAt" TIMESTAMP(3),
    "templateId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Competition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompetitionTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionTeam" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "captainId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompetitionTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionRegistration" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "teamId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompetitionRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionResult" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "matchNumber" INTEGER NOT NULL,
    "kills" INTEGER NOT NULL DEFAULT 0,
    "assists" INTEGER NOT NULL DEFAULT 0,
    "damage" INTEGER NOT NULL DEFAULT 0,
    "score" INTEGER NOT NULL DEFAULT 0,
    "placement" INTEGER,
    "revives" INTEGER NOT NULL DEFAULT 0,
    "deaths" INTEGER NOT NULL DEFAULT 0,
    "quit" BOOLEAN NOT NULL DEFAULT false,
    "latePhoto" BOOLEAN NOT NULL DEFAULT false,
    "ruleBreaks" INTEGER NOT NULL DEFAULT 0,
    "extras" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompetitionResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Competition_status_startsAt_idx" ON "Competition"("status", "startsAt");

-- CreateIndex
CREATE INDEX "Competition_createdAt_idx" ON "Competition"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitionTemplate_name_key" ON "CompetitionTemplate"("name");

-- CreateIndex
CREATE INDEX "CompetitionTeam_competitionId_idx" ON "CompetitionTeam"("competitionId");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitionTeam_competitionId_name_key" ON "CompetitionTeam"("competitionId", "name");

-- CreateIndex
CREATE INDEX "CompetitionRegistration_competitionId_createdAt_idx" ON "CompetitionRegistration"("competitionId", "createdAt");

-- CreateIndex
CREATE INDEX "CompetitionRegistration_teamId_idx" ON "CompetitionRegistration"("teamId");

-- CreateIndex
CREATE INDEX "CompetitionRegistration_userId_idx" ON "CompetitionRegistration"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitionRegistration_competitionId_userId_key" ON "CompetitionRegistration"("competitionId", "userId");

-- CreateIndex
CREATE INDEX "CompetitionResult_competitionId_matchNumber_idx" ON "CompetitionResult"("competitionId", "matchNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitionResult_teamId_matchNumber_key" ON "CompetitionResult"("teamId", "matchNumber");

-- AddForeignKey
ALTER TABLE "Competition" ADD CONSTRAINT "Competition_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CompetitionTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Competition" ADD CONSTRAINT "Competition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionTemplate" ADD CONSTRAINT "CompetitionTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionTeam" ADD CONSTRAINT "CompetitionTeam_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionTeam" ADD CONSTRAINT "CompetitionTeam_captainId_fkey" FOREIGN KEY ("captainId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionRegistration" ADD CONSTRAINT "CompetitionRegistration_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionRegistration" ADD CONSTRAINT "CompetitionRegistration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionRegistration" ADD CONSTRAINT "CompetitionRegistration_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "CompetitionTeam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionResult" ADD CONSTRAINT "CompetitionResult_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionResult" ADD CONSTRAINT "CompetitionResult_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "CompetitionTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
