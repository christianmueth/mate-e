-- Scope workspace context, boards, chat history and captures to a project.
ALTER TABLE "ReasoningRun" ADD COLUMN IF NOT EXISTS "projectId" TEXT;
ALTER TABLE "Deck" ADD COLUMN IF NOT EXISTS "projectId" TEXT;

-- Assistant turns already record their project in metadata.
UPDATE "ReasoningRun"
SET "projectId" = "metadata"->>'projectId'
WHERE "projectId" IS NULL
  AND "origin" = 'central_assistant'
  AND "metadata" ? 'projectId';

-- Everything older predates multiple projects: it belongs to the user's first project.
WITH first_project AS (
  SELECT DISTINCT ON ("userId") "userId", "id"
  FROM "WorkspaceProject"
  WHERE "deletedAt" IS NULL
  ORDER BY "userId", "createdAt" ASC, "id" ASC
)
UPDATE "ReasoningRun" r
SET "projectId" = fp."id"
FROM first_project fp
WHERE r."userId" = fp."userId" AND r."projectId" IS NULL;

WITH first_project AS (
  SELECT DISTINCT ON ("userId") "userId", "id"
  FROM "WorkspaceProject"
  WHERE "deletedAt" IS NULL
  ORDER BY "userId", "createdAt" ASC, "id" ASC
)
UPDATE "Deck" d
SET "projectId" = fp."id"
FROM first_project fp
WHERE d."userId" = fp."userId" AND d."projectId" IS NULL;

CREATE INDEX IF NOT EXISTS "Deck_userId_projectId_createdAt_idx" ON "Deck"("userId", "projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "ReasoningRun_userId_projectId_mode_createdAt_idx" ON "ReasoningRun"("userId", "projectId", "mode", "createdAt");
