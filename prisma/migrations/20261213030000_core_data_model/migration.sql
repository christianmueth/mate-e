-- Core data model (build guide): many projects per user, task fields, memory,
-- assistant action log, scheduled instructions, goals, follow-ups and AI run logging.

-- DropIndex
DROP INDEX "public"."WorkspaceProject_userId_key";

-- AlterTable
ALTER TABLE "public"."User" ADD COLUMN     "activeProjectId" TEXT;

-- AlterTable
ALTER TABLE "public"."WorkspaceProject" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "goal" TEXT,
ADD COLUMN     "goalId" TEXT,
ADD COLUMN     "parentId" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "summary" TEXT,
ADD COLUMN     "summaryUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "targetDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "public"."CalendarEvent" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "etag" TEXT,
ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "externalSource" TEXT;

-- AlterTable
ALTER TABLE "public"."PlanTask" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "dependsOnId" TEXT,
ADD COLUMN     "estimateMinutes" INTEGER,
ADD COLUMN     "parentId" TEXT,
ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "recurrenceRule" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'user';

-- CreateTable
CREATE TABLE "public"."FollowUp" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "contactEmail" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'email',
    "lastContactAt" TIMESTAMP(3),
    "waitUntil" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProjectMemory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "sourceRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ProjectMemory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AssistantAction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "runId" TEXT,
    "tool" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssistantAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ScheduledInstruction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "instruction" TEXT NOT NULL,
    "schedule" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL DEFAULT 'UTC',
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "kind" TEXT NOT NULL DEFAULT 'custom',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ScheduledInstruction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Goal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "why" TEXT,
    "targetDate" TIMESTAMP(3),
    "metric" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Goal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AiRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "projectId" TEXT,
    "feature" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'chat',
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "costUsd" DECIMAL(12,6),
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "accepted" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FollowUp_userId_status_waitUntil_idx" ON "public"."FollowUp"("userId", "status", "waitUntil");

-- CreateIndex
CREATE INDEX "FollowUp_taskId_idx" ON "public"."FollowUp"("taskId");

-- CreateIndex
CREATE INDEX "ProjectMemory_userId_projectId_deletedAt_createdAt_idx" ON "public"."ProjectMemory"("userId", "projectId", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantAction_userId_createdAt_idx" ON "public"."AssistantAction"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantAction_runId_idx" ON "public"."AssistantAction"("runId");

-- CreateIndex
CREATE INDEX "AssistantAction_userId_status_idx" ON "public"."AssistantAction"("userId", "status");

-- CreateIndex
CREATE INDEX "ScheduledInstruction_enabled_nextRunAt_idx" ON "public"."ScheduledInstruction"("enabled", "nextRunAt");

-- CreateIndex
CREATE INDEX "ScheduledInstruction_userId_idx" ON "public"."ScheduledInstruction"("userId");

-- CreateIndex
CREATE INDEX "Goal_userId_status_idx" ON "public"."Goal"("userId", "status");

-- CreateIndex
CREATE INDEX "AiRun_userId_createdAt_idx" ON "public"."AiRun"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AiRun_feature_createdAt_idx" ON "public"."AiRun"("feature", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_activeProjectId_key" ON "public"."User"("activeProjectId");

-- CreateIndex
CREATE INDEX "WorkspaceProject_userId_deletedAt_updatedAt_idx" ON "public"."WorkspaceProject"("userId", "deletedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "WorkspaceProject_goalId_idx" ON "public"."WorkspaceProject"("goalId");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarEvent_userId_externalSource_externalId_key" ON "public"."CalendarEvent"("userId", "externalSource", "externalId");

-- CreateIndex
CREATE INDEX "PlanTask_projectId_status_position_idx" ON "public"."PlanTask"("projectId", "status", "position");

-- CreateIndex
CREATE INDEX "PlanTask_parentId_idx" ON "public"."PlanTask"("parentId");

-- AddForeignKey
ALTER TABLE "public"."User" ADD CONSTRAINT "User_activeProjectId_fkey" FOREIGN KEY ("activeProjectId") REFERENCES "public"."WorkspaceProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WorkspaceProject" ADD CONSTRAINT "WorkspaceProject_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "public"."WorkspaceProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WorkspaceProject" ADD CONSTRAINT "WorkspaceProject_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "public"."Goal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PlanTask" ADD CONSTRAINT "PlanTask_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "public"."PlanTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PlanTask" ADD CONSTRAINT "PlanTask_dependsOnId_fkey" FOREIGN KEY ("dependsOnId") REFERENCES "public"."PlanTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FollowUp" ADD CONSTRAINT "FollowUp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FollowUp" ADD CONSTRAINT "FollowUp_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "public"."PlanTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ProjectMemory" ADD CONSTRAINT "ProjectMemory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ProjectMemory" ADD CONSTRAINT "ProjectMemory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."WorkspaceProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AssistantAction" ADD CONSTRAINT "AssistantAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AssistantAction" ADD CONSTRAINT "AssistantAction_runId_fkey" FOREIGN KEY ("runId") REFERENCES "public"."AiRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ScheduledInstruction" ADD CONSTRAINT "ScheduledInstruction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ScheduledInstruction" ADD CONSTRAINT "ScheduledInstruction_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."WorkspaceProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Goal" ADD CONSTRAINT "Goal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AiRun" ADD CONSTRAINT "AiRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AiRun" ADD CONSTRAINT "AiRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."WorkspaceProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: each existing user's single project becomes their active project.
UPDATE "public"."User" AS u
SET "activeProjectId" = p."id"
FROM "public"."WorkspaceProject" AS p
WHERE p."userId" = u."id" AND u."activeProjectId" IS NULL;
