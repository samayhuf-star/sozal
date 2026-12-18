/** Short-form clip settings: defaults and clamping (pure, shared by the UI and createClipJob). */

export const MAX_SECONDS_OPTIONS = [20, 25, 29, 45, 60] as const;
export const DEFAULT_MIN_SECONDS = 12;
export const DEFAULT_MAX_SECONDS = 29;
export const DEFAULT_TARGET_CLIPS = 5;

export type ClipSettings = {
  targetClips: number;
  minSeconds: number;
  maxSeconds: number;
  captions: boolean;
  fastMusic: boolean;
  hypergraphics: boolean;
  autoThumbnail: boolean;
};

export const DEFAULT_CLIP_SETTINGS: ClipSettings = {
  targetClips: DEFAULT_TARGET_CLIPS,
  minSeconds: DEFAULT_MIN_SECONDS,
  maxSeconds: DEFAULT_MAX_SECONDS,
  captions: true,
  fastMusic: true,
  hypergraphics: true,
  autoThumbnail: true,
};

export function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const n = typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

/** minSeconds 8..90, maxSeconds 15..180 and always maxSeconds >= minSeconds + 5. */
export function normalizeClipSettings(input: Partial<ClipSettings>): ClipSettings {
  const minSeconds = clampInt(input.minSeconds, 8, 90, DEFAULT_MIN_SECONDS);
  const maxSeconds = Math.max(minSeconds + 5, clampInt(input.maxSeconds, 15, 180, DEFAULT_MAX_SECONDS));
  return {
    targetClips: clampInt(input.targetClips, 1, 15, DEFAULT_TARGET_CLIPS),
    minSeconds,
    maxSeconds,
    captions: input.captions ?? true,
    fastMusic: input.fastMusic ?? true,
    hypergraphics: input.hypergraphics ?? true,
    autoThumbnail: input.autoThumbnail ?? true,
  };
}

/** Min length for a chosen max: the default 12s, but never closer than 5s below the max. */
export function minForMax(maxSeconds: number) {
  return Math.max(8, Math.min(DEFAULT_MIN_SECONDS, maxSeconds - 5));
}
