-- Rewards / check-in card: one card per customer (private link token, 10 stamps,
-- 5th visit 50% off, 10th free, referral codes) and its check-in requests.
-- CreateTable
CREATE TABLE "RewardCard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "stamps" INTEGER NOT NULL DEFAULT 0,
    "lifetimeVisits" INTEGER NOT NULL DEFAULT 0,
    "lifetimeBonus" INTEGER NOT NULL DEFAULT 0,
    "halfOffBanked" INTEGER NOT NULL DEFAULT 0,
    "freeBanked" INTEGER NOT NULL DEFAULT 0,
    "referralCode" TEXT NOT NULL,
    "phoneKey" TEXT,
    "referredById" TEXT,
    "referralCredited" BOOLEAN NOT NULL DEFAULT false,
    "linkEmailedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RewardCard_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RewardCard_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "RewardCard" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CheckIn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cardId" TEXT NOT NULL,
    "barberId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "stampsAdded" INTEGER NOT NULL DEFAULT 0,
    "reward" TEXT NOT NULL DEFAULT 'NONE',
    "source" TEXT NOT NULL DEFAULT 'CUSTOMER',
    "dayKey" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME,
    CONSTRAINT "CheckIn_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "RewardCard" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CheckIn_barberId_fkey" FOREIGN KEY ("barberId") REFERENCES "Barber" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "RewardCard_customerId_key" ON "RewardCard"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "RewardCard_token_key" ON "RewardCard"("token");

-- CreateIndex
CREATE UNIQUE INDEX "RewardCard_referralCode_key" ON "RewardCard"("referralCode");

-- CreateIndex
CREATE INDEX "RewardCard_phoneKey_idx" ON "RewardCard"("phoneKey");

-- CreateIndex
CREATE INDEX "RewardCard_referredById_idx" ON "RewardCard"("referredById");

-- CreateIndex
CREATE INDEX "CheckIn_cardId_status_idx" ON "CheckIn"("cardId", "status");

-- CreateIndex
CREATE INDEX "CheckIn_status_barberId_idx" ON "CheckIn"("status", "barberId");

-- CreateIndex
CREATE INDEX "CheckIn_decidedAt_idx" ON "CheckIn"("decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CheckIn_cardId_dayKey_key" ON "CheckIn"("cardId", "dayKey");

