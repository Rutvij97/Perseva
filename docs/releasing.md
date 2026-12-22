# Publishing a version

For whoever maintains the repository. People who run Perseva get a version through what is described in
[updating.md](updating.md); this page is how a version comes to exist.

## Once, before the first release

1. Name the repository in `package.json`: `"repository": "github:<owner>/<name>"`. Everything that looks for a newer
   version reads this one line (`shared/release-source.ts`). Until it is there, no copy of Perseva checks anywhere.
2. Make an Android signing key and keep it outside the repository. Add four secrets to the GitHub repository:
   `ANDROID_KEYSTORE_BASE64` (the keystore file, base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
   `ANDROID_KEY_PASSWORD`. Without them the release carries a debug build, which a phone installs only over another
   debug build. Keep the key: an app signed with a different one cannot replace the one people have.

## Each release

1. Raise `version` in `package.json` (and `mobile/package.json` to match). Versions are `X.Y.Z`.
2. Say what changed in the release's notes on GitHub, for the person using it.
3. If the way data is stored changed, follow the two-release rule in `server/data-format.ts`: the version before must
   be able to read what this one writes, because an update that does not come up is undone by installing the version
   before.
4. Commit, then tag that commit `v<version>` and push the tag.

Pushing the tag runs `.github/workflows/release.yml`: it checks that the tag is the version, runs the type check, the
lint and the shell and phone-app tests, builds the server package and the Android app, and publishes a release with
both and a `SHA256SUMS` file.

## The Mac app

It is built on a Mac and attached by hand:

```bash
pnpm package:mac
gh release upload v<version> release/Perseva-<version>-arm64.dmg
```

The build is signed ad hoc, so macOS asks the person to confirm the first time it is opened and the app cannot update
itself; it tells them when a version is out and opens the release's page.

## Before telling anyone

On a server installed with `deploy/vps/setup.sh`, run `sudo perseva update --check`, then `sudo perseva update`, and
open the app. To try an update before it is published, point one server at a folder you serve yourself (the mirror
settings in [updating.md](updating.md)).

A release marked as a pre-release on GitHub is not offered to anyone: the check reads the newest full release.
