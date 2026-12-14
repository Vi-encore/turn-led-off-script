"""Check a build for private data before it is released.

Usage (the address comes from the environment, never from the command line,
so it does not end up in shell history or a CI log):

    set REAL_STRIP_MAC=<the strip's address>
    python packaging/check_release.py app/dist/win-unpacked dist/led-service

Fails (exit code 1) when:
- REAL_STRIP_MAC is not set or is not a MAC address;
- any file under the given folders contains the address: upper or lower
  case, with ':' or '-' or no separators, as UTF-8 or UTF-16LE text;
- the build contains a file named `.env` or `settings.json`.

Only file paths and counts are printed, never the address. The release
workflow (.github/workflows/release.yml) runs this before publishing; see
docs/app/walkthrough.md, "Release workflow".
"""

import os
import re
import sys
from pathlib import Path

ENV_VAR = "REAL_STRIP_MAC"
FORBIDDEN_NAMES = {".env", "settings.json"}
CHUNK = 1 << 20  # 1 MiB


def parse_mac(value: str) -> list[str]:
    """The address as 6 hex bytes, or ValueError."""
    parts = re.split(r"[:\-]", value.strip()) if re.search(r"[:\-]", value) else re.findall(r"..", value.strip())
    if len(parts) != 6 or not all(re.fullmatch(r"[0-9A-Fa-f]{2}", p) for p in parts):
        raise ValueError("not a MAC address")
    return [p.upper() for p in parts]


def patterns(parts: list[str]) -> list[bytes]:
    """Every byte form of the address that the scan looks for."""
    texts = set()
    for sep in (":", "-", ""):
        joined = sep.join(parts)
        texts.add(joined)
        texts.add(joined.lower())
    out = set()
    for text in texts:
        out.add(text.encode("ascii"))
        out.add(text.encode("utf-16-le"))
    return sorted(out)


def file_contains(path: Path, pats: list[bytes]) -> bool:
    """True if the file contains any pattern; reads in chunks with overlap."""
    overlap = max(len(p) for p in pats) - 1
    tail = b""
    with path.open("rb") as f:
        while chunk := f.read(CHUNK):
            data = tail + chunk
            if any(p in data for p in pats):
                return True
            tail = data[-overlap:]
    return False


def check(roots: list[Path], mac: str) -> list[str]:
    """Problems found under `roots`, as printable lines without the address."""
    pats = patterns(parse_mac(mac))
    problems = []
    for root in roots:
        if not root.is_dir():
            problems.append(f"folder not found: {root}")
            continue
        for path in sorted(p for p in root.rglob("*") if p.is_file()):
            if path.name.lower() in FORBIDDEN_NAMES:
                problems.append(f"private file in the build: {path}")
            if file_contains(path, pats):
                problems.append(f"strip address found in: {path}")
    return problems


def main(argv: list[str]) -> int:
    if not argv:
        print("usage: check_release.py FOLDER [FOLDER ...]", file=sys.stderr)
        return 2
    mac = os.environ.get(ENV_VAR, "")
    if not mac.strip():
        print(f"{ENV_VAR} is not set: add it as a repository secret (Settings → Secrets and variables → Actions)", file=sys.stderr)
        return 1
    try:
        parse_mac(mac)
    except ValueError:
        print(f"{ENV_VAR} is not a MAC address (expected 6 hex bytes)", file=sys.stderr)
        return 1
    roots = [Path(a) for a in argv]
    problems = check(roots, mac)
    files = sum(1 for r in roots if r.is_dir() for p in r.rglob("*") if p.is_file())
    for line in problems:
        print(line, file=sys.stderr)
    if problems:
        print(f"privacy check FAILED: {len(problems)} problem(s) in {files} files", file=sys.stderr)
        return 1
    print(f"privacy check passed: {files} files, no strip address, no private files")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
