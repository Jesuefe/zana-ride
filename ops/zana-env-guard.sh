#!/usr/bin/env bash
# Names every setting the running API has that a redeploy would lose.
#   zana-env-guard.sh <app dir> [compose file]
# Exit 0: nothing lost. Exit 1: the lost names are printed (names only, never
# values). Exit 2: the compose file could not be read.
set -uo pipefail
APP=$1
FILE=${2:-$APP/docker-compose.yml}
# Found by compose label, not by name: a recreate that goes wrong can leave the
# container running under a prefixed name.
CONTAINER=$(docker ps -q \
  --filter "label=com.docker.compose.project.working_dir=$APP" \
  --filter "label=com.docker.compose.service=api" | head -n1)
[ -n "$CONTAINER" ] || exit 0   # nothing running to compare with

running=$(docker inspect "$CONTAINER") || exit 0
next=$(docker compose --project-directory "$APP" -f "$FILE" config --format json 2>/dev/null) || {
  echo "cannot read $FILE"; exit 2; }
# docker prints "[]" itself when the image is unknown, so only fall back when it printed nothing.
image=$(docker image inspect "$(docker inspect "$CONTAINER" --format '{{.Image}}')" 2>/dev/null) || true
case "$image" in '['*) ;; *) image='[]' ;; esac
image=$(printf '%s' "$image" | python3 -I -c "import sys,json; d=sys.stdin.read(); print(json.dumps(json.JSONDecoder().raw_decode(d)[0]))" 2>/dev/null || echo '[]')

RUNNING="$running" NEXT="$next" IMAGE="$image" python3 -I - <<'PY'
import json, os, sys
def pairs(entries):
    return dict(e.split('=', 1) for e in (entries or []) if '=' in e)
running = pairs(json.loads(os.environ['RUNNING'])[0]['Config']['Env'])
image = json.loads(os.environ['IMAGE'])
builtin = pairs(image[0]['Config'].get('Env')) if image else {}
upcoming = json.loads(os.environ['NEXT'])['services']['api'].get('environment') or {}
# When the running container's image has been replaced and can no longer be
# inspected, fall back to the settings every Node base image / Dockerfile sets.
if not builtin:
    builtin = {k: '' for k in ('PATH', 'NODE_VERSION', 'YARN_VERSION', 'NODE_ENV', 'HOME', 'HOSTNAME', 'TERM', 'PWD', 'SHLVL')}
lost = sorted(k for k, v in running.items() if v and k not in builtin and not upcoming.get(k))
if lost:
    print(' '.join(lost))
    sys.exit(1)
PY
