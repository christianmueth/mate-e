-- A finished background job the user closed out.
ALTER TABLE "AgentJob" ADD COLUMN "closedAt" TIMESTAMP(3);
