-- Gmail for follow-ups: the connection, and how a follow-up's reply was found.
CREATE TABLE IF NOT EXISTS "GmailConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "account" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "lastError" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "checkingUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GmailConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GmailConnection_userId_key" ON "GmailConnection"("userId");
CREATE INDEX IF NOT EXISTS "GmailConnection_status_lastCheckedAt_idx" ON "GmailConnection"("status", "lastCheckedAt");

DO $$ BEGIN
  ALTER TABLE "GmailConnection" ADD CONSTRAINT "GmailConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "repliedAt" TIMESTAMP(3);
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "replySource" TEXT;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "replySeenAt" TIMESTAMP(3);
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "gmailThreadId" TEXT;
