# Phase 3 (ks1): platform badges, bulk actions, Change popover, high-value 30-day generator

Local branch `ks1/phase3-ui-hyperframes` on top of origin/main 6e085a3. Not pushed, not deployed.

## API: POST /api/v1/posts/bulk
Auth: `Authorization: Bearer <key>`. A workspace key acts on its own brand only; a superadmin key on any brand (optional `brandId` narrows it).
Session users call the server action `bulkUpdatePosts` (same schema; editor role or above per brand; email allowlist enforced by `requireUser`).

Request (zod-validated, max 200 ids):
```json
{ "brandId": "optional", "postIds": ["..."], "dryRun": false,
  "action": { "type": "shift", "days": 1, "hours": 0, "minutes": 0 } }
```
`action.type`:
- `shift`: `days|hours|minutes` signed integers. Keeps wall-clock time across DST for days. Drafts stay drafts.
- `spread`: `start` and optional `end` as `YYYY-MM-DDTHH:mm` in the brand timezone, `spacingMinutes`. Ordered by current date; per brand.
- `to_draft`: cancels the pg-boss publish job, status DRAFT, scheduledAt null, content and accounts kept.
- `edit`: `caption {mode: append|prepend|replace, text}`, `hashtags {add[], remove[]}` (per-network limits), `targets {add[], remove[]}` (this brand's connected, publishable accounts only), `status` DRAFT|SCHEDULED.
- `schedule_drafts`: either `slots ["10:00","18:00"]` (+ optional `startDate`) = next free slots, or `window {start, end?, spacingMinutes}`. Drafts only.

Response 200: `{ ok, dryRun, action, summary:{total,updated,unchanged,skipped}, results:[{postId, brandId, outcome: update|unchanged|skip, reason?, changes[], warnings[], before{status,scheduledAt,caption,targetAccountIds}, after{...}}], jobWarnings[] }`.
Errors: 400 `{ok:false,error:"validation",issues:[{path,message}]}`, 401 unauthorized, 403 forbidden. Unknown or foreign ids are reported as skipped ("not found, or you can't change it").
PUBLISHED, PUBLISHING and PARTIAL posts (and posts already handed to Post for Me) are always skipped. All writes plus one `AuditLog` row per changed post (`post.bulk.<type>`) are in one DB transaction; queue jobs are cancelled/created after commit.

## Environment
Optional (all have safe defaults): `HYPERFRAMES_BIN`, `HYPERFRAMES_BROWSER_PATH` (/usr/bin/chromium), `CREATIVE_GSAP_PATH`, `CREATIVE_FONT_DIR` (assets/fonts), `CREATIVE_ENGINE=ffmpeg` (skip Chromium), `HYPERFRAMES_ALLOW_OLD_NODE`. The Dockerfile sets the first three plus telemetry-off flags.
