-- What a capture is and what went into it.
ALTER TABLE "Deck" ADD COLUMN IF NOT EXISTS "kind" TEXT;
ALTER TABLE "Deck" ADD COLUMN IF NOT EXISTS "made" TEXT[] DEFAULT ARRAY[]::TEXT[];
