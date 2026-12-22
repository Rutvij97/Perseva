#!/usr/bin/env python3
"""Rename the product to Perseva across the repository, exactly and repeatably.

Run from the repository root:  python3 scripts/rename-identity.py [--check]

Every form of the inherited names (OpenMausBot, MausBot, OpenMaus, openmausbot, mausbot, the short form Maus on its own, and the
fork's interim openbot) becomes the same-cased form of Perseva, in file contents and in file names. What is matched against the world outside this repository
is left exactly as it is:
  - web addresses and hosts of upstream's services, container images, store and social links;
  - the licence, notice and third-party files, and any copyright line;
  - this file, which has to name them;
  - vendored code and the lockfile.
--check changes nothing and exits 1 if any unprotected old name remains.
"""
import os
import re
import subprocess
import sys

NEW = "perseva"
# "OpenMaus" is the same name cut short.
NAME = re.compile(r"openmaus(?:bot)?|mausbot", re.IGNORECASE)
# The short form on its own: a part of an identifier (MausAvatar, MAUS_COLORS, maus.id, ruiMaus), a value ("maus"), a
# system user (/home/maus). Never inside another word: "Bildschirmauswahl" and "Supamaus" are not it.
SHORT = [
    (re.compile(r"(?<![A-Za-z])MAUS(?![a-z])"), "PERSEVA"),
    (re.compile(r"(?<![A-Z])Mauses(?![a-z])"), "Persevas"),
    (re.compile(r"(?<![A-Z])Maus(?![a-z])"), "Perseva"),
    (re.compile(r"(?<=%5C)Maus(?![a-z])"), "Perseva"),
    (re.compile(r"(?<![A-Za-z])mauses(?![a-z])"), "persevas"),
    (re.compile(r"(?<![A-Za-z])maus(?![a-z])"), "perseva"),
    (re.compile(r"(?<=\\n)maus(?![a-z])"), "perseva"),
]
# In files written in another language "Maus" is, or may sit inside, an ordinary word (German: a computer mouse). There
# only what cannot be a word is renamed: a made-up address and a file kind.
WORDS_ONLY = re.compile(r"^src/locales/(?!en\.json$)[a-z-]+\.json$|^companion/.*/locales/|\.(?:de|pt|es|fr|it|ja|ko|zh)\.mdx?$")
ALWAYS = [
    (re.compile(r"(?<![A-Za-z])maus(?=\.example\b)"), "perseva"),
    (re.compile(r"(?<=%2F)maus(?=\.example\b)"), "perseva"),
    (re.compile(r"(?<![A-Za-z])maus(?=backup\b|team\b)"), "perseva"),
]
# Upstream's company and mascot name, as its own licence and notices give it.
KEEP_SHORT = [re.compile(r"Supa[Mm]aus[A-Za-z]*"), re.compile(r"Bildschirmauswahl")]
# The fork's interim name. `openBot…` in camelCase is the verb "open" and a bot, never the product, so case is exact.
INTERIM = re.compile(r"(?<![A-Za-z])(?:openbot|OpenBot|OPENBOT)(?![a-z])")

SKIP_PATHS = re.compile(
    r"^(?:scripts/rename-identity\.py$|third_party/|electron/vendor/|\.baseline/|node_modules/)"
    r"|^(?:LICENSE|NOTICE|LICENSING\.md|CLA\.md|pnpm-lock\.yaml)$"
)

TLD = r"(?:com|org|net|page|pages|cloud|si|dev)"
OURS = re.compile(r"(?:https?|wss?)://(?:[^/\s]*@)?(?:localhost|127\.0\.0\.1|\[::1\]|[^/\s:]*\.(?:local|test|invalid|example|localhost))(?![A-Za-z0-9.-])", re.IGNORECASE)
URL = re.compile(r"(?:https?|wss?)://[^\s\"'`<>)\]},]+", re.IGNORECASE)
# A host or mail domain written without a scheme, escaped for a pattern or not: found at its name, then read leftwards.
HOST_TAIL = re.compile(r"maus(?:bot)?\\?\." + TLD + r"\b(?!\.[cm]?[jt]sx?\b)(?!-library)", re.IGNORECASE)
HOST_CHAR = re.compile(r"[A-Za-z0-9*_.\\-]")
PROTECTED = [
    # Upstream's repository, images and package page, and its store and social pages.
    # Written plainly or escaped inside a pattern, and read to the end of the word so an alternation of image names is kept.
    re.compile(r"milind-soni\\*/[^\s\"'`,;<>]+", re.IGNORECASE),
    re.compile(r"ghcr\\*\.io\\*/[^\s\"'`,;<>]+", re.IGNORECASE),
    re.compile(r"(?:x|twitter)\.com/[A-Za-z0-9_]*(?:openmaus|mausbot)[A-Za-z0-9_]*", re.IGNORECASE),
    re.compile(r"apps\.apple\.com/[^\s\"'`<>)]+", re.IGNORECASE),
    re.compile(r"npmjs\.com/package/[a-z0-9-]+", re.IGNORECASE),
    # Upstream's phone app as its own releases name the file.
    re.compile(r"OpenMausBot\.apk"),
    # Upstream's licence and notice as they are shipped beside ours.
    re.compile(r"OpenMausBot-(?:LICENSE|NOTICE)[A-Za-z.]*"),
]


def cased(old: str) -> str:
    if old.isupper():
        return NEW.upper()
    return NEW.capitalize() if old[0].isupper() else NEW


def protected_spans(text: str) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    for match in URL.finditer(text):
        # An address on this computer or in a test's made-up domain is ours to rename; any other is the world's.
        if NAME.search(match.group(0)) and not OURS.match(match.group(0)):
            spans.append(match.span())
    for match in HOST_TAIL.finditer(text):
        start = match.start()
        while start > 0 and HOST_CHAR.match(text[start - 1]):
            start -= 1
        spans.append((start, match.end()))
    for pattern in PROTECTED + KEEP_SHORT:
        spans.extend(match.span() for match in pattern.finditer(text))
    if "opyright" in text or "OPYRIGHT" in text:
        offset = 0
        for line in text.split("\n"):
            if "opyright" in line.lower() and NAME.search(line):
                spans.append((offset, offset + len(line)))
            offset += len(line) + 1
    return spans


def rename_text(text: str, path: str = "") -> str:
    if not NAME.search(text) and not INTERIM.search(text) and "maus" not in text.lower():
        return text
    short = ALWAYS if WORDS_ONLY.search(path) else ALWAYS + SHORT
    spans = sorted(protected_spans(text))
    out: list[str] = []
    at = 0

    def free(piece: str) -> str:
        piece = INTERIM.sub(lambda m: cased(m.group(0)), NAME.sub(lambda m: cased(m.group(0)), piece))
        for pattern, new in short:
            piece = pattern.sub(new, piece)
        return piece

    for start, end in spans:
        if end <= at:
            continue
        start = max(start, at)
        out.append(free(text[at:start]))
        out.append(text[start:end])
        at = end
    out.append(free(text[at:]))
    return "".join(out)


def tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], capture_output=True, check=True).stdout.decode()
    return [path for path in out.split("\0") if path and not SKIP_PATHS.search(path)]


def main() -> int:
    check = "--check" in sys.argv
    left: list[str] = []
    changed = moved = 0
    for path in tracked():
        if not os.path.isfile(path) or os.path.islink(path):
            continue
        try:
            with open(path, encoding="utf-8") as handle:
                text = handle.read()
        except (UnicodeDecodeError, OSError):
            text = None
        if text is not None:
            renamed = rename_text(text, path)
            if renamed != text:
                if check:
                    left.append(path)
                else:
                    with open(path, "w", encoding="utf-8") as handle:
                        handle.write(renamed)
                    changed += 1
        target = rename_text(path, path)
        if target != path:
            if check:
                left.append(f"{path} (file name)")
            else:
                if os.path.exists(target):
                    raise SystemExit(f"cannot rename {path}: {target} exists")
                os.makedirs(os.path.dirname(target) or ".", exist_ok=True)
                subprocess.run(["git", "mv", path, target], check=True)
                moved += 1
    if check:
        for path in left:
            print(path)
        print(f"{len(left)} file(s) still carry an old name" if left else "no old name remains outside what is protected")
        return 1 if left else 0
    print(f"contents changed in {changed} files; {moved} files renamed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
