export interface RemoteAccount {
  id: string;
  platform: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  externalId?: string | null;
  status?: string | null;
  /** The network's own id for the account (e.g. a YouTube channel id), when Post for Me sends it. */
  platformUserId?: string | null;
  /** When the network token expires, if Post for Me reports it (ISO string). */
  tokenExpiresAt?: string | null;
}

/** One post from an account's feed, with lifetime numbers as the network reported them. */
export interface FeedPost {
  id: string;
  url: string | null;
  caption: string;
  postedAt: string | null;
  metrics: {
    views: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
  };
}

export interface AccountFeed {
  posts: FeedPost[];
  /** False when more pages existed than were read. */
  complete: boolean;
}

export interface RemoteResult {
  accountId?: string | null;
  status: "success" | "failed" | "pending";
  error?: string | null;
  platformUrl?: string | null;
  platformPostId?: string | null;
  metrics?: {
    likes?: number | null;
    comments?: number | null;
    views?: number | null;
    shares?: number | null;
  } | null;
}

export interface RemoteAccountStats {
  followers: number | null;
  following: number | null;
  postsCount: number | null;
}

export interface CreateRemotePostInput {
  postId: string;
  caption: string;
  title?: string | null;
  scheduledAt?: string | null;
  accountIds: string[];
  mediaUrls: string[];
  captionOverrides: { accountId: string; caption: string }[];
  /** Extra YouTube settings. The thumbnail belongs to the first media file. */
  youtube?: { tags: string[]; thumbnailUrl: string | null };
}

export interface CreatedRemotePost {
  id: string;
  results: RemoteResult[];
}

/** A post as Post for Me has it, found by Sozal's post id. */
export interface RemotePost {
  id: string;
  /** "processed" once every account has a result; anything else is still on its way. */
  status: string;
  createdAt: Date | null;
  accountIds: string[];
}

export interface AccountList {
  accounts: RemoteAccount[];
  complete: boolean;
}

export type PostForMePlatformData = {
  instagram?: { connection_type: "instagram" | "facebook" };
  linkedin?: { connection_type: "personal" | "organization" };
  bluesky?: { handle: string; app_password: string };
};

export interface PostForMeAdapter {
  mode: "mock" | "live";
  createAuthUrl(input: {
    platform: string;
    externalId: string;
    redirectUrl?: string;
    forceReauth?: boolean;
    platformData?: PostForMePlatformData;
  }): Promise<{ url: string }>;
  listAccounts(): Promise<AccountList>;
  getAccount(id: string): Promise<RemoteAccount | null>;
  updateExternalId(id: string, externalId: string): Promise<void>;
  disconnectAccount(id: string): Promise<void>;
  createPost(input: CreateRemotePostInput): Promise<CreatedRemotePost>;
  /** Every post created for this Sozal post, resends included. Throws when that cannot be told for sure. */
  findPosts(postId: string): Promise<RemotePost[]>;
  getFeedMetrics(accountId: string): Promise<RemoteResult[]>;
  /** Every post on the account (including ones made outside Sozal), paged, with lifetime metrics. */
  getAccountFeed(accountId: string, options?: { maxPages?: number }): Promise<AccountFeed>;
  /** Per-account outcome of a post already handed to Post for Me. Empty while still processing. */
  getPostResults(remotePostId: string): Promise<RemoteResult[]>;
  /** Account-level counts when the network reports them; null when it does not. */
  getAccountStats(accountId: string): Promise<RemoteAccountStats | null>;
}
