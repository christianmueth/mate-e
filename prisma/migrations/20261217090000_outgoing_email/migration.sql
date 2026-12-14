-- Follow-up nudges sent so far
ALTER TABLE "FollowUp" ADD COLUMN "nudgeCount" INTEGER NOT NULL DEFAULT 0;

-- Emails the user sends or schedules through Gmail
CREATE TABLE "OutgoingEmail" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "followUpId" TEXT,
    "taskId" TEXT,
    "deckId" TEXT,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT,
    "threadId" TEXT,
    "inReplyTo" TEXT,
    "sendAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "checkBackDays" INTEGER,
    "contactName" TEXT,
    "sentAt" TIMESTAMP(3),
    "gmailMessageId" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutgoingEmail_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OutgoingEmail_status_sendAt_idx" ON "OutgoingEmail"("status", "sendAt");
CREATE INDEX "OutgoingEmail_userId_followUpId_idx" ON "OutgoingEmail"("userId", "followUpId");
CREATE INDEX "OutgoingEmail_userId_deckId_idx" ON "OutgoingEmail"("userId", "deckId");

ALTER TABLE "OutgoingEmail" ADD CONSTRAINT "OutgoingEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
