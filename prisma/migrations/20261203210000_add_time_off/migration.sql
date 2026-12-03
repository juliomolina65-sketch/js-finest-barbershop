-- Days off: a barber can take a specific date (or part of it) off without
-- changing their weekly hours. date = shop-local YYYY-MM-DD.
-- CreateTable
CREATE TABLE "TimeOff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "barberId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "allDay" BOOLEAN NOT NULL DEFAULT true,
    "start" TEXT,
    "end" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TimeOff_barberId_fkey" FOREIGN KEY ("barberId") REFERENCES "Barber" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "TimeOff_date_idx" ON "TimeOff"("date");

-- CreateIndex
CREATE UNIQUE INDEX "TimeOff_barberId_date_key" ON "TimeOff"("barberId", "date");
