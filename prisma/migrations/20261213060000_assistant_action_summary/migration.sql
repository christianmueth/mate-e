-- Central assistant: action cards show a one-line summary; actions remember their project for undo/approve.
ALTER TABLE "AssistantAction" ADD COLUMN IF NOT EXISTS "projectId" TEXT;
ALTER TABLE "AssistantAction" ADD COLUMN IF NOT EXISTS "summary" TEXT;
