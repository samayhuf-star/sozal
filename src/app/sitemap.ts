import type { MetadataRoute } from "next";

import { appUrl } from "@/lib/env";
import { BLOG_POSTS } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = appUrl();
  const paths = [
    "",
    "/features",
    "/pricing",
    "/about",
    "/contact",
    "/blog",
    ...BLOG_POSTS.map((post) => `/blog/${post.slug}`),
    "/changelog",
    "/security",
    "/privacy",
    "/terms",
    "/refund",
    "/login",
  ];
  return paths.map((path) => ({
    url: `${base}${path || "/"}`,
    changeFrequency: path === "" || path === "/pricing" || path === "/blog" ? "weekly" : "monthly",
    priority: path === "" ? 1 : path === "/pricing" || path === "/features" ? 0.8 : 0.6,
  }));
}
