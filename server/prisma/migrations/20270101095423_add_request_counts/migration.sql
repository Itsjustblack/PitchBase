-- CreateTable
CREATE TABLE "request_counts" (
    "hour" TIMESTAMPTZ NOT NULL,
    "ok" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "request_counts_pkey" PRIMARY KEY ("hour")
);


ALTER TABLE "request_counts" ENABLE ROW LEVEL SECURITY;
