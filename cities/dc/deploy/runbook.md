# Living Washington DC — operations runbook

Staging and production use the same layout: one VPS, Docker Compose (`tunnel` profile recommended), Cloudflare in front.

## Deploy paths

| Item | Value |
|---|---|
| Install directory | `/opt/living-dc` |
| Compose files | `compose.yaml` + `cities/dc/deploy/compose.override.yaml` |
| From your laptop | `cities/dc/deploy/push.sh ubuntu@SERVER tunnel` |
| From GitHub Actions | Workflow `dc-deploy.yml` (needs repository secrets; see `DEPLOY.md`) |

## Pre-flight

1. Server ran `deploy/setup.sh` once (Docker, UFW, swap).
2. `.env` on the server has `CITY=dc`, `PUBLIC_URL=https://…`, `TRUST_PROXY=cloudflare`, feed keys.
3. `.env.tunnel` holds `TUNNEL_TOKEN=…` (not committed; never paste into GitHub).
4. Baked tiles installed under `web/public/city/` (`tools/get-city.sh` or release asset).

## Deploy (manual)

```sh
cp .env.example .env          # local copy; set CITY=dc and PUBLIC_URL
echo 'TUNNEL_TOKEN=…' > .env.tunnel
cities/dc/deploy/push.sh ubuntu@SERVER_IP tunnel
```

## Post-deploy verification

```sh
ssh ubuntu@SERVER_IP 'curl -fsS localhost:8787/api/health | jq .ok,.sources'
curl -fsS "https://YOUR_DOMAIN/api/health" | jq .ok
curl -sN -H 'accept-encoding: gzip' "https://YOUR_DOMAIN/api/stream" --max-time 5 \
  | gunzip 2>/dev/null | head -c 80
# expect: retry: … and event: s
```

Title check (no browser):

```sh
curl -fsS "https://YOUR_DOMAIN/" | grep -q '<title>Living Washington DC</title>'
```

## Rollback

On the server:

```sh
cd /opt/living-dc
git fetch origin main
git checkout <previous-sha>
export COMPOSE_FILE=compose.yaml:cities/dc/deploy/compose.override.yaml
export CITY=dc COMPOSE_PROJECT_NAME=living-dc
docker compose --profile tunnel up -d --build
```

Or redeploy an older commit from your machine with `cities/dc/deploy/push.sh`.

## Logs and resources

```sh
docker compose -f compose.yaml -f cities/dc/deploy/compose.override.yaml logs -f app --tail 100
docker stats --no-stream
```

## Cloudflare

Import expressions from `cloudflare-cache-rules.json` and `cloudflare-waf-rules.json` (replace `${HOSTNAME}`).

Required dashboard settings (also in `DEPLOY.md`):

- **SSL/TLS**: Full (strict) or Full; **Always Use HTTPS** on.
- **Speed → Optimization**: Rocket Loader **off**.
- **Scrape Shield**: Email obfuscation **off**.
- Tunnel public hostname: HTTP → `app:8787`.

## Health alerts (staging / production)

GitHub `dc-deploy.yml` optionally pings `DC_PUBLIC_URL/api/health` after SSH deploy. For ongoing checks without GitHub:

- Cloudflare **Health Checks** (paid on some plans) or an external cron hitting `/api/health` every 5 minutes.
- On failure: page operator via your existing channel (email, Slack, etc.); keep `DC_HEALTH_WEBHOOK_URL` in GitHub only if you wire a notify step.

## Incident cues

| Symptom | Likely cause | Action |
|---|---|---|
| `sources.total` low | Adapter key or upstream outage | Check `/api/sources`, registry staleness; rotate keys in `.env` |
| Stream stalls through CF | Cache not bypassed for `/api/stream` | Fix bypass rule; set `STREAM_GZIP=0` if needed |
| 502 from tunnel | App container down | `docker compose ps`, `docker compose logs app` |
| WMATA block request | Specific client IP | Add IP to WAF `block_list` rule |

## Backups

```sh
docker compose stop app
docker run --rm -v living-dc_data:/d -v "$PWD":/b alpine tar czf /b/dc-history.tgz -C /d .
docker compose start app
```

## Tile updates

1. Bake completes → `tools/pack-city.sh` updates `cities/dc/tiles.env`.
2. Run GitHub workflow **dc-release** (upload `dc-city-tar` artifact or attach tar to the workflow run per `DEPLOY.md`).
3. On server: `CITY=dc sh tools/get-city.sh` or let `push.sh` send the tar when the version changed.