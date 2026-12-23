-- Goal context: a running summary on each goal, and files given to the assistant (kept as text).

-- AlterTable
ALTER TABLE "PlanTask" ADD COLUMN IF NOT EXISTS "brief" JSONB;
ALTER TABLE "PlanTask" ADD COLUMN IF NOT EXISTS "briefStaleAt" TIMESTAMP(3);
ALTER TABLE "PlanTask" ADD COLUMN IF NOT EXISTS "briefUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ContextFile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "goalId" TEXT,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "chars" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ContextFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ContextFile_userId_projectId_deletedAt_createdAt_idx" ON "ContextFile"("userId", "projectId", "deletedAt", "createdAt");
CREATE INDEX IF NOT EXISTS "ContextFile_goalId_idx" ON "ContextFile"("goalId");
CREATE INDEX IF NOT EXISTS "PlanTask_briefStaleAt_idx" ON "PlanTask"("briefStaleAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ContextFile_userId_fkey') THEN
    ALTER TABLE "ContextFile" ADD CONSTRAINT "ContextFile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ContextFile_projectId_fkey') THEN
    ALTER TABLE "ContextFile" ADD CONSTRAINT "ContextFile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "WorkspaceProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ContextFile_goalId_fkey') THEN
    ALTER TABLE "ContextFile" ADD CONSTRAINT "ContextFile_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "PlanTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;