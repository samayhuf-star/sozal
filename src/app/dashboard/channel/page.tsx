import type { Metadata } from "next";

import { ChannelHub } from "@/components/channel/channel-hub";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My Channels" };

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function ChannelPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const channel = one(params.channel);
  const channelKey = channel && /^(acct|pub):[A-Za-z0-9_-]{6,40}$/.test(channel) ? channel : null;
  const reason = one(params.reason);
  return (
    // Keyed so switching channels starts a clean load (stats, tabs, selection, insights).
    <ChannelHub
      key={channelKey ?? "default"}
      channelKey={channelKey}
      openAdd={one(params.add) === "1"}
      notice={{ added: one(params.added), connected: one(params.connected), network: one(params.network), reason: reason ? reason.slice(0, 120) : undefined }}
    />
  );
}
