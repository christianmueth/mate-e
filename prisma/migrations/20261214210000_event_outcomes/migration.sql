-- Check-offs for goal events: done / missed per occurrence date.
ALTER TABLE "CalendarEvent" ADD COLUMN IF NOT EXISTS "outcomes" JSONB NOT NULL DEFAULT '{}';
