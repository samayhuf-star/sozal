import "server-only";

import { prisma } from "@/lib/db";
import { dayKey, shiftDayKey } from "@/lib/time";
import type { ChannelPayload } from "@/lib/youtube/channel";
import { buildTrends, channelMetrics, TREND_KEYS, TREND_LOOKBACK_DAYS, TREND_TIMEZONE, type ChannelMetrics, type ChannelTrends } from "@/lib/youtube/channel-trend";

const asDate = (day: string) => new Date(day + "T00:00:00.000Z");

/** Keep this sync as the day's latest reading. Never fails a sync: the channel page matters more than its history. */
export async function recordChannelDay(data: ChannelPayload): Promise<void> {
  try {
    const known = Object.fromEntries(Object.entries(channelMetrics(data)).filter(([, value]) => value !== null)) as Partial<Record<keyof ChannelMetrics, number>>;
    if (Object.keys(known).length === 0) return;
    const day = asDate(dayKey(new Date(data.syncedAt), TREND_TIMEZONE));
    await prisma.youtubeChannelDaily.upsert({
      where: { channelKey_day: { channelKey: data.key, day } },
      create: { channelKey: data.key, day, ...known },
      update: known,
    });
  } catch (error) {
    console.warn("[sozal] channel day not recorded", data.key, error instanceof Error ? error.message : error);
  }
}

/** Change against the last reading of yesterday (or the newest earlier one within a week). Null when history cannot be read. */
export async function loadChannelTrends(data: ChannelPayload): Promise<ChannelTrends | null> {
  try {
    const today = dayKey(new Date(data.syncedAt), TREND_TIMEZONE);
    const row = await prisma.youtubeChannelDaily.findFirst({
      where: { channelKey: data.key, day: { lt: asDate(today), gte: asDate(shiftDayKey(today, -TREND_LOOKBACK_DAYS, TREND_TIMEZONE)) } },
      orderBy: { day: "desc" },
    });
    const earlier = row ? { day: row.day.toISOString().slice(0, 10), metrics: Object.fromEntries(TREND_KEYS.map((key) => [key, row[key]])) as ChannelMetrics } : null;
    return buildTrends(channelMetrics(data), earlier, shiftDayKey(today, -1, TREND_TIMEZONE));
  } catch (error) {
    console.warn("[sozal] channel trends unavailable", data.key, error instanceof Error ? error.message : error);
    return null;
  }
}
