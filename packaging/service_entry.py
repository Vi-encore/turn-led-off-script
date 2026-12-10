"""Entry script for the packaged LED service (`led-service.exe`).

PyInstaller needs a script to start from; `python -m service` runs a package
with relative imports, which a frozen exe cannot do directly. This script
only calls the same `main()`, so the exe takes the same arguments.
"""

from service.__main__ import main

if __name__ == "__main__":
    main()
