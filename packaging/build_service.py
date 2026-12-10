"""Build the LED service into a folder with `led-service.exe` (PyInstaller).

Run with the repo's virtual environment, from anywhere:

    .venv/Scripts/python.exe packaging/build_service.py

Output: `dist/led-service/` (the exe and the Python runtime it needs).
Work files: `build/pyinstaller/`. Both folders are ignored by git.

Why these options:
- one folder, not one file: a one-file exe unpacks itself into a temp
  folder on every start, which costs seconds right at sign-in;
- console program: the app talks to the service over stdin/stdout pipes, and
  starts it with a hidden window, so no console appears;
- bleak picks its Windows backend at run time, and the `winrt` packages load
  their parts dynamically, so PyInstaller's import scan misses them: they
  are collected explicitly.
"""

import sys
from pathlib import Path

import PyInstaller.__main__

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    PyInstaller.__main__.run(
        [
            str(ROOT / "packaging" / "service_entry.py"),
            "--name=led-service",
            "--onedir",
            "--console",
            "--noconfirm",
            "--clean",
            f"--distpath={ROOT / 'dist'}",
            f"--workpath={ROOT / 'build' / 'pyinstaller'}",
            f"--specpath={ROOT / 'build' / 'pyinstaller'}",
            f"--paths={ROOT}",
            "--collect-submodules=service",
            "--collect-submodules=bleak",
            "--collect-submodules=winrt",
            "--hidden-import=win32api",
            "--hidden-import=win32con",
            "--hidden-import=win32gui",
            "--hidden-import=win32event",
            *sys.argv[1:],
        ]
    )


if __name__ == "__main__":
    main()
