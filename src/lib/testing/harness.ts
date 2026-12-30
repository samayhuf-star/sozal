/**
 * Test-only helpers: run server modules (publisher, account sync, API routes) without a database or network.
 * `stubModules` replaces imports by their exact specifier; `FakeDb` is a small in-memory stand-in for the Prisma client
 * covering the queries those modules use. Call stubModules before importing the module under test.
 */
import Module from "node:module";

type Row = Record<string, unknown>;
type Args = Record<string, unknown>;

const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };

export function stubModules(stubs: Record<string, unknown>) {
  const original = loader._load;
  const all: Record<string, unknown> = { "server-only": {}, ...stubs };
  loader._load = function (request: string, ...rest: unknown[]) {
    if (Object.prototype.hasOwnProperty.call(all, request)) return all[request];
    return original.call(this, request, ...rest);
  };
}

type Relation = { model: string; many: boolean; from: string; to: string };
const RELATIONS: Record<string, Record<string, Relation>> = {
  post: {
    workspace: { model: "workspace", many: false, from: "workspaceId", to: "id" },
    author: { model: "user", many: false, from: "authorId", to: "id" },
    targets: { model: "postTarget", many: true, from: "id", to: "postId" },
    media: { model: "postMedia", many: true, from: "id", to: "postId" },
  },
  postTarget: {
    post: { model: "post", many: false, from: "postId", to: "id" },
    socialAccount: { model: "socialAccount", many: false, from: "socialAccountId", to: "id" },
  },
  postMedia: { mediaAsset: { model: "mediaAsset", many: false, from: "mediaAssetId", to: "id" } },
  socialAccount: {
    workspace: { model: "workspace", many: false, from: "workspaceId", to: "id" },
    targets: { model: "postTarget", many: true, from: "id", to: "socialAccountId" },
  },
  workspace: { accounts: { model: "socialAccount", many: true, from: "id", to: "workspaceId" } },
  autopilotBatch: { workspace: { model: "workspace", many: false, from: "workspaceId", to: "id" } },
  workspaceMember: { user: { model: "user", many: false, from: "userId", to: "id" } },
};

const DEFAULTS: Record<string, () => Row> = {
  post: () => ({
    title: null, caption: "", status: "DRAFT", timezone: "UTC", scheduledAt: null, publishedAt: null, countedAt: null, postformePostId: null, sendAttemptedAt: null, jobId: null,
    failureReason: null, dismissedAt: null, failureDismissedAt: null, authorId: null, createdAt: new Date(), updatedAt: new Date(),
  }),
  postTarget: () => ({ captionOverride: null, linkUrl: null, status: "PENDING", failureReason: null, platformUrl: null }),
  socialAccount: () => ({
    platform: "FACEBOOK", postformeAccountId: null, displayName: "", username: "", avatarUrl: null, health: "HEALTHY", healthDetail: null,
    disconnectedAt: null, tokenExpiresAt: null, loginFailedAt: null, healthCheckedAt: null, createdAt: new Date(),
  }),
  workspace: () => ({ name: "Brand", slug: "brand", timezone: "UTC", autopilotAutoApprove: false, usagePeriodStart: new Date(), postsThisPeriod: 0, createdAt: new Date() }),
  mediaAsset: () => ({ kind: "IMAGE", status: "ready", publicUrl: null }),
  user: () => ({ suspendedAt: null }),
};

const plain = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !(value instanceof Date) && !Array.isArray(value);
const comparable = (value: unknown) => (value instanceof Date ? value.getTime() : (value ?? null));

export class FakeDb {
  tables: Record<string, Row[]> = {};
  private nextId = 1;

  rows(model: string) {
    return (this.tables[model] ??= []);
  }

  add(model: string, data: Row): Row {
    const row: Row = { id: `${model}_${this.nextId++}`, ...(DEFAULTS[model]?.() ?? {}), ...data };
    this.checkUnique(model, row, row);
    this.rows(model).push(row);
    return row;
  }

  /** The one constraint the publisher depends on: a post targets an account once. */
  private checkUnique(model: string, row: Row, next: Row) {
    if (model !== "postTarget") return;
    if (this.rows(model).some((other) => other !== row && other.postId === next.postId && other.socialAccountId === next.socialAccountId)) {
      throw new Error("Unique constraint failed on the fields: (`postId`,`socialAccountId`)");
    }
  }

  get(model: string, id: string): Row {
    const row = this.rows(model).find((item) => item.id === id);
    if (!row) throw new Error(`No ${model} ${id}`);
    return row;
  }

  private related(model: string, row: Row, relation: Relation) {
    return this.rows(relation.model).filter((item) => comparable(item[relation.to]) === comparable(row[relation.from]) && comparable(row[relation.from]) !== null);
  }

  private matchesValue(actual: unknown, wanted: unknown): boolean {
    if (!plain(wanted)) return comparable(actual) === comparable(wanted);
    const value = comparable(actual) as string | number | null;
    return Object.entries(wanted).every(([op, raw]) => {
      if (raw === undefined || op === "mode") return true;
      const other = comparable(raw) as string | number;
      switch (op) {
        case "equals": return value === other;
        case "not": return raw === null ? value !== null : value !== null && !this.matchesValue(actual, raw);
        case "in": return (raw as unknown[]).map(comparable).includes(value);
        case "notIn": return value !== null && !(raw as unknown[]).map(comparable).includes(value);
        case "lt": return value !== null && value < other;
        case "lte": return value !== null && value <= other;
        case "gt": return value !== null && value > other;
        case "gte": return value !== null && value >= other;
        case "startsWith": return String(value ?? "").startsWith(String(raw));
        default: throw new Error(`FakeDb: unsupported filter "${op}"`);
      }
    });
  }

  matches(model: string, row: Row, where: Row | undefined): boolean {
    if (!where) return true;
    return Object.entries(where).every(([key, wanted]) => {
      if (wanted === undefined) return true;
      if (key === "AND") return [wanted].flat().every((item) => this.matches(model, row, item as Row));
      if (key === "OR") return (wanted as Row[]).some((item) => this.matches(model, row, item));
      if (key === "NOT") return ![wanted].flat().some((item) => this.matches(model, row, item as Row));
      const relation = RELATIONS[model]?.[key];
      if (!relation) return this.matchesValue(row[key], wanted);
      const others = this.related(model, row, relation);
      if (!relation.many) return others.length > 0 && this.matches(relation.model, others[0], wanted as Row);
      const { some, none, every } = wanted as { some?: Row; none?: Row; every?: Row };
      return (
        (!some || others.some((item) => this.matches(relation.model, item, some))) &&
        (!none || !others.some((item) => this.matches(relation.model, item, none))) &&
        (!every || others.every((item) => this.matches(relation.model, item, every)))
      );
    });
  }

  private sorted(rows: Row[], orderBy: unknown) {
    const keys = [orderBy ?? []].flat() as Row[];
    return [...rows].sort((a, b) => {
      for (const key of keys) {
        const [field, direction] = Object.entries(key)[0];
        const left = comparable(a[field]) as number;
        const right = comparable(b[field]) as number;
        if (left !== right) return (left < right ? -1 : 1) * (direction === "desc" ? -1 : 1);
      }
      return 0;
    });
  }

  private load(model: string, row: Row, args: Args | undefined): Row {
    const out: Row = { ...row };
    for (const [key, spec] of Object.entries({ ...((args?.include as Row) ?? {}), ...((args?.select as Row) ?? {}) })) {
      const relation = RELATIONS[model]?.[key];
      if (!relation || !spec) continue;
      const inner = plain(spec) ? (spec as Args) : {};
      const others = this.sorted(this.related(model, row, relation).filter((item) => this.matches(relation.model, item, inner.where as Row)), inner.orderBy);
      out[key] = relation.many ? others.map((item) => this.load(relation.model, item, inner)) : others[0] ? this.load(relation.model, others[0], inner) : null;
    }
    return out;
  }

  private write(model: string, row: Row, data: Row) {
    this.checkUnique(model, row, { ...row, ...data });
    if ("updatedAt" in row) row.updatedAt = new Date();
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      row[key] = plain(value) && "increment" in value ? Number(row[key] ?? 0) + Number(value.increment) : value;
    }
  }

  private model(model: string) {
    const find = (args: Args = {}) => this.sorted(this.rows(model).filter((row) => this.matches(model, row, args.where as Row)), args.orderBy);
    const first = async (args: Args) => {
      const row = find(args)[0];
      return row ? this.load(model, row, args) : null;
    };
    return {
      findUnique: first,
      findUniqueOrThrow: async (args: Args) => {
        const row = await first(args);
        if (!row) throw new Error(`FakeDb: no ${model} found`);
        return row;
      },
      findFirst: first,
      findMany: async (args: Args = {}) => find(args).slice(0, (args.take as number) ?? undefined).map((row) => this.load(model, row, args)),
      count: async (args: Args = {}) => find(args).length,
      create: async (args: Args) => this.load(model, this.add(model, args.data as Row), args),
      createMany: async (args: Args) => {
        for (const data of args.data as Row[]) this.add(model, data);
        return { count: (args.data as Row[]).length };
      },
      update: async (args: Args) => {
        const row = find(args)[0];
        if (!row) throw new Error(`FakeDb: no ${model} to update`);
        this.write(model, row, args.data as Row);
        return this.load(model, row, args);
      },
      updateMany: async (args: Args) => {
        const rows = find(args);
        for (const row of rows) this.write(model, row, args.data as Row);
        return { count: rows.length };
      },
      delete: async (args: Args) => {
        const row = find(args)[0];
        if (!row) throw new Error(`FakeDb: no ${model} to delete`);
        this.tables[model] = this.rows(model).filter((item) => item !== row);
        return row;
      },
      deleteMany: async (args: Args = {}) => {
        const rows = new Set(find(args));
        this.tables[model] = this.rows(model).filter((item) => !rows.has(item));
        return { count: rows.size };
      },
    };
  }

  /** The object to hand out as `prisma`. */
  client(): Record<string, unknown> {
    const client: Record<string, unknown> = new Proxy(
      {},
      {
        get: (_target, key) => {
          if (key === "$transaction") return (run: unknown) => (typeof run === "function" ? run(client) : Promise.all(run as Promise<unknown>[]));
          return typeof key === "string" ? this.model(key) : undefined;
        },
      },
    );
    return client;
  }
}
