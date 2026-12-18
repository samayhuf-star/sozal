import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageFrame } from "@/components/marketing/page-frame";
import { BLOG_POSTS, pageMeta, postBySlug } from "@/lib/site";

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = postBySlug(slug);
  if (!post) return {};
  return pageMeta(post.title, post.description, `/blog/${post.slug}`);
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = postBySlug(slug);
  if (!post) notFound();

  return (
    <PageFrame>
      <article className="mx-auto max-w-2xl px-4 pt-14 pb-20 sm:px-6 sm:pt-24">
        <p className="text-xs text-muted-foreground">{formatDate(post.date)}</p>
        <h1 className="mt-3 text-[34px] leading-[1.15] font-semibold tracking-[-0.02em] sm:text-5xl">{post.title}</h1>
        <div className="mt-8 space-y-4 text-base leading-7">
          {post.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
        <Link href="/blog" className="mt-10 inline-flex text-sm text-muted-foreground">All notes</Link>
      </article>
    </PageFrame>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}
