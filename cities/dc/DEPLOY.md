# Deploying Living Washington DC

One small VPS, Docker Compose, and Cloudflare in front (recommended: **Cloudflare Tunnel** so no inbound web ports are open).
Upstream Boston notes and sizing tables are in [`docs/DEPLOY.md`](../../docs/DEPLOY.md); this file is the DC-specific checklist.

## What Ankit must provide

Nothing in this section is created by the repository or CI. Purchases need your explicit approval.

### Accounts

| Account | Purpose |
|---|---|
| **VPS provider** (e.g. OVH, Hetzner, DigitalOcean) | Runs Docker; Ubuntu 24.04 or Debian 12; **2 vCPU / 4 GB RAM / 40 GB disk** comfortable |
| **Cloudflare** (Free plan) | DNS, HTTPS, caching, WAF; **Zero Trust** tunnel for `cloudflared` |
| **Domain registrar** | Any; point name servers to Cloudflare after you add the zone |
| **GitHub** `asbadatala/living-dc` | Already exists; add **repository secrets** below when ready to auto-deploy |

### DNS (in Cloudflare)

1. Add the site; change registrar name servers to Cloudflare’s pair.
2. Create a **Tunnel** (Zero Trust → Networks → Tunnels → Create → Docker). Public hostname: your chosen FQDN → type **HTTP** → service **`app:8787`** (Compose service name). Cloudflare creates the CNAME.
3. **SSL/TLS**: **Full** or **Full (strict)**; turn on **Always Use HTTPS**.

### Server one-time setup

```sh
scp deploy/setup.sh ubuntu@SERVER_IP:
ssh -t ubuntu@SERVER_IP 'sudo CITY=dc sh setup.sh'
```

Install directory defaults to `/opt/living-dc` when `CITY=dc` is set during setup.

### Secrets on the VPS (never commit)

Create on the server under `/opt/living-dc` after first deploy:

| File | Contents |
|---|---|
| `.env` | See [`.env.example`](../../.env.example). **Required for DC:** `CITY=dc`, `PUBLIC_URL=https://your.domain`, `TRUST_PROXY=cloudflare`. Add feed keys as streams (d) land (WMATA, etc.). |
| `.env.tunnel` | `TUNNEL_TOKEN=<paste from Cloudflare tunnel install step>` |

`chmod 600 .env .env.tunnel`. The app container must **not** receive the tunnel token (root `compose.yaml` keeps tunnel env separate).

### GitHub repository secrets (optional — for `dc-deploy.yml`)

If any of these are missing, **deploy workflow skips cleanly** (no failure).

| Secret | Required | Description |
|---|---|---|
| `DC_DEPLOY_HOST` | For auto-deploy | VPS hostname or IP |
| `DC_DEPLOY_SSH_KEY` | For auto-deploy | Private key with SSH access (ed25519 recommended); matching public key in `~/.ssh/authorized_keys` on the VPS |
| `DC_DEPLOY_USER` | No | SSH user; default `ubuntu` |
| `DC_DEPLOY_PATH` | No | Install path; default `/opt/living-dc` |
| `DC_PUBLIC_URL` | No | e.g. `https://living-dc.example.com` — post-deploy `/api/health` check |
| `DC_HEALTH_WEBHOOK_URL` | No | Slack/other webhook URL on deploy failure |

Do **not** store `TUNNEL_TOKEN`, WMATA keys, or other feed credentials in GitHub unless you accept the exposure risk; prefer `.env` on the VPS only.

### Cloudflare rules

Apply expressions from:

- [`cities/dc/deploy/cloudflare-cache-rules.json`](deploy/cloudflare-cache-rules.json) — **bypass cache** for `/api/stream`, `/api/snapshot`, `/api/near`, `/api/sources`; **cache** `/city/`, `/assets/`, `/media/`, `/api/history/block`.
- [`cities/dc/deploy/cloudflare-waf-rules.json`](deploy/cloudflare-waf-rules.json) — rate limit SSE; **block list** for IPs WMATA asks you to block.

Replace `${HOSTNAME}` with your FQDN. Dashboard: **Speed → Optimization** — Rocket Loader **off**; **Scrape Shield** — email obfuscation **off**.

### Baked tiles (release asset)

After stream **(a)** publishes tiles:

1. `CITY=dc sh tools/pack-city.sh` pins `cities/dc/tiles.env` (`CITY_FILE`, `CITY_SHA256`, `CITY_URL`).
2. Upload the `.tar` as a GitHub Actions artifact named **`dc-city-tar`** from the bake machine (or any workflow run).
3. Run workflow **[dc-release](../../.github/workflows/dc-release.yml)** → `workflow_dispatch`, set **`artifact_run_id`** to that run (optional if the artifact is attached to the same run), **`create_release` = true**.
4. Release tag **`city`** hosts the file at:
   `https://github.com/asbadatala/living-dc/releases/download/city/<CITY_FILE>`
5. Set `CITY_URL` in `cities/dc/tiles.env` to:
   `https://github.com/asbadatala/living-dc/releases/download/city`
6. On the VPS: `cd /opt/living-dc && CITY=dc sh tools/get-city.sh`

The release workflow also writes **`SHA256SUMS`** next to the tar on GitHub.

## Deploy from your laptop

```sh
cp .env.example .env    # CITY=dc, PUBLIC_URL, TRUST_PROXY=cloudflare, keys as needed
echo 'TUNNEL_TOKEN=…' > .env.tunnel
chmod +x cities/dc/deploy/push.sh
cities/dc/deploy/push.sh ubuntu@SERVER_IP tunnel
```

Compose project name `living-dc`; override file [`cities/dc/deploy/compose.override.yaml`](deploy/compose.override.yaml).

Profiles: `tunnel` (default), `caddy` (A record + open 80/443), or `none` (localhost only).

## CI workflows

| Workflow | When | Behavior without secrets / tiles |
|---|---|---|
| [`dc-deploy.yml`](../../.github/workflows/dc-deploy.yml) | `workflow_dispatch` or push to `main` (paths filtered) | Skips if `DC_DEPLOY_HOST` / `DC_DEPLOY_SSH_KEY` unset |
| [`dc-release.yml`](../../.github/workflows/dc-release.yml) | `workflow_dispatch` only | Skips if no `living-dc-city-*.tar` / artifact |

`check.yml` is unchanged and still validates every city in CI.

## Verification (no screenshots)

```sh
curl -fsS https://YOUR_DOMAIN/api/health | jq .ok
curl -fsS https://YOUR_DOMAIN/ | grep -q '<title>Living Washington DC</title>'
curl -sN -H 'accept-encoding: gzip' https://YOUR_DOMAIN/api/stream --max-time 5 \
  | gunzip 2>/dev/null | head -c 80
```

If the stream buffers or garbles through a proxy, set `STREAM_GZIP=0` in `.env`.

## Operations

See [`cities/dc/deploy/runbook.md`](deploy/runbook.md) for rollback, logs, backups, and incidents.