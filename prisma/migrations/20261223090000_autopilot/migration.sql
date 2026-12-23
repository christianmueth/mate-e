-- Autopilot: per-user settings and the steps it proposes or makes.
-- Written to be safe to run on a database that already has some of this.

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "autopilotSettings" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE IF NOT EXISTS "AutopilotStep" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "goalId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "problem" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "recoveryKey" TEXT,
    "claimedAt" TIMESTAMP(3),
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "undo" JSONB,
    "outcome" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "AutopilotStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AutopilotStep_userId_status_createdAt_idx" ON "AutopilotStep"("userId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "AutopilotStep_goalId_idx" ON "AutopilotStep"("goalId");
CREATE INDEX IF NOT EXISTS "AutopilotStep_recoveryKey_idx" ON "AutopilotStep"("recoveryKey");
CREATE INDEX IF NOT EXISTS "AutopilotStep_status_createdAt_idx" ON "AutopilotStep"("status", "createdAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AutopilotStep_userId_fkey') THEN
    ALTER TABLE "AutopilotStep" ADD CONSTRAINT "AutopilotStep_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;