-- People who asked to join, or were added to, the beta program (a card-free Premium trial).
CREATE TABLE "BetaTester" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "userId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BetaTester_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BetaTester_email_key" ON "BetaTester"("email");
CREATE INDEX "BetaTester_userId_idx" ON "BetaTester"("userId");

ALTER TABLE "BetaTester" ADD CONSTRAINT "BetaTester_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
