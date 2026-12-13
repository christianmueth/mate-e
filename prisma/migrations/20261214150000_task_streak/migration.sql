-- Habit streaks on recurring tasks (build guide, Feature 6).
ALTER TABLE "PlanTask" ADD COLUMN IF NOT EXISTS "streak" INTEGER NOT NULL DEFAULT 0;
