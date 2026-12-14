-- Drafted documents ("Draft this") are linked to the goal they were written for.
ALTER TABLE "Deck" ADD COLUMN IF NOT EXISTS "taskId" TEXT;
CREATE INDEX IF NOT EXISTS "Deck_userId_taskId_idx" ON "Deck"("userId", "taskId");
