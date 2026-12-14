-- Plans and entitlements (build guide, billing tiers). Edit rows to change tiers.
CREATE TABLE IF NOT EXISTS "Plan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceCents" INTEGER,
    "annualPriceCents" INTEGER,
    "aiRequestsPerDay" INTEGER NOT NULL,
    "features" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- The guide's suggested starting gates. null = unlimited.
INSERT INTO "Plan" ("id", "name", "priceCents", "annualPriceCents", "aiRequestsPerDay", "features", "updatedAt") VALUES
  ('free', 'Free', 0, 0, 5,
   '{"projects": 2, "memoryDays": 7, "briefing": "weekly", "calendarSync": false, "followUps": 3, "scheduledInstructions": 1}', CURRENT_TIMESTAMP),
  ('premium', 'Premium', NULL, NULL, 100,
   '{"projects": null, "memoryDays": null, "briefing": "daily", "calendarSync": true, "followUps": null, "scheduledInstructions": 10}', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
