#!/usr/bin/env bash
# Updates a Perseva server that deploy/vps/setup.sh installed to the newest released version.
#
#   sudo perseva update               install the newest release; go back by itself if it does not come up
#   sudo perseva update --check       say whether a newer release exists, and change nothing
#   sudo perseva update --rollback    go back to the version that ran before the last update
#
# The Update server button in the app asks for the first form: the server leaves an empty file, a systemd path unit
# sees it and runs this script as root with --requested.
#
# SECURITY: the request file is never read, and nothing the server or a client wrote chooses a version, an address or
# a path. Every setting comes from /etc/perseva/NAME.conf, which only root can write, and this script and everything it
# keeps live in folders only root can write. What is installed is the package the repository's newest release carries,
# checked against that release's own SHA256SUMS, and it is installed as the service's user, never as root.
set -euo pipefail

NAME="${1:-}"; MODE="update"
case "$NAME" in *[!a-z0-9_-]*|"") echo "update: run it as: sudo perseva update" >&2; exit 2 ;; esac
case "${2:-}" in
  "") ;;
  --check) MODE="check" ;;
  --rollback) MODE="rollback" ;;
  --requested) MODE="requested" ;;
  -h|--help) sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "update: unknown option: $2 (see --help)" >&2; exit 2 ;;
esac
CONF="/etc/perseva/$NAME.conf"; STATE="/var/lib/perseva-update/$NAME"

fail() { echo "update: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "run it as root (sudo $NAME update)"
[ -f "$CONF" ] || fail "$CONF is missing; run deploy/vps/setup.sh again"

setting() { sed -n "s/^$1=//p" "$CONF" | head -1; }
PORT="$(setting PORT)"; REPOSITORY="$(setting REPOSITORY)"; API="$(setting RELEASE_API)"; DOWNLOAD="$(setting RELEASE_DOWNLOAD)"
case "$PORT" in *[!0-9]*|"") fail "$CONF names no port" ;; esac
ROOT="/opt/$NAME"; NODE="$ROOT/node"; NPM_PREFIX="$ROOT/npm"
RUN_UID="$(id -u "$NAME")"; RUN_HOME="$(getent passwd "$NAME" | cut -d: -f6)"
ENV_PATH="$NODE/bin:$NPM_PREFIX/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
# Node and the app live in folders the service's user owns, so root never runs a program from there: every one of
# them is run as that user.
as_user() { (cd "$RUN_HOME" && sudo -u "$NAME" -H env PATH="$ENV_PATH" XDG_RUNTIME_DIR="/run/user/$RUN_UID" "$@"); }
URL="http://127.0.0.1:$PORT"

install -d -o root -g root -m 755 "$STATE" "$STATE/status"
LOG="$STATE/update.log"
# The log is kept to its last part: every run adds npm's whole output to it.
[ "$(stat -c %s "$LOG" 2>/dev/null || echo 0)" -lt 2097152 ] || { tail -c 524288 "$LOG" > "$LOG.tmp" && mv -f "$LOG.tmp" "$LOG"; }
LAST_RUN="$(sed -n 's/^run=\([0-9]\{1,9\}\)$/\1/p' "$STATE/status/last" 2>/dev/null | head -1 || true)"
RUN=$(( ${LAST_RUN:-0} + 1 ))

# What the server reads to say how the button's request went (server/server-update.ts).
report() {
  [ "$MODE" != check ] || return 0
  local tmp; tmp="$(mktemp "$STATE/status/.last.XXXXXX")"
  { echo "run=$RUN"; echo "state=$1"; [ -z "${2:-}" ] || echo "result=$2"; echo "at=$(date +%s)"; [ -z "${3:-}" ] || echo "version=$3"; } > "$tmp"
  chmod 644 "$tmp" && mv "$tmp" "$STATE/status/last"
}
finish() { report done "$1" "${2:-}"; echo "$(date -u +%FT%TZ) run $RUN: $1 ${2:-}" >> "$LOG"; }
stop() { finish "$1" "${3:-}"; echo "update: $2" >&2; exit 1; }

# The button's request is taken before anything else, so one press is one run.
[ "$MODE" != requested ] || rm -f "$STATE/request/request" "$STATE/request/fresh"

exec 9> "$STATE/lock"
if ! flock -n 9; then
  [ "$MODE" = check ] || finish busy
  fail "another update is running"
fi

installed() { as_user perseva --version 2>/dev/null | sed -n 's/^[^0-9]*\([0-9][0-9.]*\).*$/\1/p' | head -1 || true; }
# Healthy is this service answering, not whatever else listens on its port: the process that answers must be one of the unit's own.
healthy() {
  local answer pid
  answer="$(curl -fsS -m 3 "$URL/api/health" 2>/dev/null)" || return 1
  echo "$answer" | grep -q '"app":"perseva"' || return 1
  pid="$(echo "$answer" | sed -n 's/.*"pid":\([0-9]\{1,10\}\).*/\1/p')"
  [ -z "$pid" ] || grep -q "/$NAME\.service" "/proc/$pid/cgroup" 2>/dev/null
}
wait_healthy() { for _ in $(seq 1 90); do healthy && return 0; sleep 2; done; return 1; }
newer() { as_user node -e 'const [a, b] = process.argv.slice(1).map((v) => v.split(".").map(Number)); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) process.exit(a[i] > b[i] ? 0 : 1); process.exit(1);' "$1" "$2"; }
# This script is renewed from the package just installed, so a server updated from the app gets the updater's fixes
# too. It is read from root's own copy of the package, the one checked against the release's checksums, never from the
# service's files; one that is not a whole shell script is not put in place.
renew_self() {
  local new; new="$(mktemp /usr/local/lib/perseva/.update.XXXXXX 2>/dev/null)" || return 0
  if tar -xzOf "$STATE/current.tgz" package/deploy/vps/update.sh > "$new" 2>/dev/null && head -1 "$new" | grep -qx '#!/usr/bin/env bash' && bash -n "$new" 2>/dev/null \
    && chown root:root "$new" && chmod 755 "$new" && mv -f "$new" /usr/local/lib/perseva/update.sh; then return 0; fi
  rm -f "$new"
}
# Installs the package at $1, a file of root's that the service's user can read, and waits for the server to answer.
put() { as_user npm install -g "$1" >> "$LOG" 2>&1 && systemctl restart "$NAME" && wait_healthy; }

# A run that was cut off while it installed (power loss, a kill) left a mark. Cut off late, the new version is already
# the one that runs: it is kept. Cut off earlier, the program may be half replaced and unable to say its own version:
# the version that ran before is put back before anything else is read. If neither can be done the run ends there,
# saying so: it never goes on to call a broken install up to date.
if [ -f "$STATE/installing" ] && [ "$MODE" != check ]; then
  CUT="$(head -c 40 "$STATE/installing" | tr -cd '0-9.')"
  if [ -n "$CUT" ] && [ "$(installed)" = "$CUT" ] && { healthy || { systemctl restart "$NAME" && wait_healthy; }; }; then
    [ ! -f "$STATE/next.tgz" ] || mv -f "$STATE/next.tgz" "$STATE/current.tgz"
    rm -f "$STATE/failed.version" "$STATE/installing"
    renew_self
    echo "update: the last update was cut off after $CUT was already running; it is kept" >&2
    echo "$(date -u +%FT%TZ) run $RUN: an update cut off after $CUT came up was kept" >> "$LOG"
  elif echo "update: the last update was cut off while installing ${CUT:-a version}; putting back the version that ran before" >&2; [ -f "$STATE/previous.tgz" ] && put "$STATE/previous.tgz"; then
    cp -f "$STATE/previous.tgz" "$STATE/current.tgz"; [ -z "$CUT" ] || echo "$CUT" > "$STATE/failed.version"
    rm -f "$STATE/installing" "$STATE/next.tgz"
    echo "$(date -u +%FT%TZ) run $RUN: recovered from an update cut off at ${CUT:-?}" >> "$LOG"
  else
    stop rollback-failed "the last update was cut off and the version before it could not be put back; the log is $LOG. By hand: sudo -u $NAME npm install -g $STATE/previous.tgz && systemctl restart $NAME" "$CUT"
  fi
fi

CURRENT="$(installed)"
# Going back needs only the kept package: it must work when the installed program cannot even say its version.
[ -n "$CURRENT" ] || [ "$MODE" = rollback ] || stop failed "could not read the installed version"

if [ "$MODE" = rollback ]; then
  [ -f "$STATE/previous.tgz" ] || stop refused "there is no earlier version to go back to"
  report running
  put "$STATE/previous.tgz" || stop rollback-failed "going back did not work; the log is $LOG"
  cp -f "$STATE/previous.tgz" "$STATE/current.tgz"; rm -f "$STATE/installing" "$STATE/next.tgz"
  finish rolled-back "$(installed)"
  echo "back on $(installed)"
  exit 0
fi

[ -n "$REPOSITORY" ] || [ -n "$API" ] || stop no-updater "this install names no repository to take releases from ($CONF)"
API="${API:-https://api.github.com/repos/$REPOSITORY}"; DOWNLOAD="${DOWNLOAD:-https://github.com/$REPOSITORY/releases/download}"
LATEST="$(curl -fsSL -m 20 -H 'accept: application/vnd.github+json' -H 'user-agent: perseva-update' "$API/releases/latest" 2>/dev/null \
  | as_user node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { let tag = ""; try { tag = String(JSON.parse(s).tag_name ?? ""); } catch {} if (!/^v?\d+\.\d+\.\d+$/.test(tag)) process.exit(1); console.log(tag.replace(/^v/, "")); });')" \
  || stop refused "could not read the newest release from $API"

if ! newer "$LATEST" "$CURRENT"; then
  echo "up to date: this server runs $CURRENT, and the newest release is $LATEST"
  [ "$MODE" = check ] || finish older "$LATEST"
  exit 0
fi
echo "version $LATEST is available (this server runs $CURRENT)"
[ "$MODE" != check ] || exit 0

# A version that did not come up on this server is not tried again from the app's button; by hand it is.
if [ "$MODE" = requested ] && [ "$(cat "$STATE/failed.version" 2>/dev/null || true)" = "$LATEST" ]; then
  echo "version $LATEST did not come up on this server before, so the button does not try it again (by hand: sudo $NAME update)"
  finish not-retried "$LATEST"
  exit 0
fi

report running "" "$LATEST"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
FILE="perseva-$LATEST.tgz"
curl -fsSL -m 600 -o "$WORK/$FILE" "$DOWNLOAD/v$LATEST/$FILE" || stop refused "could not download $FILE" "$LATEST"
curl -fsSL -m 60 -o "$WORK/SHA256SUMS" "$DOWNLOAD/v$LATEST/SHA256SUMS" || stop refused "could not download the release's checksums" "$LATEST"
(cd "$WORK" && grep " \*\{0,1\}$FILE\$" SHA256SUMS | sha256sum -c - >/dev/null 2>&1) || stop refused "$FILE does not match the release's checksum" "$LATEST"

# The package that runs now is kept for going back. An install older than this script kept its package in the
# service's own folder: that one is read as the service's user, never as root.
if [ -f "$STATE/current.tgz" ]; then cp -f "$STATE/current.tgz" "$STATE/previous.tgz"
elif as_user test -f "$ROOT/perseva.tgz"; then as_user cat "$ROOT/perseva.tgz" > "$STATE/previous.tgz"; fi
install -o root -g root -m 644 "$WORK/$FILE" "$STATE/next.tgz"

echo "installing $LATEST"
echo "$LATEST" > "$STATE/installing"
if put "$STATE/next.tgz" && [ "$(installed)" = "$LATEST" ]; then
  mv -f "$STATE/next.tgz" "$STATE/current.tgz"
  rm -f "$STATE/failed.version" "$STATE/installing"
  finish updated "$LATEST"
  renew_self
  echo "updated: this server runs $LATEST"
  exit 0
fi

echo "update: $LATEST did not come up; going back to $CURRENT" >&2
rm -f "$STATE/next.tgz"
echo "$LATEST" > "$STATE/failed.version"
if [ -f "$STATE/previous.tgz" ] && put "$STATE/previous.tgz"; then
  rm -f "$STATE/installing"
  stop rolled-back "went back to $CURRENT; the log is $LOG" "$LATEST"
fi
stop rollback-failed "could not go back either; the log is $LOG, and the service's own is: journalctl -u $NAME -n 50" "$LATEST"
