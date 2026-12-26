-- Slide pictures kept in the database when the Blob store can't take them.

-- CreateTable
CREATE TABLE IF NOT EXISTS "SlidePicture" (
    "id" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SlidePicture_pkey" PRIMARY KEY ("id")
);
