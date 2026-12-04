export interface RemoteAccount {
  id: string;
  platform: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  externalId?: string | null;
  status?: string | null;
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

export interface CreateRemotePostInput {
  postId: string;
  caption: string;
  title?: string | null;
  scheduledAt?: string | null;
  accountIds: string[];
  mediaUrls: string[];
  captionOverrides: { accountId: string; caption: string }[];
}

export interface CreatedRemotePost {
  id: string;
  results: RemoteResult[];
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
  getFeedMetrics(accountId: string): Promise<RemoteResult[]>;
  /** Per-account outcome of a post already handed to Post for Me. Empty while still processing. */
  getPostResults(remotePostId: string): Promise<RemoteResult[]>;
}
