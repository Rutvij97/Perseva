# Perseva on your phone

A phone app that pairs with your Perseva server and opens it. You scan the code your server shows (or type its
address and a pairing code) once; after that the app opens straight into your bots.

## What it does

- **Pairs by code.** In Perseva on your server, open **Settings → Computers** and, under **This server**, choose
  **Create code**. Scan the code with the app, or choose **Type the address and code**. A code works once.
- **Stays signed in.** The session your server gives the phone is kept in the app. Opening the app later goes straight
  to your server.
- **Shows the whole app.** Inside is Perseva's own phone-size interface, served by your server: bots, group chats,
  goals, automations, approvals and settings.
- **Says what is wrong.** If the server cannot be reached, or the phone was signed out on the server, the app says so
  and offers to try again or pair with another server.
- **Keeps other sites out.** Only your paired server's pages load inside the app. A link to anywhere else opens in the
  phone's browser.
- **Saves files to the phone.** A file you download in the app (an attachment, a table, a page, a code block) goes
  to the phone's Downloads, and the app says so.
- **Back does what a phone's Back does.** It closes what is open in the order you opened it (a menu, a dialog, a
  panel, the drawer, the conversation) before it leaves the app.

## What it needs

- A Perseva server the phone can reach over **HTTPS**: `deploy/vps/setup.sh --public` gives a server one, or use a
  domain of your own. Plain HTTP is accepted only for an address on your own network or tailnet.
- Android 8.0 or later. The iPhone app is built from the same project and needs Xcode (see below).

## What it does not do yet

- **No alerts while the app is closed.** A reply or a question reaches the phone when the app is open.
- **Servers only.** It connects to a Perseva server by its address. Pairing with the desktop app on a computer over
  Wi-Fi, without a server address, is not in this version.

## How it is built

The app is a thin shell ([Capacitor](https://capacitorjs.com)) around three pieces:

| Piece | Where | What it does |
|---|---|---|
| The connect screen | [`www/`](www/) | The only screen of the app's own: scan, type, connecting, and the two failure screens. Plain HTML, CSS and JavaScript, shared by Android and iPhone. |
| Reading a pairing | [`www/pairing.js`](www/pairing.js) | Reads a scanned or typed pairing and decides which address to use. Tested in [`test/`](test/). |
| The native part | [`android/app/src/main/java/com/perseva/mobile/`](android/app/src/main/java/com/perseva/mobile/) | Redeems the code at the server, puts the session into the web view's cookie store, remembers the server, opens it, and sends every other address to the phone's browser. |

Pairing uses the server's ordinary route: `POST /api/auth/pair` with the one-time code, answered with a session cookie.
Nothing on the server is special to the app.

## Build it

You need Node 24, a Java 21 kit and the Android SDK (platform 36, build tools 36).

```sh
cd mobile
npm ci
npx cap sync android
cd android && ./gradlew assembleDebug
```

The app file is `android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to a phone and open it to install, or
with a phone connected: `adb install -r app/build/outputs/apk/debug/app-debug.apk`.

A debug build is signed with a key made on the computer that built it. To hand the app to other people, or to update
an installed copy from another computer, sign a release build with a key you keep: the key never belongs in this
repository. Name it to the build with four environment variables and build the release instead:

```sh
PERSEVA_ANDROID_KEYSTORE=/path/to/release.jks PERSEVA_ANDROID_KEYSTORE_PASSWORD=… \
PERSEVA_ANDROID_KEY_ALIAS=… PERSEVA_ANDROID_KEY_PASSWORD=… ./gradlew assembleRelease
```

The app's version is the project's own (`version` in the repository's `package.json`), and its Android version number
rises with it, so each released build installs over the one before and the phone stays paired. Published versions
carry the app as `Perseva-android.apk` ([how a version is published](../docs/releasing.md)).

```sh
npm test              # the pairing reader's tests
```

### iPhone

The same project builds for iPhone on a Mac with Xcode installed:

```sh
npx cap add ios
npx cap open ios
```

The native part has to be written for iPhone as well (the Android one is the model), and without a paid Apple
developer account an app installs only on your own iPhone and stops opening after seven days until it is installed
again.
