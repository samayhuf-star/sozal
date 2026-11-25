export const comparisonRows = [
  {
    label: "How you are billed",
    postly: "One plan per owner. The plan includes 1, 3, or 10 workspaces. Not per social account.",
    buffer: "Per channel. Buffer’s pricing FAQ says a channel is one social account, and you pay per channel rather than per brand.",
    hootsuite: "Per user (seat). Hootsuite says you can buy additional seats.",
    later: "Per plan, organized as Social Sets. Later’s pricing page says a Social Set includes one profile of each network it supports.",
  },
  {
    label: "Public starting paid price (USD)",
    postly: "Individual is $9/month, or $90/year.",
    buffer: "Essentials is listed at $5 per channel per month when billed yearly ($60 per channel per year). Team is $10 per channel per month billed yearly ($120 per year). Free is $0.",
    hootsuite: "Standard is listed at $99 per user per month. The page says displayed prices are based on annual billing and exclude tax.",
    later: "Later lists Starter, Growth, and Scale. Confirm the current amounts on later.com/pricing. The public page checked on 25 Nov 2026 did not show those three base prices.",
  },
  {
    label: "Trial",
    postly: "7 days.",
    buffer: "The pricing page offers a 14-day trial on Essentials and Team.",
    hootsuite: "14 days. Hootsuite says trial accounts have daily posting limits.",
    later: "The pricing page headline says “Free for 14 days.”",
  },
  {
    label: "More than one account on the same network",
    postly: "Yes. A workspace can hold up to 10 accounts, including several on one network.",
    buffer: "Yes, as separate channels. Each channel is billed.",
    hootsuite: "Standard includes up to 10 social accounts. Professional and above are listed as unlimited social accounts. Hootsuite does not say, on the page we reviewed, whether two accounts must be different networks.",
    later: "A Social Set includes one of each supported profile. A second account on the same network needs another Social Set. Starter’s FAQ example is one Instagram and one TikTok.",
  },
  {
    label: "Team",
    postly: "Owner, admin, editor, and viewer on every plan. The plan caps workspaces, not seats.",
    buffer: "Free and Essentials list 1 user. Team lists unlimited team members, access levels, and approval workflows.",
    hootsuite: "Sold per user. Advanced lists content approval. Standard is described as 1+ seats.",
    later: "The FAQ says Starter is limited to 1 user, and additional users are $5 each on paid plans. The same page also lists extra users at $3.75 USD/month.",
  },
  {
    label: "Public API",
    postly: "Not yet. Scheduling is in the product today. A public API is planned.",
    buffer: "The pricing page lists API access on Free, Essentials, and Team, with request caps that differ by plan.",
    hootsuite: "Not stated on the pricing comparison we reviewed.",
    later: "Not stated on the pricing page we reviewed.",
  },
] as const;

export const comparisonSources = [
  { name: "Buffer pricing", url: "https://buffer.com/pricing", note: "Retrieved 25 Nov 2026. Free: up to 3 channels and 10 scheduled posts per channel. Annual billing is described as saving two months, and the FAQ also calls annual billing a 20% discount." },
  { name: "Hootsuite pricing", url: "https://www.hootsuite.com/pricing", note: "Retrieved 25 Nov 2026. Professional is listed at $199 per user/month and Advanced at $399 per user/month, on the same annual-billing basis as Standard." },
  { name: "Later pricing", url: "https://later.com/pricing/", note: "Retrieved 25 Nov 2026. Annual billing saves 25%. A Social Set is one each of Instagram, Facebook, TikTok, Pinterest, LinkedIn, YouTube, Threads, and Snapchat. Starter schedules up to 30 posts per profile per month. Prices are USD and tax is extra." },
];
