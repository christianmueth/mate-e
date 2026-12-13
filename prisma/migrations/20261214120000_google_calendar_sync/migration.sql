-- Two-way Google Calendar sync.
ALTER TABLE "CalendarEvent" ADD COLUMN IF NOT EXISTS "externalSyncedAt" TIMESTAMP(3);
ALTER TABLE "CalendarEvent" ADD COLUMN IF NOT EXISTS "externalUrl" TEXT;
ALTER TABLE "CalendarEvent" ADD COLUMN IF NOT EXISTS "allDay" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "GoogleCalendarSync" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL DEFAULT 'primary',
    "projectId" TEXT,
    "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    "pullEnabled" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'active',
    "lastError" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "syncingUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GoogleCalendarSync_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "GoogleCalendarSync_userId_key" ON "GoogleCalendarSync"("userId");
CREATE INDEX IF NOT EXISTS "GoogleCalendarSync_status_lastSyncedAt_idx" ON "GoogleCalendarSync"("status", "lastSyncedAt");
DO $$ BEGIN
  ALTER TABLE "GoogleCalendarSync" ADD CONSTRAINT "GoogleCalendarSync_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
