-- Readable capture (briefing) addresses: /briefings/<slug>. Existing captures get a slug
-- the first time they are opened.
ALTER TABLE "Deck" ADD COLUMN IF NOT EXISTS "slug" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Deck_userId_slug_key" ON "Deck"("userId", "slug");
