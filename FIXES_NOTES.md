# Sozal fixes — branch `fixes-2026-12-05`

Not deployed and not pushed. `tsc --noEmit` and `pnpm build` both pass. I smoke-tested the build with `next start` against a throwaway local Postgres in mock mode (no Post for Me key).

## Migration
- `prisma/migrations/20261205090000_notifications_jobruns` is additive only:
  - new enums `NotificationSeverity` and `JobRunStatus`
  - new tables `Notification` and `JobRun` (with indexes)
  - new nullable columns `SocialAccount.tokenExpiresAt` and `SocialAccount.healthCheckedAt`
- No drops and no data updates. Apply with `pnpm db:migrate` (`prisma migrate deploy`).

## Env / settings keys
- `YOUTUBE_API_KEY`: it was already in `INTEGRATION_KEY_LIST`. Admin > Integrations now explains how to create one for free (Google Cloud Console → enable "YouTube Data API v3" → create an API key → restrict it to that API). If it's missing, Stats shows an inline "Add a free YouTube Data API key" link.
- `SOZAL_DEMO_SEED=1` (optional, dev only): lets a platform admin click "Seed demo notifications & jobs" on Jobs & activity. It inserts sample notifications and JobRuns only, never posts.
- No new paid services and no new npm dependencies.

## A. Queue / Calendar / brand switcher
- **Root cause:** the Queue left out `PUBLISHING` posts and undated drafts. Future posts already handed to Post for Me sit in `PUBLISHING`, so they disappeared.
- **Queue** now shows these badges:
  - Scheduled · Post for Me (future `PUBLISHING`)
  - Publishing… (due `PUBLISHING`)
  - Draft · needs a date (with Add a date)
  - Scheduled, Needs approval, Failed, Published
- **Calendar:**
  - Drafts get a dashed border and a Draft badge. `PUBLISHING` posts have their own colour, and there's a legend.
  - On All brands each item shows its brand name. Account and network filters are kept.
  - `PUBLISHING` posts and undated drafts can't be dragged.
- **Empty states** say why the page is empty. For example: "No posts for <Brand>. N posts are scheduled on other brands." with [View all brands] (switches to the All tab) and [Create a post]. Upcoming and History get the same treatment.
- **Brand switcher:**
  - New `BrandSwitcher` dropdown in the header on mobile and desktop. It lists All brands, every brand, New brand and Manage brands.
  - It uses `switchWorkspace` + `router.refresh()`, so Queue, Calendar, Stats, Analytics, Upcoming and History all follow it.
  - `BrandTabs` now only shows on md+.
  - Brands, Notifications and Jobs & activity are in the nav and the mobile More menu.

## B. Stats
- **Range chips:** Today, Yesterday, 7d, 14d, 30d, 90d, This month, Last month, This year, Custom. URL is `?range=&from=&to=`, validated, in the brand's timezone; logic is in `src/lib/date-range.ts`.
- **Where the numbers come from:**
  - Stored `AccountStatSnapshot.posts` (postedAt + lifetime numbers) and `PostTarget` metrics.
  - "Gained" only when there is a baseline reading at the window start. Otherwise the page says "posts made in this window (lifetime numbers)".
  - Ranges of 14 days or less always use posts made in the window.
- **All brands:** numbers are aggregated per account, with the brand shown.
- **No bare dashes.** Each cell now says one of:
  - Not connected — Reconnect
  - Connected · <Network> doesn't share this (with the reason)
  - No posts in this period
  - Pinterest: "Connected, no posts yet in this window"
  - Threads: "Threads reported 0 views for N posts"
  - X: "X shares no per-post numbers through Post for Me", with a "How to get more" section listing X API Basic (~$200/mo) and Pro (~$5,000/mo). That section is documentation only.
- **Live connection check** (`src/lib/account-health-check.ts`):
  - Calls Post for Me `GET /v1/social-accounts` and writes real `health`, `healthDetail`, `tokenExpiresAt` and `healthCheckedAt`.
  - Cached for 10 minutes. Runs when the Stats page loads, before every stats sync, and daily at 03:00 UTC.
  - Notifies when an account becomes disconnected or its token is about to expire.
- **YouTube subscribers:** read from the free YouTube Data API when the key is set (`followersSource = "youtube-data-api"`).
- **Refresh now:** runs through the orchestrator (job `stats-sync`) and shows toasts. On All brands it refreshes every brand you're admin of. Rate limit: twice an hour per brand.

## C. Analytics
- **Root cause:** Analytics only read posts that had already published, and none had.
- **Fix:** `src/lib/analytics.ts` now merges Sozal post-target metrics with each account's latest snapshot posts.
  - Posts from snapshots are tagged "Posted outside Sozal".
  - Posts found in both sources are de-duplicated by normalised URL or remote id.
- **The page has:**
  - the same range picker as Stats
  - totals
  - views by account (every account, including those with no posts)
  - a full post list, sortable with `?sort=views|likes|comments|shares|date`
  - an explicit empty state with Sync now

## D. SaaS conventions
1. **Errors:**
   - `src/lib/api-error.ts` adds `ApiError`, `apiError`, `withApi`, `safeAction` and `toAppError`. Error codes: UNAUTHENTICATED, FORBIDDEN, NOT_FOUND, VALIDATION, RATE_LIMITED, UPSTREAM_FAILED, INTERNAL.
   - All 29 route handlers are wrapped in `withApi`. Unexpected errors return `{ error: { code, message, hint, requestId } }` and are logged with the request id. Success responses, status codes and auth are unchanged; existing `/api/v1` error shapes are kept.
   - New error pages: `app/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx` and `app/dashboard/error.tsx`. They show a reference id plus Try again and Go to Queue, and never show the error message in production.
   - Loading skeletons for queue, calendar, stats and analytics.
   - Dashboard pages load data through `load()`, so a failure shows an inline `<InlineError>` with a Retry link instead of crashing the page.
2. **Messages:** shared `<EmptyState>` and `<InlineError>`, used on Queue, Calendar, Stats, Analytics, Accounts, History, Upcoming, Notifications and Jobs.
3. **Toasts and notifications:**
   - Sonner is mounted with `richColors` at `top-center`. `runAction()` / `useActionToast()` live in `src/lib/action-toast.ts`.
   - Toasts are wired on: save / approve / bulk approve / schedule / reschedule / delete post, connect / disconnect / sync accounts, stats sync, brand create / switch / save / delete, settings, team, and admin tokens.
   - New `Notification` model and helpers in `src/lib/notifications.ts`: `notifyUser`, `notifyWorkspace` (24h dedupe), `notifyAdmins`.
   - Server actions in `src/actions/notifications.ts`.
   - Bell with an unread badge (latest 20), plus `/dashboard/notifications` with All / Unread filters, Mark all read and Dismiss.
   - **Notifications are emitted for:**
     - post published or failed (status rollup in `publishing.ts`, which covers the webhook and the result poll)
     - account disconnected or token expiring (live check and Post for Me webhook)
     - stats sync done or failed
     - jobs that were dead-lettered
     - quota at 80% and 100% (`checkQuota` in `limits.ts`; it never fires on the current unlimited internal plan)
4. **Alerts** (`src/lib/alerts.ts`, `<AlertBanners>`), computed per scope:
   - accounts that are disconnected or expiring, with Reconnect
   - posts that failed in the last 7 days, with Review (opens History filtered to failed)
   - quota, with Upgrade / See usage
   - dead-lettered jobs, with View jobs
   - preview/mock mode (info level)
   - Shows 2, then "N more". Only info-level alerts can be dismissed, and only for the session.
5. **Orchestration** (`src/lib/jobs/orchestrator.ts`, `handlers.ts`):
   - `runTracked` writes JobRun rows. Retries back off from 30s up to 30m. After `maxAttempts` the run is DEAD, a notification goes out and an alert shows.
   - If a retry is already pending, a new failure doesn't add a row.
   - No-op sweeps leave no row.
   - Retryable handlers are registered by name. Content Autopilot is recorded but never re-run automatically.
   - The sweeper runs every minute from a pg-boss schedule. It recovers runs stuck in RUNNING, executes due retries and purges SUCCEEDED runs older than 14 days.
   - **Wrapped jobs:**
     - publish-post (pg-boss queue)
     - publish-sweep and publish-results-sync (every 8s)
     - metrics-refresh (hourly)
     - stats-sync (weekly)
     - account-health-check (daily)
     - autopilot-batch (recorded only)
     - account-sync (Accounts page)
   - **`/dashboard/settings/jobs`** (Jobs & activity, linked from Settings and the More menu):
     - tabs All / Running / Failed / Dead-letter
     - cards on mobile, a table on md+
     - Retry and Dismiss per job
     - "Run stats sync now" and "Check connections now", with toasts
     - Recent activity, built from JobRuns and notifications
6. **Testing hook:** `seedDemoActivity` server action, available to platform admins when `SOZAL_DEMO_SEED=1`.

## How to test
1. Run `pnpm install`, then `pnpm db:migrate` against a scratch database, then `pnpm build && pnpm start`. With no `POSTFORME_API_KEY` this is mock mode and nothing is published.
2. Queue on a brand with no posts: you should see the other-brands message and View all brands.
3. Queue / Calendar on a brand with `PUBLISHING` posts: you should see Scheduled · Post for Me, plus draft badges.
4. Stats / Analytics: try `?range=custom&from=2026-12-10&to=2026-11-01`. You should get the inline "start date is after the end date" message.
5. As platform admin with `SOZAL_DEMO_SEED=1`, go to Jobs & activity → Seed demo. The bell badge, notifications page, Dead-letter tab and alert banner should all fill in.
6. The orchestrator was checked with a script against local Postgres: the backoff sequence, a single row while a retry is pending, DEAD plus notification, manual retry, no row for no-op runs, and 24h dedupe.

## Known gaps
- I couldn't check what Post for Me returns for X, or its token-expiry fields, without a live key. The code reads whatever metrics and expiry fields arrive (`access_token_expires_at`, `expires_at`, …). If X sends no numbers, the "X shares no per-post numbers" message shows.
- Stats tooltips use the native `title` attribute plus a visible note, not the Radix tooltip.
- `admin-integrations-panel` and `admin-users-panel` still show inline messages instead of toasts.
- The team and accounts server actions still return plain-string errors. `runAction` accepts both shapes.
- Stats can't show gains for windows of 14 days or less (readings are weekly), so those windows show lifetime numbers for posts made in the window, and the page says so.
- `savePost` no longer redirects on the server. The composer navigates after a successful save instead.
