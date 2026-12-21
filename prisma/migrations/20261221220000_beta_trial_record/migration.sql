-- The dates of an account's one beta trial, and a record of used trials that outlives the account.
ALTER TABLE "User" ADD COLUMN "betaTrialUsed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "betaTrialStartedAt" TIMESTAMP(3),
ADD COLUMN "betaTrialExpiresAt" TIMESTAMP(3),
ADD COLUMN "betaTrialReminderAt" TIMESTAMP(3);

CREATE TABLE "BetaTrialRecord" (
    "emailHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BetaTrialRecord_pkey" PRIMARY KEY ("emailHash")
);

-- Trials that started before these columns existed.
UPDATE "User" u SET "betaTrialUsed" = true, "betaTrialStartedAt" = b."startedAt", "betaTrialExpiresAt" = b."startedAt" + INTERVAL '30 days'
FROM "BetaTester" b WHERE b."userId" = u."id" AND b."startedAt" IS NOT NULL;

INSERT INTO "BetaTrialRecord" ("emailHash", "usedAt")
SELECT encode(sha256(convert_to(lower("email"), 'UTF8')), 'hex'), "startedAt" FROM "BetaTester" WHERE "startedAt" IS NOT NULL
ON CONFLICT DO NOTHING;
