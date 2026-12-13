-- Project memory: remember when a project was last opened, for the welcome-back recap.
ALTER TABLE "WorkspaceProject" ADD COLUMN IF NOT EXISTS "lastOpenedAt" TIMESTAMP(3);
