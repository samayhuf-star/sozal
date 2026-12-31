-- Daily channel numbers for the "since yesterday" arrows in My Channels (additive only).
CREATE TABLE "YoutubeChannelDaily" (
    "id" TEXT NOT NULL,
    "channelKey" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "subscribers" INTEGER,
    "totalViews" INTEGER,
    "totalVideos" INTEGER,
    "shorts" INTEGER,
    "playlists" INTEGER,
    "engagement" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YoutubeChannelDaily_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "YoutubeChannelDaily_channelKey_day_key" ON "YoutubeChannelDaily"("channelKey", "day");

-- Length and Short/long type per YouTube video, looked up once (additive only).
CREATE TABLE "YoutubeVideoLength" (
    "videoId" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL,
    "isShort" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YoutubeVideoLength_pkey" PRIMARY KEY ("videoId")
);
