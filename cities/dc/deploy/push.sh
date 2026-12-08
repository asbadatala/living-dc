#!/bin/sh
# Deploy Living Washington DC: same as deploy/push.sh but pins CITY=dc and the compose override.
#   cities/dc/deploy/push.sh user@server [tunnel|caddy|none]
set -e
cd "$(dirname "$0")/../../.."
export CITY=dc
export DIR="${DIR:-/opt/living-dc}"
export COMPOSE_FILE="${COMPOSE_FILE:-compose.yaml:cities/dc/deploy/compose.override.yaml}"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-living-dc}"
exec sh deploy/push.sh "$@"