import type { Metadata } from "next";
import Link from "next/link";

import { PageFrame, PageIntro } from "@/components/marketing/page-frame";
import { BLOG_POSTS, pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta(
  "Blog",
  "Short notes on planning a week of posts without spending the week on it.",
  "/blog",
);

export default function BlogPage() {
  return (
    <PageFrame>
      <PageIntro
        eyebrow="Blog"
        title="Notes on a quieter week."
        sub="Three short pieces on planning posts. No course. No funnel."
      />
      <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-4 pb-20 sm:px-6">
        {BLOG_POSTS.map((post) => (
          <article key={post.slug} className="rounded-[20px] bg-secondary p-6 sm:p-8">
            <p className="text-xs text-muted-foreground">{formatDate(post.date)}</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">
              <Link href={`/blog/${post.slug}`}>{post.title}</Link>
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{post.paragraphs[0]}</p>
            <Link href={`/blog/${post.slug}`} className="mt-4 inline-flex text-sm font-medium">Read note</Link>
          </article>
        ))}
      </div>
    </PageFrame>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}
