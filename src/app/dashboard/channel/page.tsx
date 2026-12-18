import type { Metadata } from "next";

import { ChannelHub } from "@/components/channel/channel-hub";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My Channel" };

export default function ChannelPage() {
  return <ChannelHub />;
}
