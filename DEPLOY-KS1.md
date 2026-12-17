# DEPLOY-KS1: prod changes for branch `ks1/merge-prod-fixes`

Nothing here has been applied to prod (18.189.173.53). Do these by hand, in this order.

## 1. Before deploying the app

1. Back up the prod database (`pg_dump`) before running migrations.
2. Migrations in this branch are ordered and idempotent. The only one that touches an existing
   prod change is `20261212140000_autopilot_auto_approve`, now `ADD COLUMN IF NOT EXISTS`, so it is safe
   on a database that already has `Workspace.autopilotAutoApprove`. No migration drops that column.
   This branch adds no new migrations.
3. Optional but recommended: set `SOZAL_ALLOWED_EMAILS` in the app environment. If unset, the code default applies:
   `samayhuf@gmail.com, samayhuf+sozalbrand@gmail.com, samay@krosz.com, internal-owner-1@sozal.pro, internal-owner-2@sozal.pro, internal-owner-3@sozal.pro`.
4. Signups are now closed by default (no `signupsEnabled` row = off). Non-allowlisted users already in the
   database (for example arpit@trendlanceinnovations.com, neerajsingh.uvt@gmail.com) keep their rows and data but
   can no longer sign in, hold a session, or use API keys they created. Nothing is deleted. Their
   brands/accounts (Fameo, neosingh, quotes4u.in) are untouched: review and disconnect them separately.

## 2. Ollama tunnel (container `apps-ollama-tunnel-1`)

The tunnel runs `ssh -N -L ... ubuntu@$TUNNEL_HOST` forwarding `127.0.0.1:11434`. It crash-loops because
`TUNNEL_HOST` still points at the old host. Ollama now runs on kiro-server.

In the prod compose file for `ollama-tunnel` (find it with `docker inspect apps-ollama-tunnel-1 --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}'`):

```yaml
    environment:
      TUNNEL_HOST: 3.151.223.109        # was 3.148.171.209
```

In the app service environment (same compose project):

```yaml
      # AUTOPILOT_OLLAMA_URL: leave as it is today (I could not see the prod compose file); it must reach the tunnel's 11434
      AUTOPILOT_OLLAMA_MODEL: qwen2.5:3b                 # exists on kiro-server; alternative: qwen2.5-3b-8k
```

Models on kiro-server: `qwen2.5:3b` and `qwen2.5-3b-8k` (same weights, num_ctx 8192). The app passes
`num_ctx` 8192 itself, so the stock `qwen2.5:3b` tag is enough. If the first is missing it tries `qwen2.5-3b-8k`.

### known_hosts

The tunnel container must trust the new host. Add this line to the tunnel's `known_hosts` (the file or volume
mounted at `/root/.ssh/known_hosts` or wherever the container's ssh reads it), and remove any line for `3.148.171.209`:

```
3.151.223.109 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPrLpD5GnkOM33ygYdy3c7ERZBovFXozwL4r0/Tj5O2B
```

Verify the fingerprint out of band before trusting it: on kiro-server run `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`.

### kiro-server side (already done)

* `~/.ssh/authorized_keys` holds the `samay-aws-ollama` key with `restrict,port-forwarding,permitopen="127.0.0.1:11434"`.
* Ollama listens on `127.0.0.1:11434`.

### After applying

```
docker compose up -d ollama-tunnel app
docker logs --tail 20 apps-ollama-tunnel-1     # no restarts
curl -s http://127.0.0.1:11434/api/tags         # from inside the app container: lists qwen2.5:3b
```

If Ollama is down, Autopilot now reports a clear setup error (or falls back to Gemini when `GEMINI_API_KEY` is
set; disable with `AUTOPILOT_OLLAMA_FALLBACK_TO_GEMINI=0`) instead of crashing the batch.

## 3. Behaviour changes to expect after deploy

* Stats sync is daily (`social-stats-daily`, 02:30 UTC). The old `social-stats-weekly` schedule is unscheduled on boot.
* A sweeper (every 10 min) settles targets stuck SCHEDULED after their post was due, using Post for Me results.
* Calendar, Next 30 days, Stats and Analytics date published posts by `publishedAt`.
