-- What replies meant, and when they said they'd answer
ALTER TABLE "FollowUp" ADD COLUMN "replyKind" TEXT;
ALTER TABLE "FollowUp" ADD COLUMN "replyNote" TEXT;
ALTER TABLE "FollowUp" ADD COLUMN "expectedBy" TIMESTAMP(3);
ALTER TABLE "FollowUp" ADD COLUMN "replyCheckedThrough" TIMESTAMP(3);

-- Suggestions from sent mail (opt-in)
ALTER TABLE "GmailConnection" ADD COLUMN "discoverSentMail" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "GmailConnection" ADD COLUMN "lastDiscoveredAt" TIMESTAMP(3);

CREATE TABLE "FollowUpSuggestion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "contactName" TEXT,
    "contactEmail" TEXT NOT NULL,
    "subject" TEXT,
    "reason" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "waitDays" INTEGER NOT NULL DEFAULT 3,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "followUpId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpSuggestion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FollowUpSuggestion_userId_messageId_key" ON "FollowUpSuggestion"("userId", "messageId");
CREATE INDEX "FollowUpSuggestion_userId_status_idx" ON "FollowUpSuggestion"("userId", "status");

ALTER TABLE "FollowUpSuggestion" ADD CONSTRAINT "FollowUpSuggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
