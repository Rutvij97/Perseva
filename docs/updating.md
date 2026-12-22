# Updating Perseva

Perseva is released as numbered versions. Each release carries the server package, the Android app and a list of
checksums. An installed copy looks for a newer release about once an hour and says so when there is one; nothing is
replaced until you say so.

Where releases are published is named in one place, `repository` in `package.json`. A build made from a copy of the
source that names no repository checks nowhere and offers no update: you update it by building the newer source.

## A server installed with `deploy/vps/setup.sh`

In the app, **Settings → Updates** says when a version is available. An admin presses **Update server**. The server
restarts on the new version and the page reconnects by itself, usually within a few minutes.

From the server's own command line, the same thing:

```bash
sudo perseva update              # install the newest release
sudo perseva update --check      # say whether one exists; change nothing
sudo perseva update --rollback   # go back to the version that ran before the last update
```

What an update does, in order:

1. Reads the newest release and stops if it is not newer than what runs.
2. Downloads the server package and the release's checksums, and stops if they do not match.
3. Keeps the package that runs now.
4. Installs the new one as the service's user and restarts the service.
5. Waits for the server to answer. If it does not, the kept package is installed again and the service restarted.

Your data is not copied or moved. A version reads everything the version before it wrote and the other way round
(`server/data-format.ts` holds releases to that), which is what makes step 5 safe.

The log is `/var/lib/perseva-update/perseva/update.log`. The script and its settings belong to root
(`/usr/local/lib/perseva/update.sh`, `/etc/perseva/perseva.conf`); the button in the app can only ask for the newest
release, never name a version or an address.

Running work stops when the server restarts. Routines and queued work carry on afterwards; a turn of your own that
was cut off says so in its conversation. Update between runs where you can.

## Another kind of server

| How it was installed | How it is updated |
| --- | --- |
| Docker (`docker compose`) | `git pull && docker compose up -d --build` |
| Podman | `git pull`, then the compose command in `deploy/podman/README.md` |
| The package, by hand (`npm install -g perseva-<version>.tgz`) | install the new release's package the same way; Settings → Updates shows the exact command |
| A checkout (`pnpm`) | `git pull && pnpm install`, then restart |

For these the app shows the command and has no button.

## The desktop app

On Windows and Linux the app downloads a new version by itself and installs it when you restart, once the project
publishes builds for them.

On a Mac the app tells you when a version is out and opens its download page; you open the new copy and move it into
Applications in place of the old one. It cannot replace itself: macOS installs an update only over an app signed with
an Apple developer identity, and this project has none. Your chats and bots are kept either way; they are not inside
the app.

## The phone app

Download `Perseva-android.apk` from the newest release and open it: it installs over the one you have and you stay
paired. This works from one release to the next when both were signed with the project's release key. A build you
made yourself is signed with your own machine's key and must be removed before a released one is installed.

## A network that cannot reach GitHub

A server can read releases from a mirror. In `/etc/perseva/perseva.conf` add the two addresses and run
`deploy/vps/setup.sh` again:

```
RELEASE_API=https://mirror.example.com/perseva
RELEASE_DOWNLOAD=https://mirror.example.com/perseva/files
```

`RELEASE_API` answers `GET /releases/latest` with `{"tag_name": "v1.2.3"}`; `RELEASE_DOWNLOAD` serves
`/v1.2.3/perseva-1.2.3.tgz` and `/v1.2.3/SHA256SUMS`.
