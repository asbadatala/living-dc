# Deploying Living DC

**Primary path: [Fly.io](https://fly.io)** in `iad`, one always-on Machine, volume `living_dc_data` at `/data`.

## Who does what (read this once)

| Step | Who | When |
|---|---|---|
| Fly account, app `living-dc`, volume, `fly secrets set …`, first `fly deploy` | **You (owner), one time** | Before the site is live |
| GitHub secret `FLY_API_TOKEN` (from `fly tokens create deploy`) | **You, one time** | When you want CI to deploy for you |
| Push to `main` → `check` → `deploy` (`flyctl deploy`) | **GitHub Actions** | After every merge to `main`, only if `FLY_API_TOKEN` is set |

The repository does **not** create the Fly app, volume, or feed secrets. Adding `FLY_API_TOKEN` only enables **automatic deploy** after CI passes on `main`; it does not replace the one-time Fly setup below.

Sizing: [`docs/DEPLOY.md`](../../docs/DEPLOY.md) — **1× shared CPU, 1 GB RAM**, **2 GB volume** (~200 MB tiles + ~200 MB tar cache + ~350 MB history headroom).

## City tiles (never in git)

Pinned in [`cities/dc/tiles.env`](tiles.env): `living-dc-city-7c1b9fdf52.tar`, SHA256 in file, `CITY_URL` → GitHub release `city` tag.

Boot: `deploy/fly-entrypoint.sh` downloads to `/data/cache` when needed, verifies checksum, extracts to `/data/public/city`.

## One-time Fly setup (copy-paste)

Install [flyctl](https://fly.io/docs/hands-on/install-flyctl/), then:

```sh
fly auth signup   # or: fly auth login

fly apps create living-dc

fly volumes create living_dc_data --region iad --size 2

fly secrets set \
  PUBLIC_URL=https://living-dc.fly.dev \
  WMATA_API_KEY=your_wmata_key_here

fly tokens create deploy -x 876000h
# GitHub → asbadatala/living-dc → Settings → Secrets → Actions → FLY_API_TOKEN

fly deploy --remote-only
```

Add optional feed keys the same way (`fly secrets set NAME=value`). Names and code references: [`.env.example`](../../.env.example).

Verify:

```sh
curl -fsS https://living-dc.fly.dev/healthz
curl -fsS https://living-dc.fly.dev/ | grep -q '<title>Living DC</title>'
```

Custom domain: Fly **Certificates**, then update `PUBLIC_URL`.

## GitHub Actions

| Workflow | Trigger | Without secrets |
|---|---|---|
| [`deploy.yml`](../../.github/workflows/deploy.yml) | `check` succeeded on `main` | Skips if `FLY_API_TOKEN` unset |
| [`dc-deploy.yml`](../../.github/workflows/dc-deploy.yml) | Legacy VPS SSH | Skips if SSH secrets unset |

`deploy.yml` runs `flyctl deploy --remote-only` (deploy strategy **`rolling`** in `fly.toml`).

Fly cannot use **bluegreen** with a volume attached to a single Machine: a second Machine would fail with “volume already claimed.” **Rolling** updates that Machine in place, so each deploy causes a **brief restart** (seconds) while the app comes back on the same volume.

## Fly secrets (names only)

**Set in `fly.toml` (not secrets):** `CITY=dc`, `DATA_DIR=/data`, `TILES_DIR=/data/public`, `TRUST_PROXY=proxy`, `PORT`, `HOST`.

**Owner should set (secrets):**

| Name | Why |
|---|---|
| `PUBLIC_URL` | Link previews (`server/src/main.ts`) |
| `WMATA_API_KEY` | Metrobus + Metrorail (`cities/dc/city.json` `keyEnv`, `gtfs-rt.ts`, `metrorail.ts`) |

**Optional feeds** (adapters in `server/src/adapters/` loaded for `CITY=dc`; dormant until set):

| Name | Adapter / config |
|---|---|
| `OPENWATERS_TOKEN` | `sea/ais.ts` (optional; `cities/dc/registry/sea.json`) |
| `AISSTREAM_API_KEY` | `sea/ais.ts` |
| `AISHUB_USERNAME` | `sea/ais.ts` |
| `TOMTOM_API_KEY` | `roads/traffic.ts` |
| `HERE_API_KEY` | `roads/traffic.ts` |
| `NREL_API_KEY` | `roads/ev.ts` (optional; demo key fallback) |
| `OPENCHARGEMAP_API_KEY` | `roads/ev.ts` |
| `PURPLEAIR_API_KEY` | `env/sensors.ts` |
| `OPENAQ_API_KEY` | `env/sensors.ts` |
| `AIRNOW_API_KEY` | `env/sensors.ts` |
| `USGS_API_KEY` | `env/rivers.ts` (optional) |
| `EBIRD_API_KEY` | `science/wildlife.ts` |
| `CLOUDFLARE_RADAR_TOKEN` | `science/network.ts` |
| `NPS_API_KEY` | `culture/nps.ts` + `city.json` `events.npsParks` |
| `CONGRESS_API_KEY` | `cities/dc/adapters/civic/hearings.ts` (any api.data.gov key; the `NPS_API_KEY` value works) |
| `TICKETMASTER_API_KEY` | `culture/ticketing.ts` |
| `SEATGEEK_CLIENT_ID` | `culture/ticketing.ts` |
| `PREDICTHQ_TOKEN` | `culture/ticketing.ts` |
| `AIRCRAFT_PROVIDER` | `air/aircraft.ts` |
| `ADSB_LOL_API_KEY` | `air/aircraft.ts` |
| `AMTRAKER_PERMISSION` | `transit/amtrak.ts` |

**Tunables (optional):** `MAX_CLIENTS`, `MAX_STREAMS_PER_IP`, `MAX_CONNECTIONS`, `TILE_CACHE_MB`, `FRAME_HOURS`, `EVENT_DAYS`, `DISABLE_ADAPTERS`, `STREAM_GZIP`, `USER_AGENT`.

**Not used for DC** (Boston-only adapters under `cities/boston/adapters/`): `MBTA_API_KEY`, `MASSDOT_CWZ_API_KEY`, `ISONE_USER`, `ISONE_PASSWORD`, `EIA_API_KEY`, `SPORTS_LEAGUE_FEEDS_OK`.

## Local Docker

```sh
docker build -t living-dc --build-arg CITY=dc .
docker volume create living_dc_data
docker run -d --name living-dc -p 127.0.0.1:8787:8787 -v living_dc_data:/data -e CITY=dc living-dc
curl -fsS http://127.0.0.1:8787/healthz
```

## Legacy VPS + Cloudflare

[`docs/DEPLOY.md`](../../docs/DEPLOY.md). Operations: [`deploy/runbook.md`](deploy/runbook.md).