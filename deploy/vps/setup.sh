#!/usr/bin/env bash
# Perseva on a fresh Linux server, in one command.
#
#   git clone <this repository> perseva && cd perseva
#   sudo bash deploy/vps/setup.sh                              # private: you reach it through an SSH tunnel
#   sudo bash deploy/vps/setup.sh --domain bots.example.com    # public, HTTPS on a domain that points at this server
#
# What it sets up, each step skipped when it is already done:
#   - Node 24 (from nodejs.org, checksum verified), in the install folder, not system-wide
#   - an unprivileged user that runs everything
#   - the Perseva server, built from this checkout (or from --package FILE, a perseva-<version>.tgz built elsewhere)
#   - the AI engines' command-line tools (Claude Code and Codex by default; signing in is yours, in the app)
#   - the bots' own browser
#   - rootless Podman and the image of the Linux desktop each bot gets as its own computer
#   - swap, when the server has little memory
#   - a system service that starts at boot and restarts by itself
#   - the update command (sudo perseva update) and the Update button in the app, once the project publishes releases
#
# Options:
#   --domain HOST        serve over HTTPS on HOST (ports 80 and 443 must be free and HOST must point here)
#   --public             serve over HTTPS with no domain of your own, for a phone or any browser away from home: the
#                        address is this server's own, written as a name (203-0-113-7.sslip.io), which the public
#                        sslip.io DNS answers with the address inside it. Ports 80 and 443 must be free
#   --package FILE       install this perseva-<version>.tgz instead of building from the checkout
#   --engines "A B"      npm packages of the engines to install ("" for none)
#   --no-desktops        skip Podman and the bots' desktops
#   --sandbox            run every bot's engine in a sandbox that hides the server from it (the bot box). A bot
#                        still reaches its own desktop, and only that, through a door the server keeps. A new
#                        server installed with --domain or --public gets it without being asked
#   --no-sandbox         leave the sandbox off, or turn it off on a server that has it. Running this script again
#                        keeps what the server has, sandbox and HTTPS address alike
#   --no-domain          on a server installed with --domain or --public, go back to private (SSH tunnel only)
#   --user NAME          the user to create and run as (default: perseva); the install folder is /opt/NAME
#   --port N             the server's local port (default: 8799)
#
# Supported: Ubuntu 22.04 or 24.04 and Debian 12, x86-64. Run it again at any time; it changes only what is missing.
set -euo pipefail

DOMAIN=""; PUBLIC=0; PACKAGE=""; ENGINES="@anthropic-ai/claude-code @openai/codex"; DESKTOPS=1; SANDBOX=0; RUN_AS="perseva"; PORT=8799; NO_SANDBOX=0; NO_DOMAIN=0
NODE_VERSION="24.22.2"
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --public) PUBLIC=1; shift ;;
    --package) PACKAGE="$2"; shift 2 ;;
    --engines) ENGINES="$2"; shift 2 ;;
    --no-desktops) DESKTOPS=0; shift ;;
    --sandbox) SANDBOX=1; shift ;;
    --no-sandbox) NO_SANDBOX=1; shift ;;
    --no-domain) NO_DOMAIN=1; shift ;;
    --user) RUN_AS="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help) sed -n '2,35p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
done

say() { printf '\n== %s\n' "$*"; }
fail() { echo "setup: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || fail "run it as root (sudo bash deploy/vps/setup.sh)"
command -v apt-get >/dev/null || fail "this script supports Ubuntu and Debian (apt)"
case "$RUN_AS" in *[!a-z0-9_-]*|"") fail "--user takes lower-case letters, digits, - and _" ;; esac
case "$PORT" in *[!0-9]*|"") fail "--port takes a number" ;; esac
# A second run keeps what the first one chose. The update notes say "run setup again", and leaving a flag off then must
# never take the sandbox away from the bots or the HTTPS address away from the people using it.
# The setting is found under the prefix this installer writes and under the one the installer before it wrote, which is
# spelt here from its letters' codes.
EARLIER_PREFIX="$(printf '\117\115\102')"
if [ "$SANDBOX" = 0 ] && [ "$NO_SANDBOX" = 0 ] && grep -qx "Environment=\(PSV\|$EARLIER_PREFIX\)_BOT_BOX=1" "/etc/systemd/system/$RUN_AS.service.d/environment.conf" 2>/dev/null; then
  SANDBOX=1; echo "setup: keeping the sandbox this server was installed with (--no-sandbox turns it off)"
fi
# A new server that the internet reaches starts with the sandbox: its bots read what strangers write. A server
# installed without it keeps running as it was.
if [ "$SANDBOX" = 0 ] && [ "$NO_SANDBOX" = 0 ] && { [ -n "$DOMAIN" ] || [ "$PUBLIC" = 1 ]; } && [ ! -e "/etc/systemd/system/$RUN_AS.service" ]; then
  SANDBOX=1; echo "setup: this server is reachable from the internet, so its bots run in the sandbox (--no-sandbox leaves it off)"
fi
if [ -z "$DOMAIN" ] && [ "$PUBLIC" = 0 ] && [ "$NO_DOMAIN" = 0 ]; then
  KEPT_DOMAIN="$(sed -n 's/^ExecStart=.* --domain \([A-Za-z0-9.-]\{1,253\}\)\( .*\)\{0,1\}$/\1/p' "/etc/systemd/system/$RUN_AS.service" 2>/dev/null | head -1)" || KEPT_DOMAIN="" # a first install has no service file to read
  [ -z "$KEPT_DOMAIN" ] || { DOMAIN="$KEPT_DOMAIN"; echo "setup: keeping the address this server was installed with, $DOMAIN (--no-domain goes back to private)"; }
fi
ARCH="$(uname -m)"
case "$ARCH" in x86_64) NODE_ARCH=x64 ;; aarch64|arm64) NODE_ARCH=arm64 ;; *) fail "unsupported CPU: $ARCH" ;; esac
if [ "$DESKTOPS" = 1 ] && [ "$ARCH" != x86_64 ]; then
  echo "setup: the bots' desktop image is x86-64 only; continuing without desktops"; DESKTOPS=0
fi
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
ROOT="/opt/$RUN_AS"; NODE="$ROOT/node"; NPM_PREFIX="$ROOT/npm"
[ -z "$PACKAGE" ] || [ -f "$PACKAGE" ] || fail "--package: no such file: $PACKAGE"
[ -n "$PACKAGE" ] || [ -f "$HERE/package.json" ] || fail "run it from a checkout of the repository, or pass --package FILE"

MEM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
CPUS="$(nproc)"

say "System packages"
export DEBIAN_FRONTEND=noninteractive
# A mirror that stalls must not hang the install: when the packages are already here, the index on disk will do.
timeout 180 apt-get update -qq || echo "setup: the package index could not be refreshed in three minutes; going on with the one on this server"
apt-get install -y -qq curl ca-certificates xz-utils unzip zip git >/dev/null
# What a bot reaches for first when it has to work with data or files: without these its "pip" and "python3 -m venv" fail.
apt-get install -y -qq --no-install-recommends python3-pip python3-venv >/dev/null 2>&1 || echo "could not install pip and venv for Python; bots can still run Python that is already there"
if [ "$DESKTOPS" = 1 ]; then
  apt-get install -y -qq podman uidmap slirp4netns fuse-overlayfs dbus-user-session >/dev/null
  podman --version
fi

if [ "$SANDBOX" = 1 ]; then
  apt-get install -y -qq bubblewrap socat >/dev/null
  # Ubuntu 24.04 refuses an unprivileged user namespace to a program without an AppArmor profile; the sandbox is one.
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ] && command -v apparmor_parser >/dev/null; then
    printf 'abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile perseva-bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n}\n' > /etc/apparmor.d/perseva-bwrap
    apparmor_parser -r /etc/apparmor.d/perseva-bwrap
  fi
fi

if [ "$MEM_MB" -lt 6000 ] && ! swapon --show | grep -q .; then
  say "Swap (this server has ${MEM_MB} MB of memory)"
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  swapon --show | tail -1
fi

say "User $RUN_AS"
id "$RUN_AS" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$RUN_AS"
RUN_UID="$(id -u "$RUN_AS")"; RUN_HOME="$(getent passwd "$RUN_AS" | cut -d: -f6)"
install -d -o "$RUN_AS" -g "$RUN_AS" "$ROOT"
# Rootless containers and a service of this user need its runtime folder to exist without a login.
loginctl enable-linger "$RUN_AS"
for _ in 1 2 3 4 5 6 7 8 9 10; do [ -d "/run/user/$RUN_UID" ] && break; sleep 1; done
ENV_PATH="$NODE/bin:$NPM_PREFIX/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
as_user() { (cd "$RUN_HOME" && sudo -u "$RUN_AS" -H env PATH="$ENV_PATH" XDG_RUNTIME_DIR="/run/user/$RUN_UID" "$@"); }

say "Node $NODE_VERSION"
if ! as_user node --version 2>/dev/null | grep -q "^v24\."; then
  tmp="$(mktemp -d)"; file="node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"
  curl -fsSL -o "$tmp/$file" "https://nodejs.org/dist/v${NODE_VERSION}/$file"
  curl -fsSL -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt"
  (cd "$tmp" && grep " $file\$" SHASUMS256.txt | sha256sum -c - >/dev/null)
  rm -rf "$NODE" && install -d -o "$RUN_AS" -g "$RUN_AS" "$NODE"
  tar -xJf "$tmp/$file" -C "$NODE" --strip-components=1 && chown -R "$RUN_AS:$RUN_AS" "$NODE"
  rm -rf "$tmp"
fi
as_user node --version
as_user npm config set prefix "$NPM_PREFIX"

if [ -z "$PACKAGE" ]; then
  say "Building Perseva from this checkout (several minutes; longer on one CPU)"
  BUILD="$ROOT/build"
  rm -rf "$BUILD" && install -d -o "$RUN_AS" -g "$RUN_AS" "$BUILD"
  # A copy the unprivileged user owns: the checkout may belong to root.
  # Not the checkout's private files: a .env beside the source is its owner's, not the service account's. And not left
  # behind when the build fails: the copy goes whichever way this script ends.
  trap 'rm -rf "$BUILD"' EXIT
  (cd "$HERE" && tar --exclude=./node_modules --exclude=./release --exclude=./.git --exclude=.env --exclude='.env.*' -cf - .) | as_user tar -xf - -C "$BUILD"
  PNPM_VERSION="$(sed -n 's/.*"packageManager": *"pnpm@\([0-9.]*\).*/\1/p' "$BUILD/package.json")"
  as_user npm install -g "pnpm@${PNPM_VERSION:-latest}" >/dev/null
  # A server never opens the desktop app, so its runtime is not downloaded to be thrown away with the build.
  as_user env NODE_OPTIONS=--max-old-space-size=3072 CI=1 ELECTRON_SKIP_BINARY_DOWNLOAD=1 sh -c "cd '$BUILD' && pnpm install --frozen-lockfile --reporter=append-only 2>&1 | tail -3 && pnpm build:server && pnpm exec vite build && node scripts/build-npm-package.mjs && cd release/npm && npm pack >/dev/null"
  PACKAGE="$(ls "$BUILD"/release/npm/perseva-*.tgz | head -1)"
fi

say "Installing $(basename "$PACKAGE")"
[ "$(readlink -f "$PACKAGE")" = "$ROOT/perseva.tgz" ] || install -o "$RUN_AS" -g "$RUN_AS" -m 644 "$PACKAGE" "$ROOT/perseva.tgz"
as_user npm install -g "$ROOT/perseva.tgz" 2>&1 | tail -1
as_user perseva --version
# The build tree was only the way to the package. Left behind it is gigabytes of source beside the program, which a bot
# asked why the app misbehaves reads as though it were what is running.
PACKAGE="$ROOT/perseva.tgz"; rm -rf "$ROOT/build"

say "Updates"
# Everything the update script reads or runs is root's: the script, its settings and what it keeps. The service's user
# owns one folder only, where the app leaves its request (deploy/vps/update.sh says why).
UPDATES="/var/lib/perseva-update/$RUN_AS"; CONF="/etc/perseva/$RUN_AS.conf"
install -d -o root -g root -m 755 /etc/perseva /usr/local/lib/perseva /var/lib/perseva-update "$UPDATES" "$UPDATES/status"
install -d -o "$RUN_AS" -g "$RUN_AS" -m 700 "$UPDATES/request"
install -o root -g root -m 755 "$(dirname "$0")/update.sh" /usr/local/lib/perseva/update.sh
install -o root -g root -m 644 "$PACKAGE" "$UPDATES/current.tgz"
# The service's settings are written again below, as this package reads them. A package kept from before 0.1.167 reads
# them under other names (the sandbox switch among them), so "go back" must never put it in: that one is not kept.
KEPT="$(tar -xzOf "$UPDATES/previous.tgz" package/package.json 2>/dev/null | sed -n 's/^ *"version": *"\([0-9][0-9.]*\)".*/\1/p' | head -n 1)" || KEPT=""
[ -n "$KEPT" ] && [ "$(printf '%s\n0.1.167\n' "$KEPT" | sort -V | head -n 1)" = 0.1.167 ] || rm -f "$UPDATES/previous.tgz"
# Where releases are published is the package's own word; a mirror named here before is kept.
REPOSITORY="$(as_user node -e 'const named = require(process.argv[1]).repository; const text = typeof named === "string" ? named : String((named && named.url) || ""); const found = /^(?:github:|(?:git\+)?https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(text.trim()); console.log(found ? found[1] : "");' "$NPM_PREFIX/lib/node_modules/perseva/package.json" 2>/dev/null || true)"
MIRROR="$(grep -E '^RELEASE_(API|DOWNLOAD)=https?://[^[:space:]]+$' "$CONF" 2>/dev/null || true)"
{ echo "PORT=$PORT"; echo "REPOSITORY=$REPOSITORY"; [ -z "$MIRROR" ] || echo "$MIRROR"; } > "$CONF.new"
chmod 644 "$CONF.new" && mv "$CONF.new" "$CONF"
printf 'layout=service\ndir=%s\nname=%s\nheld=no\nrelease=yes\n' "$ROOT" "$RUN_AS" > "$UPDATES/status/runner"
printf '[Unit]\nDescription=Perseva (%s): an update asked for in the app\n\n[Path]\nPathExists=%s/request/request\n\n[Install]\nWantedBy=multi-user.target\n' "$RUN_AS" "$UPDATES" > "/etc/systemd/system/$RUN_AS-update.path"
printf '[Unit]\nDescription=Perseva (%s): update to the newest release\n\n[Service]\nType=oneshot\nExecStart=/usr/local/lib/perseva/update.sh %s --requested\n' "$RUN_AS" "$RUN_AS" > "/etc/systemd/system/$RUN_AS-update.service"
if [ -n "$REPOSITORY" ]; then echo "releases: github.com/$REPOSITORY"; else echo "this build names no place its releases are published; updates are a pull of the repository and this script again"; fi

if [ -n "$ENGINES" ]; then
  say "AI engines: $ENGINES"
  # shellcheck disable=SC2086
  as_user npm install -g $ENGINES 2>&1 | tail -1
fi

say "The bots' browser"
# Root installs the system libraries Chrome needs itself, by name, with the system's own package tool: nothing from the
# service user's folders runs as root, and no second copy of the browser is fetched to be thrown away. Ubuntu 24.04 and
# Debian 13 name some of these with a t64 ending. Then the user installs the browser.
BROWSER_LIBS=""
for LIB in libxcb-shm0 libx11-xcb1 libx11-6 libxcb1 libxext6 libxrandr2 libxcomposite1 libxcursor1 libxdamage1 libxfixes3 libxi6 \
  libgtk-3-0 libpangocairo-1.0-0 libpango-1.0-0 libatk1.0-0 libcairo-gobject2 libcairo2 libgdk-pixbuf-2.0-0 libxrender1 libasound2 \
  libfreetype6 libfontconfig1 libdbus-1-3 libnss3 libnss3-tools libnspr4 libatk-bridge2.0-0 libdrm2 libxkbcommon0 libatspi2.0-0 \
  libcups2 libxshmfence1 libgbm1 fonts-noto-color-emoji fonts-noto-cjk fonts-freefont-ttf; do
  if apt-cache show "${LIB}t64" >/dev/null 2>&1; then BROWSER_LIBS="$BROWSER_LIBS ${LIB}t64"
  elif apt-cache show "$LIB" >/dev/null 2>&1; then BROWSER_LIBS="$BROWSER_LIBS $LIB"; fi
done
# shellcheck disable=SC2086
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends $BROWSER_LIBS >/dev/null 2>&1 || echo "could not install the browser's system libraries; a bot's own browser may not start"
as_user perseva browser install 2>&1 | tail -2
# Ubuntu 23.10 and later block Chrome's sandbox for ordinary programs. The supported way round is one root-owned copy
# of this Chrome that AppArmor allows by its exact path; the sandbox itself stays on.
BROWSER_ENV=""
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ] && command -v apparmor_parser >/dev/null; then
  CHROME="$(find "$RUN_HOME/.agent-browser/browsers" -type f -name chrome -perm -u+x 2>/dev/null | sort | tail -1)"
  if [ -n "$CHROME" ]; then
    VERSION_DIR="$(dirname "$CHROME")"; SAFE="/opt/$RUN_AS-browser/$(basename "$VERSION_DIR")"
    install -d -o root -g root -m 0755 "/opt/$RUN_AS-browser"
    rm -rf "$SAFE" && cp -R "$VERSION_DIR" "/opt/$RUN_AS-browser/" && chown -R root:root "$SAFE" && chmod -R go-w "$SAFE"
    printf 'abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile %s-chrome %s/chrome flags=(unconfined) {\n  userns,\n}\n' "$RUN_AS" "$SAFE" > "/etc/apparmor.d/$RUN_AS-chrome"
    apparmor_parser -r "/etc/apparmor.d/$RUN_AS-chrome"
    BROWSER_ENV="Environment=AGENT_BROWSER_EXECUTABLE_PATH=$SAFE/chrome"
    echo "sandbox allowed for $SAFE/chrome"
  fi
fi

DATA="$RUN_HOME/.perseva"
if [ "$DESKTOPS" = 1 ]; then
  say "Desktop settings"
  VM_MEM=2; [ "$MEM_MB" -ge 7500 ] && VM_MEM=4
  VM_CPUS=1; [ "$CPUS" -ge 2 ] && VM_CPUS=2
  VM_MAX=$(( (MEM_MB / 1024 - 1) / VM_MEM )); [ "$VM_MAX" -lt 1 ] && VM_MAX=1; [ "$VM_MAX" -gt 4 ] && VM_MAX=4
  as_user mkdir -p "$DATA"
  as_user env DATA="$DATA" VM_MEM="$VM_MEM" VM_CPUS="$VM_CPUS" VM_MAX="$VM_MAX" node -e '
    const fs = require("fs"), file = process.env.DATA + "/config.json";
    const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    config.localVm = { mode: "per-bot", maxInstances: Number(process.env.VM_MAX), memoryGb: Number(process.env.VM_MEM), cpus: Number(process.env.VM_CPUS), ...config.localVm };
    fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
    console.log("each bot desktop: " + config.localVm.memoryGb + " GB, " + config.localVm.cpus + " CPU; at most " + config.localVm.maxInstances + " at once");'
fi

say "Service"
# --public: a name for this server's own address. The name carries the address, so nothing has to be registered, and
# the certificate is an ordinary one for that name. Only a public IPv4 address can be named this way.
if [ "$PUBLIC" = 1 ] && [ -z "$DOMAIN" ]; then
  OWN_ADDRESS="$(curl -fsS -m 8 https://api.ipify.org 2>/dev/null || true)"
  echo "$OWN_ADDRESS" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || fail "--public needs this server's public IPv4 address and could not find it; use --domain with a name that points here"
  case "$OWN_ADDRESS" in 10.*|127.*|192.168.*|169.254.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*) fail "--public: $OWN_ADDRESS is a private address, which the internet cannot reach; use --domain or a tunnel" ;; esac
  DOMAIN="$(echo "$OWN_ADDRESS" | tr . -).sslip.io"
  echo "public address: https://$DOMAIN"
fi
if [ -n "$DOMAIN" ]; then
  # The server's own web front needs both ports; say who holds one before the certificate fails for no stated reason.
  for WEB_PORT in 80 443; do
    HOLDER="$(ss -ltnpH "sport = :$WEB_PORT" 2>/dev/null | { grep -v caddy || true; } | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | head -1)"
    [ -z "$HOLDER" ] || fail "port $WEB_PORT is in use by $HOLDER; stop it (HTTPS needs ports 80 and 443) and run this again"
  done
fi
SERVE_ARGS=(--port "$PORT"); [ -z "$DOMAIN" ] || SERVE_ARGS+=(--domain "$DOMAIN")
as_user perseva service install "${SERVE_ARGS[@]}" >/dev/null
# A unit is a way to run a command as root, and this one was written by the service's user. So root reads it as that
# user (a link there cannot hand it another file) and installs it only when every line is one this installer expects:
# it runs as that user, starts this install's own server, and has no other command in it.
UNIT="$(as_user cat "$DATA/perseva.service")"
while IFS= read -r LINE; do
  case "$LINE" in
    ""|"#"*|"[Unit]"|"[Service]"|"[Install]") ;;
    "Description=Perseva"*|"After=network-online.target"|"Wants=network-online.target"|"WantedBy=multi-user.target") ;;
    "Type=simple"|"Restart=always"|"RestartSec=3"|"KillMode=mixed"|"TimeoutStopSec=30") ;;
    "User=$RUN_AS"|"WorkingDirectory=$RUN_HOME"|"Environment=HOME=$RUN_HOME"|"Environment=PSV_DATA_DIR=$DATA") ;;
    "Environment=PATH="*|"Environment=XDG_RUNTIME_DIR=/run/user/$RUN_UID"|"Environment=PSV_CLI_PREFIX="*|"Environment=\"PSV_CLI_PREFIX="*) ;;
    "AmbientCapabilities=CAP_NET_BIND_SERVICE"|"CapabilityBoundingSet=CAP_NET_BIND_SERVICE") ;;
    "ExecStart=$NODE/bin/node $NPM_PREFIX/bin/perseva serve "*) ;;
    *) fail "the service file the install wrote has a line this installer does not expect, so it was not installed: $LINE" ;;
  esac
done <<< "$UNIT"
[ "$(printf '%s\n' "$UNIT" | grep -cx "User=$RUN_AS")" = 1 ] || fail "the service file the install wrote does not run as $RUN_AS, so it was not installed"
printf '%s\n' "$UNIT" > "/etc/systemd/system/$RUN_AS.service" && chmod 644 "/etc/systemd/system/$RUN_AS.service"
install -d "/etc/systemd/system/$RUN_AS.service.d"
{
  echo "[Service]"
  echo "User=$RUN_AS"
  echo "Environment=PATH=$ENV_PATH"
  echo "Environment=XDG_RUNTIME_DIR=/run/user/$RUN_UID"
  [ -z "$BROWSER_ENV" ] || echo "$BROWSER_ENV"
  [ "$SANDBOX" = 0 ] || echo "Environment=PSV_BOT_BOX=1"
  echo "Environment=PSV_INSTALL=service"
  echo "Environment=PSV_SERVER_UPDATE_DIR=$UPDATES"
  [ -z "$MIRROR" ] || echo "$MIRROR" | sed 's/^/Environment=PSV_/'
} > "/etc/systemd/system/$RUN_AS.service.d/environment.conf"
# The command line for whoever administers this server: it runs as the service's user, with the service's
# environment, so `sudo perseva pair` and `sudo perseva status` act on the running server.
{
  echo '#!/bin/sh'
  echo "# Written by deploy/vps/setup.sh. Runs the Perseva command line as $RUN_AS."
  echo "run() { exec env PATH='$ENV_PATH' XDG_RUNTIME_DIR='/run/user/$RUN_UID' PSV_PORT='$PORT' '$NPM_PREFIX/bin/perseva' \"\$@\"; }"
  echo "if [ \"\${1:-}\" = update ]; then shift; [ \"\$(id -u)\" = 0 ] || { echo 'run it as root: sudo $RUN_AS update' >&2; exit 1; }; exec /usr/local/lib/perseva/update.sh '$RUN_AS' \"\$@\"; fi"
  echo "[ \"\$(id -un)\" = '$RUN_AS' ] && run \"\$@\""
  echo "cd '$RUN_HOME' && exec sudo -u '$RUN_AS' -H env PATH='$ENV_PATH' XDG_RUNTIME_DIR='/run/user/$RUN_UID' PSV_PORT='$PORT' '$NPM_PREFIX/bin/perseva' \"\$@\""
} > "/usr/local/bin/$RUN_AS"
chmod 755 "/usr/local/bin/$RUN_AS"
systemctl daemon-reload
systemctl enable "$RUN_AS" >/dev/null 2>&1
systemctl enable --now "$RUN_AS-update.path" >/dev/null 2>&1
systemctl restart "$RUN_AS"
URL="http://127.0.0.1:$PORT"
for _ in $(seq 1 60); do curl -fsS -m 3 "$URL/api/health" >/dev/null 2>&1 && break; sleep 2; done
curl -fsS -m 5 "$URL/api/health" >/dev/null || { journalctl -u "$RUN_AS" -n 30 --no-pager; fail "the server did not come up; its log is above"; }
echo "running: systemctl status $RUN_AS"
if [ "$SANDBOX" = 1 ]; then
  curl -fsS -m 5 "$URL/api/health" | grep -q '"box":"on"' && echo "sandbox: on" || echo "sandbox: NOT on, so the bots run as the server's own user; the reason is in: journalctl -u $RUN_AS | grep 'bot box'"
fi

if [ "$DESKTOPS" = 1 ]; then
  say "The bots' desktop image (a large download the first time)"
  ready() { curl -fsS -m 20 "$URL/api/local-computer" | grep -q '"image":true'; }
  if ! ready; then
    curl -sS -m 1800 -X POST "$URL/api/local-computer/pull" -H 'content-type: application/json' -H "origin: $URL" -d '{}' >/dev/null || true
    for _ in $(seq 1 90); do ready && break; sleep 10; done
  fi
  ready && echo "ready" || echo "not ready yet: open Settings → Bot desktops in the app and press Prepare"
fi

say "Done"
ADDRESS="$(curl -fsS -m 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
if [ -n "$DOMAIN" ]; then
  # The certificate arrives a little after the first start; say plainly when it has not yet.
  for _ in $(seq 1 30); do curl -fsS -m 5 "https://$DOMAIN/api/health" >/dev/null 2>&1 && break; sleep 4; done
  curl -fsS -m 5 "https://$DOMAIN/api/health" >/dev/null 2>&1 && echo "https://$DOMAIN answers." || echo "https://$DOMAIN does not answer yet: check that ports 80 and 443 are open to the internet, then: journalctl -u $RUN_AS | grep -i caddy"
  echo "Open the link below in a browser on any device. On a phone, use the Perseva app instead (the mobile folder of"
  echo "the repository): in it, scan the code the server shows under Settings → Computer → This server → Create code."
else
  echo "Perseva listens on this server only. From your own computer, open a private tunnel:"
  echo
  echo "    ssh -N -L $PORT:127.0.0.1:$PORT root@$ADDRESS"
  echo
  echo "then open the link below in your browser (replace the port if you chose another local one)."
fi
echo
# A pairing code is a way in for ten minutes, and this script's output is kept in the system's log. So a server that
# already has a device signed in gets none from a run that only updates it.
if as_user env PSV_PORT="$PORT" perseva devices 2>/dev/null | grep -Eq "[[:space:]]admin[[:space:]]"; then
  echo "A device is already signed in to this server. For another: sudo $RUN_AS pair"
else
  as_user env PSV_PORT="$PORT" perseva pair --label "First device" 2>&1 | grep -E "Pairing code|Browser on this machine|https?://" || true
fi
echo
if [ "$SANDBOX" = 0 ]; then
  echo "The bots here run as the server's own user: a bot talked into it by a page or a message it reads can read and"
  echo "change the server itself, its settings and sign-ins included. Run this script again with --sandbox to shut"
  echo "every bot in a sandbox that hides the server from it."
  echo
fi
echo "Another code later: sudo $RUN_AS pair      What the server says about itself: sudo $RUN_AS status"
echo "Next, in the app: sign in to an AI engine (Settings → AI), then give a bot its own computer"
echo "(the bot's Screen panel → Private desktop)."
echo "Logs: journalctl -u $RUN_AS -f     Update: sudo $RUN_AS update (or pull the repository and run this script again)."
