-- Scheduled instructions and the daily briefing (build guide, Feature 3).
ALTER TABLE "ScheduledInstruction" ADD COLUMN IF NOT EXISTS "title" TEXT;
ALTER TABLE "ScheduledInstruction" ADD COLUMN IF NOT EXISTS "emailEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "ScheduledRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "instructionId" TEXT,
    "projectId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "emailedAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "clickedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduledRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ScheduledRun_userId_createdAt_idx" ON "ScheduledRun"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "ScheduledRun_instructionId_createdAt_idx" ON "ScheduledRun"("instructionId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "ScheduledRun" ADD CONSTRAINT "ScheduledRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ScheduledRun" ADD CONSTRAINT "ScheduledRun_instructionId_fkey" FOREIGN KEY ("instructionId") REFERENCES "ScheduledInstruction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ScheduledRun" ADD CONSTRAINT "ScheduledRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "WorkspaceProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
