# Sozal

Sozal is a social scheduling desk for brands and agencies. One caption can go to several accounts on the same network, the calendar is shared by the brand, and publishing goes through [Post for Me](https://www.postforme.dev). The product name lives in `src/lib/brand.ts`. Production is [https://sozal.pro](https://sozal.pro). `www.sozal.pro` redirects to the apex.

The marketing site is at `/`. The logged-in app is under `/dashboard`. Super admin is at `/admin`.

The interface is one paper-and-ink look: Inter, white pages, oat panels, and black pills. A sun-and-moon control switches to the warm dark variant. Pip, a small original fox, roams the lower part of the screen, laughs when a post publishes, cries when one fails, and sleeps when the tab sits idle. Hide Pip with the × or the checkbox in Settings. Pip stays off screens narrower than 480px.

## What you need installed

- Node.js 22+
- pnpm 10
- Postgres 16

## Local setup

```bash
cp .env.example .env
# Set DATABASE_URL and AUTH_SECRET. Leave the provider keys empty to use demo mode.
pnpm install
pnpm exec prisma migrate deploy
pnpm db:seed
pnpm dev
```

Open [http://127.0.0.1:43123](http://127.0.0.1:43123).

Sign in with `samay@sozal.pro`. When `RESEND_API_KEY` is empty and `NODE_ENV` is not production, the six-digit code is printed in the server log as `[sozal] OTP for email: 123456`. The seeded workspace is Northwind Studio, timezone Asia/Kolkata, with mock Instagram, LinkedIn, X, and TikTok accounts and a week of posts around 23–28 November 2026.

`ADMIN_EMAILS=samay@sozal.pro` opens `/admin`.

## Demo mode

The app runs with no provider keys.

| Missing key | What happens |
| --- | --- |
| `POSTFORME_API_KEY` | Connect stays closed and the accounts page says connecting opens soon. Publish marks the post published immediately and fills sample metrics. A caption containing `[[fail]]` fails on purpose. |
| `RESEND_API_KEY` | In development the OTP is logged. In production sending email throws. |
| `STRIPE_SECRET_KEY` or a price id | Checkout and the customer portal return a clear message. Prices still render. |
| R2 variables | Uploads are stored in `storage/uploads` and served from `/api/media/file/[id]`. |

## Environment variables

Copy `.env.example`. Samay needs to provide the live values before a production deploy:

- `APP_URL` — public origin, no trailing slash. Production default is `https://sozal.pro` when this is unset. Locally it falls back to `http://127.0.0.1:43123`.
- `AUTH_SECRET` — long random string used to hash sessions and OTP codes
- `ADMIN_EMAILS` — comma-separated emails allowed into `/admin`
- `CONTACT_EMAIL` — inbox for the contact form. The published address is samayhuf@gmail.com until this is set.
- `DATABASE_URL` — Postgres connection string
- `RESEND_API_KEY`, `EMAIL_FROM`
- `POSTFORME_API_KEY`, `POSTFORME_WEBHOOK_SECRET`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- Twelve Stripe price ids: Individual, Agency, and Enterprise, each in USD and INR, monthly and yearly (`STRIPE_PRICE_*`)
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`

Public prices are defined once in `src/lib/pricing.ts`. Yearly is 10× monthly. The Stripe price id must match that amount.

## Plans

| Plan | Price | Workspaces | Accounts / workspace | Posts / month | Video |
| --- | --- | --- | --- | --- | --- |
| Individual | $9 or ₹799 / month | 1 | 10 | 50 | 2 GB |
| Agency | $24 or ₹1,999 / month | 3 | 10 | 300 | 20 GB |
| Enterprise | $99 or ₹8,499 / month | 10 | 10 | 2,000 | 100 GB |

A new owner gets a 7-day trial with Individual caps and one workspace. The subscription belongs to the owner and covers the workspaces included in the plan. Ten accounts per workspace is a hard cap.

## Publishing

Scheduled posts are handed to Post for Me by a pg-boss worker that starts in the same Node process (`src/instrumentation.ts`). A sweep also picks up anything due. Webhooks land at `/api/postforme/webhook`. Post for Me signs them with the `Post-For-Me-Webhook-Secret` header, which must equal `POSTFORME_WEBHOOK_SECRET`.

Stripe webhooks land at `/api/stripe/webhook`.

Post for Me is the only social provider. The API key never reaches the browser. Accounts are matched to a workspace with `external_id`.

## Railway

Use one web service. The worker runs inside that process, so do not split it onto Vercel serverless.

1. Create a Postgres plugin and set `DATABASE_URL`.
2. Set every variable in `.env.example`. Set `APP_URL=https://sozal.pro`.
3. Start command: `pnpm exec prisma migrate deploy && pnpm start`. `pnpm start` listens on `$PORT`. This is set in `railway.toml`, which uses Nixpacks, and in the `Dockerfile`.
4. Railway health check: `GET /api/health` returns `{ "ok": true }`.
5. Point the domain at the service. Requests to `www.sozal.pro` redirect to `https://sozal.pro`.
6. In Stripe, point the webhook at `https://sozal.pro/api/stripe/webhook` and subscribe to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`.
7. In Post for Me, point the webhook at `https://sozal.pro/api/postforme/webhook` and set the same secret as `POSTFORME_WEBHOOK_SECRET`.

`pnpm build` runs `prisma generate` and `next build`.

## Public API and Autopilot

The REST API lives under `/api/v1` (brands, accounts, posts, schedules, analytics, media, channels, members). The OpenAPI file is at `/api/v1/openapi.json` and the reference page at `/docs`. Autopilot drafts posts for a brand from the dashboard and, when the brand approves automatic posts, schedules them.

`GET /api/health` only says the process is up and is the deploy check. `GET /api/health/deep` also checks the database and scheduled posts that are overdue, and answers 503 when something is wrong.

## Not in this version

Customer webhooks, AI planner credits, referrals, CSV import, and email sequences have tables in the database but are not wired up.

## Boilerplate and licenses

This is not a fork. The app was generated with `create-next-app` (Next.js, MIT) and styled with [shadcn/ui](https://ui.shadcn.com) (MIT) on the radix-nova preset. Checkout, the customer portal, and role checks follow the shape of [nextjs/saas-starter](https://github.com/nextjs/saas-starter) (MIT), which uses Drizzle and passwords, so that repository was not copied. A Prisma port of the same starter exists at [liuhuapiaoyuan/nextjs-prisma-stripe-saas-starter](https://github.com/liuhuapiaoyuan/nextjs-prisma-stripe-saas-starter) (MIT) and was used as a reference only. pg-boss, Prisma, and Stripe’s SDK are MIT. Sozal itself has no separate license file; Samay Vashsht owns the product.
