#!/bin/sh
set -eu
cd "$(dirname "$0")"
command -v podman >/dev/null
command -v podman-compose >/dev/null || { echo 'Install podman-compose first.' >&2; exit 1; }
if [ "$(id -u)" = 0 ]; then echo 'Run setup as a regular user with rootless Podman.' >&2; exit 1; fi
if [ "$(podman info --format '{{.Host.Security.Rootless}}')" != true ]; then
    echo 'This deployment requires a rootless Podman engine.' >&2
    exit 1
fi
systemctl --user enable --now podman.socket >/dev/null
if [ ! -f .env ]; then
    data_root="$HOME/perseva/data"
    mkdir -p "$data_root"
    chmod 700 "$data_root"
    umask 077
    cat > .env <<EOF
COMPOSE_PROJECT_NAME=perseva-podman
PSV_DATA_ROOT=$data_root
PODMAN_SOCKET=/run/user/$(id -u)/podman/podman.sock
PSV_PORT=8799
PSV_WEBHOOK_PORT=8800
PSV_HTTP_PORT=8080
PSV_PUBLIC_URL=http://localhost:8080
PSV_HTTPS_HOST=https-disabled.invalid
ENGINES=
EOF
else
    # A .env written by an earlier build names its settings with that build's prefix: renamed here once, the old file kept.
    was=$(sed -n 's/^\([A-Z][A-Z][A-Z]\)_DATA_ROOT=.*/\1/p' .env | head -n 1)
    if [ -n "$was" ] && [ "$was" != PSV ]; then
        cp -p .env .env.before-rename
        sed -i "s/^${was}_/PSV_/" .env
        echo 'Renamed the settings in .env to their current names (the file as it was: .env.before-rename).'
    fi
fi
echo 'Ready: edit .env, then PODMAN_COMPOSE_PROVIDER=podman-compose podman compose --env-file .env -f compose.yaml up -d --build'
