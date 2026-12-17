-- The user can pick which Gmail thread a follow-up's nudges reply in (or start a new email).
ALTER TABLE "FollowUp" ADD COLUMN "gmailThreadManual" BOOLEAN NOT NULL DEFAULT false;
