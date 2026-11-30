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
  /** Account-level counts when the network reports them; null when it does not. */
  getAccountStats(accountId: string): Promise<RemoteAccountStats | null>;
}
