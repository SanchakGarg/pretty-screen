#!/bin/bash
# Builds a Debian 12 arm64 container, runs install.sh for real inside it, then the tests, then removes it.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); HOST=$(dirname "$HERE")
IMG=pretty-screen-host-test NAME=pretty-screen-host-test
docker build --platform linux/arm64 -q -t $IMG "$HERE" >/dev/null
trap 'docker rm -f $NAME >/dev/null 2>&1 || true; docker rmi $IMG >/dev/null 2>&1 || true' EXIT
docker run -d --platform linux/arm64 --name $NAME -v "$HOST":/host:ro $IMG sleep infinity >/dev/null
docker exec -u pi $NAME bash -c 'cp -r /host /tmp/host && cd /tmp/host && ./install.sh M-BK2A /srv/web && ./install.sh M-BK2A /srv/web | tail -1'
docker exec -u pi $NAME bash -c 'cd /tmp/host/test && python3 -m pytest -x -q -s test_host.py ${PYTEST_ARGS:-} 2>&1 | tail -60'
docker exec -u pi $NAME bash -c 'cd /tmp/host && ./uninstall.sh && ! ls /etc/mosquitto/conf.d/pretty-screen.conf 2>/dev/null && echo uninstall-ok'
