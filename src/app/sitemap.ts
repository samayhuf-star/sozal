import type { MetadataRoute } from "next";

import { appUrl } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = appUrl();
  const paths = ["", "/pricing", "/contact", "/privacy", "/terms", "/login"];
  return paths.map((path) => ({
    url: `${base}${path || "/"}`,
    changeFrequency: path === "" || path === "/pricing" ? "weekly" : "monthly",
    priority: path === "" ? 1 : 0.7,
  }));
}
