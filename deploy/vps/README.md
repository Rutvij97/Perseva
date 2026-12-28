# Perseva on a server, in one command

From a blank Linux server to Perseva running around the clock, with a Linux desktop of its own for every bot.

```sh
git clone <this repository> perseva && cd perseva
sudo bash deploy/vps/setup.sh
```

That is the whole install. It takes 15 to 40 minutes, most of it building the app and downloading the bots' desktop
image, and ends by printing how to open it.

## What you need

- A server with **Ubuntu 22.04 or 24.04, or Debian 12**, on an x86-64 CPU. A bot's desktop is an x86-64 image; on an
  ARM server the script installs everything else and skips the desktops.
- **4 GB of memory or more.** With 4 GB one bot can use its desktop at a time (the script adds swap); 8 GB runs two
  comfortably. 20 GB of free disk. When memory runs short a turn waits for it instead of the server running out, and
  the chat says "Waiting for memory on this server" with how many turns are running and ahead (`PSV_ENGINE_MEMORY=off`
  in the service's environment switches that off).
- Root access for the install. Perseva itself then runs as an ordinary user.

## What the script sets up

| | |
|---|---|
| Node 24 | from nodejs.org, checksum verified, inside `/opt/perseva`, not system-wide |
| A user, `perseva` | everything runs as this user, never as root |
| The server | built from this checkout, installed under `/opt/perseva` |
| AI engines | the Claude Code and Codex command-line tools (choose others with `--engines`) |
| The bots' browser | a pinned browser engine and its own Chrome |
| Python's pip and venv | what a bot reaches for first when it works with data or files |
| Each bot's own computer | rootless Podman and the image of a Linux desktop: a bot browses, downloads and installs software there, apart from the server and from other bots |
| A service | starts at boot, restarts if it stops (`systemctl status perseva`) |

Run the script again at any time: it changes only what is missing. To move to a newer version use `sudo perseva update`
or **Settings → Updates** in the app ([updating](../../docs/updating.md)); from a checkout, `git pull` and this script
again does the same.

## Open it

By default the server listens privately and you reach it through an SSH tunnel, so nothing is exposed to the internet.
The script prints both lines; they look like this:

```sh
ssh -N -L 8799:127.0.0.1:8799 root@<your server>      # on your own computer; leave it running
```

then open `http://127.0.0.1:8799/pair#code=…` in your browser. The code works once.

### On your phone, from anywhere

A phone cannot use the private tunnel, so the server needs an HTTPS address. If you have no domain:

```sh
sudo bash deploy/vps/setup.sh --public
```

The address is then the server's own, written as a name: a server at `203.0.113.7` is served at
`https://203-0-113-7.sslip.io`. sslip.io is a public DNS service that answers any such name with the address
inside it, so there is nothing to register, and the certificate is an ordinary Let's Encrypt one that the server
gets and renews by itself. With a domain of your own, point it at the server and pass it instead:

```sh
sudo bash deploy/vps/setup.sh --domain bots.example.com
```

Either way ports 80 and 443 must be free and open to the internet; the script says which program holds one if
it is taken. Then:

1. **On Android, use the phone app** ([`mobile/`](../../mobile/)). In the app on your computer open **Settings →
   Computer → This server → Create code**, or run `sudo perseva pair` on the server, and scan the code with the phone
   app (or type the address and the code). It opens straight into your bots, with the same conversations, tasks,
   routines and settings as on a computer, the phone's Back button, and files saved to the phone's Downloads.
2. On an iPhone, until its app is made, open the link the script prints in the phone's browser and enter the pairing
   code. It works once; `sudo perseva pair` prints another.
3. A phone you no longer use: `sudo perseva devices`, then `sudo perseva devices revoke ID`.

What this exposes: the app's sign-in page and nothing else. Every request from the internet needs a paired
device's session; a request without one is refused. The server still listens on loopback only, with its own
HTTPS front before it. To go back to private, run the script again without `--public` or `--domain`.

The phone app needs the server to be on and reachable, and it does not alert you while it is closed. Other ways in (Tailscale, a proxy you already run) are in
[`docs/self-hosting.md`](../../docs/self-hosting.md).

## First steps in the app

1. **Sign in to an AI engine.** The first screen offers it; later it is under Settings → AI. The sign-in is with your
   own account and stays on your server.
2. **Give a bot its own computer.** Open the bot's Screen panel and choose **Private desktop**. The first start takes
   about a minute.
3. Ask it for something that needs a computer: "open example.com and tell me what it says", or "install ffmpeg and
   convert this file".

Inside its desktop a bot may use `sudo apt-get install`. What it installs lives in that desktop and is gone when the
desktop is recreated; files in its workspace folder are kept.

## Options

| | |
|---|---|
| `--domain HOST` | serve over HTTPS on a domain that points at this server |
| `--public` | serve over HTTPS on the server's own address, with no domain to buy (see above) |
| `--package FILE` | install a `perseva-<version>.tgz` built elsewhere instead of building here (faster on a small server) |
| `--engines "A B"` | npm packages of the engines to install; `""` for none |
| `--no-desktops` | skip Podman and the bots' desktops |
| `--sandbox` | run every bot's engine in a sandbox that hides the server from it; the bots keep their desktops (see below). A new server installed with `--domain` or `--public` gets it without being asked |
| `--no-sandbox` | leave the sandbox off, or turn it off on a server that has it |
| `--user NAME` | the user to create and run as; the install folder is `/opt/NAME` |
| `--port N` | the server's local port (default 8799) |

Building on a one-CPU server is slow. To skip it, build the package on your own computer
(`pnpm build:server && pnpm exec vite build && node scripts/build-npm-package.mjs && (cd release/npm && npm pack)`),
copy the `.tgz` to the server and pass `--package`.

## Where things are

| | |
|---|---|
| Data: conversations, memory, settings, bot workspaces | `/home/perseva/.perseva` |
| Program | `/opt/perseva` |
| Logs | `journalctl -u perseva -f` |
| Desktops | `sudo -u perseva XDG_RUNTIME_DIR=/run/user/$(id -u perseva) podman ps` |

The command line on the server is `sudo perseva …`: it runs as the service's user. `sudo perseva pair` makes
another pairing code, `sudo perseva devices` lists what is paired, `sudo perseva status` says what the server
thinks it is.

To back up, stop the service and copy `/home/perseva/.perseva`. To remove everything:
`systemctl disable --now perseva`, delete `/etc/systemd/system/perseva.service*`, `/usr/local/bin/perseva`, `/opt/perseva` and the user.

## What a bot can reach

A bot's **desktop** is a container: what the bot does there with its screen, browser and terminal stays there.
A bot's **engine** (the AI command-line tool that does the thinking) runs on the server itself as the `perseva`
user, and its own file and shell tools act in the bot's workspace folder under `/home/perseva/.perseva`, not
inside the desktop. That user has no root access and owns nothing else on the server, which is why the install
creates it; do not run Perseva as root, and do not keep other people's data readable by that user.

`--sandbox` changes where the engine runs, and nothing about the desktop:

| | Without the sandbox | With the sandbox |
|---|---|---|
| A screen, a browser and installable software of the bot's own | yes, in its container | yes, in its container |
| The engine's own file and shell tools | run as the `perseva` user: they can read that user's files, the server's data folder included | run in a box ([`docs/bot-box.md`](../../docs/bot-box.md)): the bot's workspace is there, the rest of the data folder, other bots and other processes are not, and the network goes out through a gate that refuses this machine and private addresses |
| How the engine reaches the desktop | it runs Podman itself | through a door the server keeps: the box never holds Podman, only a ticket for that bot's own desktop |

A new server installed with `--domain` or `--public` starts with the sandbox, since its bots read what strangers
wrote (web pages, email); `--no-sandbox` leaves it off. A private server (SSH tunnel only) starts without it, and the
script says so. Running the script again keeps what the server has: it never adds or removes the sandbox by itself.

With the sandbox on, one bot cannot open another bot's folder. A bot hands a teammate a file with its `give_file`
tool: the server copies it into `received/<the giving bot>/` in the receiving bot's own folder.

## What was checked

On a Hostinger VPS (Ubuntu 24.04, 1 CPU, 4 GB, Podman 4.9.3), on 28 November 2026: the install, the service, two bots
each with a desktop of its own, a website opened in a desktop's browser and captured through the server, software
installed inside a desktop with `sudo apt-get`, a file written in one desktop not visible in the other, a bot's
workspace surviving its desktop being removed and made again, the service and a bot's desktop coming back by
themselves after the server restarted, and `--sandbox` (the box's own check passed 33 of 33 and a bot wrote and
ran a program inside it). A boxed bot used its own desktop there in one
turn. At phone size (375 points wide) the chat, the bot list, the menus and all seven Settings sections were
checked against a staged workspace: nothing runs off the screen and no label is cut. Not checked there:
ARM servers and Debian.

On the same server from 29 November 2026 on: `--public` (HTTPS on the server's own address), the Android app paired
with it, updates and the way back, and the bots' sandbox running on a public server.
