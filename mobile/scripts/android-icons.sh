#!/bin/bash
# Copyright (c) 2026 the Perseva authors.
# Makes the Android launcher icons from the app's icon (build/brand/app-icon-cropped.png). Needs macOS's sips.
#   bash mobile/scripts/android-icons.sh
set -euo pipefail
cd "$(dirname "$0")/.."
SOURCE=../build/brand/app-icon-cropped.png
RES=android/app/src/main/res
TILE=3A3A3C
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# density:legacy icon:adaptive foreground. The art fills 84% of the foreground so a round mask never cuts the letter.
for spec in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
  IFS=: read -r density legacy foreground <<< "$spec"
  inner=$(( foreground * 84 / 100 ))
  sips -z "$legacy" "$legacy" "$SOURCE" --out "$RES/mipmap-$density/ic_launcher.png" >/dev/null
  cp "$RES/mipmap-$density/ic_launcher.png" "$RES/mipmap-$density/ic_launcher_round.png"
  sips -z "$inner" "$inner" "$SOURCE" --out "$WORK/inner.png" >/dev/null
  sips -p "$foreground" "$foreground" --padColor "$TILE" "$WORK/inner.png" --out "$RES/mipmap-$density/ic_launcher_foreground.png" >/dev/null
done
