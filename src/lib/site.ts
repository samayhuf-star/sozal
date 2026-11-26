import type { Metadata } from "next";

export const SUPPORT_EMAIL = "samayhuf@gmail.com";
export const ENTITY_NAME = "Rizwiz Enterprises";
export const ENTITY_PLACE = "Delhi, India";

export interface NavLink {
  href: string;
  label: string;
}

export interface NavGroup {
  label: string;
  links: NavLink[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/changelog", label: "Changelog" },
      { href: "/security", label: "Security" },
    ],
  },
  {
    label: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/blog", label: "Blog" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    label: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
      { href: "/refund", label: "Refunds" },
    ],
  },
];

export interface BlogPost {
  slug: string;
  title: string;
  date: string;
  description: string;
  paragraphs: string[];
}

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: "write-the-week-on-sunday",
    title: "Write the week on Sunday",
    date: "2026-11-18",
    description: "A quiet hour beats five rushed mornings.",
    paragraphs: [
      "Pick one hour before the week starts. Open the calendar and place the posts you already know you want: the launch, the reminder, the thing you keep forgetting on Thursday.",
      "Leave two gaps. A week that is full on Sunday has nowhere to put the photo you take on Wednesday.",
      "Then stop. The point of the hour is that Monday morning is for the work, not for remembering what you meant to post.",
    ],
  },
  {
    slug: "one-caption-then-the-exceptions",
    title: "One caption, then the exceptions",
    date: "2026-11-20",
    description: "Write it once. Change a line only where a network needs it.",
    paragraphs: [
      "Start with the sentence you would say out loud. That is the caption every account can share.",
      "Then look once at the short ones. X wants fewer words. A YouTube title is not a caption. Change those, and leave the rest alone.",
      "If you rewrite the whole post for every network, you will not finish the week. The exceptions are the point. The rest should match.",
    ],
  },
  {
    slug: "leave-a-gap-before-you-launch",
    title: "Leave a gap before you launch",
    date: "2026-11-24",
    description: "Schedule the announcement a little early, then read it once more.",
    paragraphs: [
      "Put the launch on the calendar the day before, not the minute you finish the file. A night is enough to notice a wrong link or a name you spelled twice.",
      "Check the account chips. The post should go to the brand you meant, not the one you had open last.",
      "If something still feels off in the morning, drag it to later. The time of day can stay. The day does not have to.",
    ],
  },
];

export function postBySlug(slug: string) {
  return BLOG_POSTS.find((post) => post.slug === slug);
}

export function pageMeta(title: string, description: string, path: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, type: "website" },
    twitter: { card: "summary", title, description },
  };
}
