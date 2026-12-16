import "server-only";

import type { Prisma } from "@prisma/client";

export const USER_PAGE_SIZE = 25;

export type UserFilters = {
  q: string;
  role: "" | "USER" | "ADMIN";
  plan: "" | "TRIAL" | "INDIVIDUAL" | "AGENCY" | "ENTERPRISE";
  status: "" | "active" | "suspended";
  sort: "newest" | "oldest" | "email";
  page: number;
};

export function parseUserFilters(params: Record<string, string | undefined>): UserFilters {
  const pick = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T) =>
    (allowed as readonly string[]).includes(value ?? "") ? (value as T) : fallback;
  return {
    q: (params.q ?? "").trim().slice(0, 100),
    role: pick(params.role, ["", "USER", "ADMIN"] as const, ""),
    plan: pick(params.plan, ["", "TRIAL", "INDIVIDUAL", "AGENCY", "ENTERPRISE"] as const, ""),
    status: pick(params.status, ["", "active", "suspended"] as const, ""),
    sort: pick(params.sort, ["newest", "oldest", "email"] as const, "newest"),
    page: Math.max(1, Math.floor(Number(params.page)) || 1),
  };
}

export function userWhere(filters: UserFilters): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [];
  if (filters.q) {
    and.push({ OR: [{ email: { contains: filters.q, mode: "insensitive" } }, { name: { contains: filters.q, mode: "insensitive" } }] });
  }
  if (filters.role) and.push({ platformRole: filters.role });
  if (filters.plan) and.push({ billing: { is: { plan: filters.plan } } });
  if (filters.status === "suspended") and.push({ suspendedAt: { not: null } });
  if (filters.status === "active") and.push({ suspendedAt: null });
  return and.length ? { AND: and } : {};
}

export function userOrder(sort: UserFilters["sort"]): Prisma.UserOrderByWithRelationInput {
  return sort === "oldest" ? { createdAt: "asc" } : sort === "email" ? { email: "asc" } : { createdAt: "desc" };
}
