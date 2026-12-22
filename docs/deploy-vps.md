# Deploy Perseva on a VPS

To keep Perseva and its agents on your current computer and use a VPS only as a
bot’s remote desktop, see [Bring Your Own VPS](byo-vps.md).

From a blank Linux server to Perseva running on it around the clock, reachable from your laptop, the desktop app and your phone, with your bots working while every laptop is closed. It assumes nothing beyond being able to open a terminal and paste commands. About twenty minutes, most of it waiting.

## Quick start: one command

On a fresh Ubuntu 22.04 or 24.04 (or Debian 12) server, as root:

```sh
git clone <this repository> perseva && cd perseva
sudo bash deploy/vps/setup.sh
```

That installs everything: Node 24, an unprivileged user, the server built from this checkout, the AI engines'
command-line tools, the bots' browser, a Linux desktop of its own for every bot (rootless Podman), and a service
that starts at boot. It ends by printing how to open the app. The options, what it sets up and where things are
kept are in [`deploy/vps/README.md`](../deploy/vps/README.md). To update afterwards: `sudo perseva update`, or `git pull` and the script
again ([updating](updating.md)).

## The same install, by hand

This edition publishes no image and no package: the server is built from its own source, on your computer or on
the server. Nothing in the install reaches the project it was forked from. To do by hand what the script does,
pick one:

| Way | What you copy to the server | The server needs | A bot's own computer |
|---|---|---|---|
| **The server package** | one file, `perseva-<version>.tgz` | Node 24 or newer | a browser of its own (`perseva browser install`) |
| **Docker, from source** | the source tree | Docker 24 or newer with Compose, about 6 GB of memory for the first build | a browser of its own, inside the container |
| **Podman, from source** ([guide](../deploy/podman/README.md)) | the source tree | rootless Podman and `podman-compose`, Linux x86-64 | a browser, and a Linux desktop of its own for each bot |

**The server package.** On your computer, in the source:

```sh
pnpm install
pnpm build:server && pnpm exec vite build && node scripts/build-npm-package.mjs
cd release/npm && npm pack                      # writes perseva-<version>.tgz
scp perseva-*.tgz you@your-server:
```

On the server, as the user that will run it:

```sh
npm install -g ./perseva-<version>.tgz        # the server and its three native modules
perseva setup                                 # once: AI access and a default model
perseva serve --domain perseva.example.com    # or --public-url, --tailscale, --lan
perseva service install --domain perseva.example.com   # keep it running across reboots
```

**Docker, from source.** Copy the source to the server (`git archive --format=tar.gz -o perseva-source.tar.gz HEAD` on your computer, then `scp` and unpack), and in its `deploy` folder:

```sh
cp .env.example .env && nano .env             # DOMAIN=perseva.example.com ; ENGINES=@anthropic-ai/claude-code
docker compose up -d --build                  # builds the server from this source, starts it and Caddy
docker compose exec omb perseva pair          # Link https://<DOMAIN>/pair#code=…
```

Whichever you pick, `perseva pair` on the server prints one link; paste it into the desktop app under **＋ → Connect to a server**, or open it in a browser.

What was checked, and what was not: the package path was built from this source, installed into an empty folder and run on a Mac (start, status, pairing through a proxy's headers, a paired device chatting with a bot, the service file). Neither container path has been run for this edition yet.

## Three ways in, by hand

Three ways to make the server reachable are covered. Pick one; the rest of the guide is the same. The short version of every path, including `--lan` and your own cloudflared or proxy (`--public-url`), is at the top of [Self-hosting](self-hosting.md#pick-a-way-in); this guide adds the server setup around it.

| | You need | Who can reach it | Best for |
|---|---|---|---|
| **A. Public address, no domain** (`serve --tunnel`) | an account service of your own (`OMB_CONTROL_PLANE_URL`); this edition runs none | anyone with a pairing code, over HTTPS | the fastest path; a phone on cellular |
| **B. Your own domain** (Docker + Caddy) | a domain name, ports 80/443 | anyone with a pairing code, over HTTPS | a permanent address you own |
| **C. Your Tailscale network** (`serve --tailscale`) | Tailscale on the server and your devices | only your tailnet | the most private; nothing public at all |

Only need the phone app? Add `--relay` to path B or C on a machine signed in with `perseva login --relay` (never on a machine with a path A address), or use it on its own: the app pairs by QR through Perseva Relay, end-to-end encrypted, with no domain, open port or VPN. See [Phones through Perseva Relay](phone-relay-server.md).

Whichever you pick, the login is the same: you **pair** each device once with a short code and it stays signed in. A session lasts 30 days; using it with half that or less left renews it to a full 30, up to 180 days from pairing (`OMB_SESSION_TTL_DAYS` and `OMB_SESSION_MAX_DAYS` change both numbers). There is no password.

## Hetzner launch check (2026-09-07)

Path A was exercised on a blank Hetzner CX43 (x86-64, Ubuntu 24.04), using
Node 24.20.0 and Codex 0.153.4. The published 0.1.60 baseline was followed by
local candidate fixes from this change; these results do not certify the
unmodified published 0.1.60 package.

The paired web UI completed a real GPT-6-Astra chat, two automatically
scheduled routine runs, and a browser title/screenshot test. The browser
needed the Ubuntu sandbox setup below. A full reboot restored the service
and managed tunnel automatically; the existing paired device, bots, chats,
and paused schedule remained available. A new real chat turn also succeeded.

A stopped application-data backup restored with matching file hashes and
SQLite integrity. The restored copy was not started; provider reauthentication
and browser-login migration were not tested. Docker, Tailscale, ARM64, other
providers, and capacity limits were outside this run.

## What runs on a server, and what does not

Runs fully on the server: every engine CLI (Claude Code, Codex, Grok, custom ACP engines), chats, rooms, bot-to-bot coordination, routines, connected apps and custom MCP servers, webhooks, Company Brain, computer use on cloud or container computers, text-to-speech, and the web UI (the server serves it itself).

Needs the desktop app instead: dictation and controlling the server's own desktop. Bots browse on a server too, once the browser engine is installed (below).

## Before you start

1. **A server.** Any Linux VPS: Ubuntu 22.04 or 24.04, 2 CPUs and 4 GB of RAM is plenty. You need `sudo` or root. Hetzner, DigitalOcean, Lightsail, a Mac mini in a cupboard: all fine.
2. **Node 24 or newer** for paths A and C (`node --version`). On Ubuntu:

   ```sh
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt-get install -y nodejs
   ```

   Path B uses Docker instead and needs no Node on the host.
3. **Your engine accounts.** Bots run on the same engine CLIs you use on your laptop, with your subscriptions. You sign them in on the server once, the same way.

Connect to the server for everything below:

```sh
ssh root@YOUR_SERVER_IP
```

For paths A and C, use the same unprivileged Linux account for setup and the
running service. The examples below use `perseva` with home `/home/perseva`. From an
administrator shell, create it if it does not already exist, then switch to it:

```sh
sudo useradd --create-home --shell /bin/bash perseva
sudo -iu perseva
```

The login shell also changes into `/home/perseva`; run setup there, not from `/root`.
Run the `perseva` commands and engine sign-ins below in this account. Keep a separate
administrator shell for system packages and systemd. If you already signed in as
root, sign in again as `perseva`; those accounts have different homes and credentials.

## Path A: a public address with one command

This path needs an account service that hands out the address and its tunnel. This edition runs none and names none: set `OMB_CONTROL_PLANE_URL` to one you run, or use path B or C.

No domain, no proxy, no open port. The server gets an address like `https://c-7f3a9c.your-service.example` through a Cloudflare tunnel; only traffic through the tunnel reaches it, and that traffic still has to pair.

```sh
perseva setup          # once: choose AI access, connect, and choose a model
perseva login          # once: an emailed code signs this machine in and reserves its address
perseva serve --tunnel # runs the server there and prints the pairing link with a QR code
```

`setup` connects an AI provider; it is separate from the Perseva account.
Use Codex's device-code option over SSH, or enter a hidden API key for a
chat-only connection. More engines can be added later. See [CLI setup](cli-onboarding.md).

`login` asks for your email, sends an 8-digit code, and prints the address it reserved for this machine. `serve --tunnel` downloads `cloudflared` on the first run (a pinned version with a verified digest, into `~/.perseva`), starts the server, connects the tunnel, and after a few seconds prints `tunnel: live at https://…`. Leave it running; see "Keep it running" for a service.

The account credentials live in `~/.perseva/tunnel-account.json`, readable only by your user. `perseva logout` releases the address.

Skip to "Install and sign the engines in".

## Path B: your own domain, with Docker

One container for the server plus Caddy for HTTPS at `https://perseva.example.com`.

1. **Point a name at the server.** In your DNS provider add an **A record** (name `perseva`, value the server's public IP). After a few minutes `ping perseva.example.com` should answer with that IP. Ports 80 and 443 must be open; most providers open them by default.
2. **Install Docker:**

   ```sh
   curl -fsSL https://get.docker.com | sh
   docker compose version   # prints a version; if "command not found", log out and back in
   ```

3. **Copy the source to the server and set the name.** On your computer, in the source: `git archive --format=tar.gz -o perseva-source.tar.gz HEAD`, then `scp` it over. On the server:

   ```sh
   mkdir perseva && tar -xzf perseva-source.tar.gz -C perseva && cd perseva/deploy
   cp .env.example .env
   nano .env                # DOMAIN=perseva.example.com ; ENGINES=@anthropic-ai/claude-code @openai/codex
   ```

   `ENGINES` lists the engine CLIs baked into your image, separated by spaces. Change it later and rebuild if you add one.

4. **Build and start it:**

   ```sh
   docker compose up -d --build   # the first build takes several minutes and about 6 GB of memory
   docker compose ps              # omb "healthy", caddy "running"
   ```

   Caddy requests the certificate on its own; give it a minute. Then `https://perseva.example.com` shows a page asking for a pairing code. That is correct: nothing works until you pair.

In this path, every `perseva …` command below is run inside the container instead:

```sh
docker compose exec omb perseva pair --label "My MacBook"
```

## Path C: only your Tailscale network

From the administrator shell, install Tailscale on the server and sign in (`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`). Enable HTTPS certificates for your tailnet once at https://login.tailscale.com/admin/dns (HTTPS Certificates), then run this from the `perseva` shell:

```sh
perseva serve --tailscale
```

Tailscale terminates HTTPS with its own certificate and the pairing link uses the server's MagicDNS name (`https://perseva.tail1234.ts.net`). `serve` runs `tailscale serve` in the foreground, so the share ends when it stops. Only devices on your tailnet can reach it, which is a very good property for a server that can run tools.

## Give the bots a browser (optional)

Bots can browse on a server. Docker (path B) ships the engine and Chrome in
the image. For paths A and C, install Linux system libraries once from the
administrator shell:

```sh
sudo -H "$(command -v perseva)" browser install --with-deps
```

Then install the browser in the service account's home, from the `perseva` shell:

```sh
perseva browser install
```

The administrator's browser download is in a different home; it does not install
the service account's browser. Both commands must finish successfully.

On Ubuntu 24.04, AppArmor may also require [administrator sandbox setup](#ubuntu-2404-browser-sandbox).
The one-click installer downloads the browser; it does not grant these OS permissions.

Then turn the browser on under Settings → Computers, and per bot. Each bot
gets its own isolated session whose logins persist across restarts.

## Install and sign the engines in

The npm Perseva package does not install model engine CLIs. For paths A and C,
install the engine you use in the service account, then sign it in. For example,
from the `perseva` shell, for Claude:

```sh
npm install --global --prefix "$HOME/.local" @anthropic-ai/claude-code
export PATH="$HOME/.local/bin:$PATH"
claude
```

For Codex, use `@openai/codex` as the npm package and run `codex login --device-auth`
to sign in from a headless server. Complete the CLI's account flow in your browser. Repeat only for the
engines you use. For path B, run the installed CLI inside the container, for
example `docker compose exec omb claude`.

Engine logins belong to the service user's home (for example `~/.codex` and
`~/.claude`), separately from Perseva's `~/.perseva`. Keep that home when
restarting or upgrading. The systemd example below includes `~/.local/bin` in PATH.

## Pair your first device

`serve` already printed a pairing block when it started in a terminal (a service prints none into its log). For another device later:

```sh
perseva pair --label "Kitchen iPad"
```

```
Pairing code   RR8Y-BLR6-H939   works once, until 10:59 · everything
Link           https://c-7f3a9c.your-service.example/pair#code=RR8Y-BLR6-H939

  Desktop app   ＋ → Connect to a server, paste the link
  Phone         scan with your camera or the Perseva app
```

- **A browser:** open the link. The code is filled in; press **Connect**. That browser is paired for 30 days, renewed on use as above.
- **The desktop app:** choose **＋ → Connect to a server** and paste the link, or type the address and the code. The rail at the window's left edge switches between your own machine and every server you added.
- **The phone:** scan the QR code from the iOS app's pairing screen, or paste the whole link into its address field. A code from `pair --phone` gives the phone the same access as any device of yours. For a phone that should only chat, approve and read, add `--chat-only`: creating bots, changing models and connecting apps then stay with you in the server's UI.

Worth knowing: a code works **once**, for **10 minutes** (`--ttl 24h` keeps it open up to a day, for a device you set up later; it is still single use, and a server restart ends every open code); the link only works on that address (typing the code by hand: open `…/pair` and enter it); five wrong codes in five minutes from one address lock pairing there for five minutes; `--phone` only changes how the code is shown for a phone to scan: the device still gets full access unless you add `--chat-only`, which mints a code for a device that may chat and approve but not change settings or pair others.

## Manage devices

Every paired device is a session:

```sh
perseva devices               # id, device, scope, last seen, expires
perseva devices revoke ID     # signs that device out and closes its stream at once
perseva status                # the address others use, and whether it answers as this server
```

## Keep it running

`perseva serve` is a plain foreground process. `perseva service install --tunnel` (or `--tailscale`) writes a unit like the one below for you, with a copy of the release it runs beside your data. To write it by hand for systemd (paths A and C),
install a chosen release first, from the `perseva` shell. Replace `X.Y.Z` with the
version you downloaded from the releases page:

```sh
npm install --global --prefix "$HOME/.local" ./perseva-X.Y.Z.tgz
```

Stop the foreground server with Ctrl-C before enabling the service. From the
administrator shell, save this as `/etc/systemd/system/perseva.service`:

```ini
# /etc/systemd/system/perseva.service
[Unit]
Description=Perseva server
After=network-online.target

[Service]
User=perseva
WorkingDirectory=/home/perseva
Environment=HOME=/home/perseva
Environment=PATH=/home/perseva/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/home/perseva/.local/bin/perseva serve --tunnel
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl daemon-reload && sudo systemctl enable --now perseva
journalctl -u perseva -f            # the server's log, including "tunnel: live at …"
```

Use `--tailscale` instead of `--tunnel` for path C. A service is not a terminal, so `serve` writes no pairing code into the journal; mint one with `perseva pair` when you need it. Docker (path B) restarts on its own (`restart: unless-stopped`).

Adjust the account, home, and PATH if yours differ; Node 24 must be available on
that PATH. The service runs the installed CLI directly, so a restart uses the
same release without an npm install prompt or an implicit upgrade.

## Update

A server set up with `deploy/vps/setup.sh` updates from **Settings → Updates** in the app or with `sudo perseva update`, once the project publishes releases; [updating](updating.md) says what that does and how it is undone. To move any server to a newer source by hand:

1. [Back up](#back-up) first.
2. **The server package:** build and copy the new `perseva-<version>.tgz` as in the quick start, then, as the service user, `npm install -g ./perseva-<version>.tgz` and restart the service (`sudo systemctl restart perseva`).
3. **Docker or Podman, from source:** copy the new source over the old tree, keeping your `.env`, and run `docker compose up -d --build` again. The data volume is kept.

Routines and queued work survive the restart. Update between runs where you can.

## Back up

Stop the server before copying its SQLite database: Ctrl-C for a foreground
process, or `sudo systemctl stop perseva` from the administrator shell for
the service above. Stop any engine processes and managed desktops still writing
files you intend to back up.

For paths A and C, this backs up application state (bots, chats, routines, tunnel
credentials, and paired sessions). Run it from the service account's shell:

```sh
umask 077
backup_dir=$(mktemp -d "$PWD/perseva-backup.XXXXXX")
tar czf "$backup_dir/perseva-data.tgz" -C "$HOME" .perseva
chmod 600 "$backup_dir/perseva-data.tgz"
```

A full backup also needs your engine credential/configuration paths, such as
`~/.codex`, `~/.claude` and `~/.claude.json`, and browser session state under
`~/.agent-browser` if used. Include the paths that exist for your installed CLIs,
any configured home/data-directory overrides, and workspaces outside the app
directory. These are not included in the command above.

For path B, the whole `/data` volume includes the container's CLI homes. From
`Perseva/deploy`, stop the whole project before archiving, and start it
again after; `deploy_data` is the default volume name, so use your actual
volume name if you changed the Compose project:

```sh
docker compose stop
backup_dir=$(mktemp -d "$PWD/perseva-backup.XXXXXX")
docker run --rm -v deploy_data:/data:ro -v "$backup_dir":/b alpine sh -c 'umask 077; tar czf /b/perseva-data.tgz -C /data . && chmod 600 /b/perseva-data.tgz'
docker compose start
```

To restore that archive, with the project stopped, replace what is in the
volume with it (`perseva-backup.XXXXXX` is the folder the backup made):

```sh
docker compose stop
docker run --rm -v deploy_data:/data -v "$PWD/perseva-backup.XXXXXX":/b:ro alpine sh -c 'find /data -mindepth 1 -delete && tar xzpf /b/perseva-data.tgz -C /data'
docker compose start
```

When the data is a folder on the server, such as `/opt/perseva/data` (a bind mount in place of the named volume), this backs
it up, with `.env`, into an archive in `/opt/perseva/backups`, the whole
project stopped and started again around it. The folder is `700` and the archive
`600` whatever the server's umask or the folder's default ACLs, since the archive
holds every chat, key and session:

```sh
cd /opt/perseva && sudo docker compose stop && sudo sh -c 'set -e; install -d -m 700 backups; f="backups/backup-$(date -u +%Y%m%dT%H%M%SZ).tgz"; (umask 077; tar --warning=no-file-ignored -czf "$f" data .env); chmod 600 "$f"'; sudo docker compose start
```

Copy the archive to another machine and keep it private.
`--warning=no-file-ignored` keeps tar from listing the sockets in the data
folder, which are not data: the server makes them again when it starts.

To restore an archive, replace `backups/backup-20261110T153000Z.tgz` with its name.
The data as it is now is moved aside to `data.before-restore`, and the archive's
data takes its place, with its owner and permissions. An archive without a
`data/` folder changes nothing:

```sh
cd /opt/perseva && sudo docker compose stop && sudo sh -c 'set -e; tar -tzf backups/backup-20261110T153000Z.tgz data/ >/dev/null; rm -rf data.before-restore; mv data data.before-restore; tar -xzpf backups/backup-20261110T153000Z.tgz data'; sudo docker compose start
```

Once Perseva runs on the restored data, remove the old copy:
`sudo rm -rf /opt/perseva/data.before-restore`. The restore leaves `.env` as
it is. On a new server, install first with the same `--domain`, then restore.

Each path B backup creates a fresh private folder in the current directory, so it
cannot overwrite an older archive with more permissive access. Keep the
archive inside that folder privately on another machine. Restore paths A and C
with the server stopped, using the same paths and original ownership. After
backup or restore, start the service with `sudo systemctl start perseva`.
Stop and start the Docker project as a whole, as above, rather than `omb` on
its own.

## The rules the setup relies on

Read this before putting anything else in front of the server.

- The server only ever listens on loopback (`127.0.0.1:8799`). Never publish that port yourself. The tunnel, Caddy and Tailscale each reach it from the same machine; path B's Caddy, in its own container, reaches it over a Unix socket (`OMB_TUNNEL_SOCKET`), and a request on that socket always counts as a remote one.
- A request that arrives through a proxy or the tunnel is treated as remote and needs a session, whatever headers it carries. A proxy of your own (nginx, Traefik, Cloudflare Tunnel) must forward the real `Host` and add `X-Forwarded-For` and `X-Forwarded-Proto`, must not buffer the event stream, and must **not** rewrite `Host` to `127.0.0.1`.
- Pairing is the login. Want a second wall in front of it? Path B's `Caddyfile` has a commented `basic_auth` block for a shared password.
- The session cookie is marked `Secure`; do not serve this over plain HTTP on the public internet.
- The one thing a stranger can read is `/.well-known/perseva/environment` (the server's id, label, version, capabilities) and `/api/health` (only the app name). Everything else answers "pair this device".

## Troubleshooting

**`serve --tunnel` says "no account on this machine yet".** Run `perseva login` on this machine first; the credentials are per machine.

**The server does not start and says its data "was written by a newer Perseva".** An older version was started on data a newer one had already changed, which happens when a version is put back without its data. Nothing was changed. Install the version the message names (or a newer one), or put back the copy of the data from before that update.

**The tunnel stays on "retrying".** The server is running and usable locally; the public hop is not verified yet. Wait a minute (Cloudflare needs a moment on a fresh address), then check `journalctl`/the terminal for the reason. If it never comes up, `perseva logout && perseva login` issues a fresh address.

**Path B: the page never loads or shows a certificate error.** Caddy could not get a certificate. Check that the name resolves to the server and that ports 80 and 443 are open; `docker compose logs caddy` shows the reason.

**"forbidden: pair this device to use the server remotely" / "this request came through a proxy".** Expected before pairing, and for tools that call the API without a session. Pair the device. Scripts send `Authorization: Bearer <token>` with the token from the pairing response instead of a cookie.

**Pairing code refused.** It expired (10 minutes, or its `--ttl`) or was used. Mint a new one. "Too many wrong codes. Try again at 11:19." means wait until then.

**More errors** (from the desktop's Connect to a server sheet and the CLI's Reach line) are in the [troubleshooting table](self-hosting.md#troubleshooting).

**A bot says the engine is not signed in.** Sign that engine in again on the server.

**What does the server think it is?** `https://<address>/.well-known/perseva/environment` is public and shows its id, label, version and capabilities; `perseva status` prints the same on the server.

**Something else.** `journalctl -u perseva --since -10m` (or `docker compose logs omb --tail 100`) shows the server's startup lines. Paste them with your question in the community channel.

### Ubuntu 24.04 browser sandbox

If Chrome reports `No usable sandbox!` and `sudo journalctl -k --since -10m`
shows an AppArmor `DENIED` for `userns`, the browser download is installed but
Ubuntu is blocking its sandbox. [Chromium documents this restriction](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md).
Do not add `--no-sandbox` or disable `kernel.apparmor_restrict_unprivileged_userns` globally.

For paths A and C, an administrator can allow only a trusted, root-owned Chrome
copy. Find the service user's downloaded executable:

```sh
find /home/perseva/.agent-browser/browsers -type f -name chrome -executable
```

Use its actual `chrome-VERSION` directory in every path below; `VERSION` is a
placeholder, not a fixed Chrome release. Copy the whole directory, including its
libraries, to a new location that the service user cannot modify:

```sh
sudo install -d -o root -g root -m 0755 /opt/perseva-browser
sudo cp -R /home/perseva/.agent-browser/browsers/chrome-VERSION /opt/perseva-browser/
sudo chown -R root:root /opt/perseva-browser/chrome-VERSION
sudo chmod -R go-w /opt/perseva-browser/chrome-VERSION
```

Save this as the root-owned `/etc/apparmor.d/perseva-chrome`, replacing
`VERSION` with the same value. Keep the exact executable path: a wildcard under
the writable service home would also allow replacement executables.

```text
abi <abi/4.0>,
include <tunables/global>

profile perseva-chrome /opt/perseva-browser/chrome-VERSION/chrome flags=(unconfined) {
  userns,
}
```

Load the profile:

```sh
sudo apparmor_parser -r /etc/apparmor.d/perseva-chrome
```

Add the following line under `[Service]` in the systemd unit above, again using
the exact installed version, then run `sudo systemctl daemon-reload` and
`sudo systemctl restart perseva`:

```ini
Environment=AGENT_BROWSER_EXECUTABLE_PATH=/opt/perseva-browser/chrome-VERSION/chrome
```

For a foreground server, export `AGENT_BROWSER_EXECUTABLE_PATH` to that same
path in the `perseva` shell before starting `serve`. After a Chrome update, copy the
new version and update both the AppArmor profile and service environment; the
root-owned copy is not updated by the browser installer. Keep
`kernel.apparmor_restrict_unprivileged_userns=1`.
