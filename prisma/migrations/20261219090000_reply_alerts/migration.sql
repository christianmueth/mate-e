-- Reply alerts: notify the user when someone they are waiting on replies.
ALTER TABLE "FollowUp" ADD COLUMN "replyNotifiedAt" TIMESTAMP(3);
ALTER TABLE "GmailConnection" ADD COLUMN "notifyReplies" BOOLEAN NOT NULL DEFAULT true;
-- Replies found before this feature were already shown in Mate-E; never email about them.
UPDATE "FollowUp" SET "replyNotifiedAt" = CURRENT_TIMESTAMP WHERE "replyKind" IS NOT NULL;
