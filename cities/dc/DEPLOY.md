# Deploying Living DC

**Primary path: [Fly.io](https://fly.io)** in `iad` (Washington area), one always-on Machine, persistent volume for SQLite history and the baked city pack. A small VPS plus Cloudflare Tunnel remains documented under [Legacy VPS](#legacy-vps--cloudflare) below.

Sizing notes for Fly: see [`docs/DEPLOY.md`](../../docs/DEPLOY.md). **1× shared CPU and 1 GB RAM** matches measured idle/load; Fly’s **2 GB volume** holds ~200 MB city tiles, ~200 MB cached release tar, and up to ~350 MB history with headroom for growth (documented in the one-time setup).

## What Ankit must provide

Nothing below is created by the repository until you run the one-time Fly commands. Feed keys are free where noted in [`.env.example`](../../.env.example).

| Account | Purpose |
|---|---|
| **Fly.io** | Host `living-dc`; volume `living_dc_data`; deploy token for GitHub |
| **GitHub** `asbadatala/living-dc` | Repository secret `FLY_API_TOKEN` when ready for auto-deploy |
| **WMATA developer** (free) | `WMATA_API_KEY` — Metrobus / Metrorail |

Optional keys in `.env.example` enable more streams; the map runs without any of them.

## City tiles (never in git)

Pinned in [`cities/dc/tiles.env`](tiles.env):

- `CITY_FILE=living-dc-city-7c1b9fdf52.tar`
- `CITY_SHA256=74cfe495e41fb3fa50f7a01826010fc88a62ece4578cb16db147c5b5ec4caccb`
- `CITY_URL=https://github.com/asbadatala/living-dc/releases/download/city`

On Fly boot, `deploy/fly-entrypoint.sh` downloads the tar to `/data/cache` on first start (or when the SHA changes), verifies the checksum, extracts to `/data/public/city`, and skips work when the cache marker matches.

## One-time Fly setup (copy-paste)

Install the [Fly CLI](https://fly.io/docs/hands-on/install-flyctl/), then:

```sh
fly auth signup   # or: fly auth login

# Create the app without deploying yet (repo already has fly.toml).
fly apps create living-dc

# Persistent disk: SQLite (DATA_DIR=/data) + city pack cache + extracted tiles.
# 2 GB = ~200 MB tiles + ~200 MB tar + ~350 MB history + margin (see docs/DEPLOY.md).
fly volumes create living_dc_data --region iad --size 2

# Required app configuration (secrets — set real values locally; never commit).
fly secrets set \
  PUBLIC_URL=https://living-dc.fly.dev \
  WMATA_API_KEY=your_wmata_key_here
# Optional: add any other keys from .env.example the same way, e.g.
# fly secrets set TOMTOM_API_KEY=... TICKETMASTER_API_KEY=...

# Deploy token for GitHub Actions (name it e.g. github-deploy).
fly tokens create deploy -x 876000h
# In GitHub: Settings → Secrets and variables → Actions → New repository secret
#   Name: FLY_API_TOKEN
#   Value: (paste token)

# First deploy from your machine (CI uses the same fly.toml after push to main).
fly deploy --remote-only
```

After deploy:

```sh
curl -fsS https://living-dc.fly.dev/healthz
curl -fsS https://living-dc.fly.dev/ | grep -q '<title>Living DC</title>'
curl -sN -H 'accept-encoding: gzip' https://living-dc.fly.dev/api/stream --max-time 5 \
  | gunzip 2>/dev/null | head -c 80
```

Use your custom domain in Fly **Certificates** and set `PUBLIC_URL` to match.

## GitHub Actions

| Workflow | When | Without `FLY_API_TOKEN` |
|---|---|---|
| [`deploy.yml`](../../.github/workflows/deploy.yml) | After [`check.yml`](../../.github/workflows/check.yml) succeeds on `main` | Skips deploy (job succeeds) |
| [`dc-deploy.yml`](../../.github/workflows/dc-deploy.yml) | Push to `main` or manual | Skips if VPS SSH secrets unset |

`deploy.yml` runs `flyctl deploy --remote-only --strategy bluegreen` so a failed `/healthz` check does not cut over live traffic.

## Environment variables (names only)

Set via `fly secrets set` (or Fly dashboard). Full list and comments: [`.env.example`](../../.env.example).

**Required for a good DC deployment**

| Name | Notes |
|---|---|
| `CITY` | `dc` (set in `fly.toml`) |
| `PUBLIC_URL` | Public HTTPS origin, e.g. `https://living-dc.fly.dev` |
| `TRUST_PROXY` | `proxy` on Fly (set in `fly.toml`) |
| `DATA_DIR` | `/data` on volume (set in `fly.toml`) |
| `WMATA_API_KEY` | WMATA developer API key |

**Common optional feed keys**

`OPENWATERS_TOKEN`, `AISSTREAM_API_KEY`, `TOMTOM_API_KEY`, `HERE_API_KEY`, `NPS_API_KEY`, `TICKETMASTER_API_KEY`, `SEATGEEK_CLIENT_ID`, `PREDICTHQ_TOKEN`, `AIRNOW_API_KEY`, `OPENAQ_API_KEY`, `EBIRD_API_KEY`, `ADSB_LOL_API_KEY`, `CLOUDFLARE_RADAR_TOKEN`, and the rest of the names in `.env.example`.

**Tunables** (defaults usually fine): `MAX_CLIENTS`, `TILE_CACHE_MB`, `FRAME_HOURS`, `EVENT_DAYS`, `DISABLE_ADAPTERS`, `STREAM_GZIP`, `USER_AGENT`, `AMTRAKER_PERMISSION`, `SPORTS_LEAGUE_FEEDS_OK`.

## Local Docker (same image as Fly)

```sh
docker build -t living-dc --build-arg CITY=dc .
docker volume create living_dc_data
docker run -d --name living-dc \
  -p 127.0.0.1:8787:8787 \
  -v living_dc_data:/data \
  -e CITY=dc \
  -e DISABLE_ADAPTERS=. \
  living-dc
# Without DISABLE_ADAPTERS, pass -e WMATA_API_KEY=... (never print secrets in logs)
curl -fsS http://127.0.0.1:8787/healthz
```

The entrypoint installs tiles when `/data` is writable; first boot may take a minute while the city pack downloads.

## Legacy VPS + Cloudflare

For a self-managed VPS, Docker Compose, and Cloudflare Tunnel, see the previous checklist in git history or [`docs/DEPLOY.md`](../../docs/DEPLOY.md). `dc-deploy.yml` still supports SSH deploy when `DC_DEPLOY_HOST` and `DC_DEPLOY_SSH_KEY` are set.

Operations: [`deploy/runbook.md`](deploy/runbook.md).