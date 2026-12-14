"""packaging/check_release.py: the privacy check run before a release.

Only the documentation address 12:34:56:78:9A:BC is used here.
"""

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "packaging" / "check_release.py"
MAC = "12:34:56:78:9A:BC"

# Loaded by path: the folder name `packaging` clashes with the pip package.
_spec = importlib.util.spec_from_file_location("check_release", SCRIPT)
check_release = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_release)


def run(folders, mac=MAC):
    env = {k: v for k, v in os.environ.items() if k != "REAL_STRIP_MAC"}
    if mac is not None:
        env["REAL_STRIP_MAC"] = mac
    return subprocess.run(
        [sys.executable, str(SCRIPT), *map(str, folders)],
        env=env, capture_output=True, text=True, encoding="utf-8",
    )


def assert_no_address(result):
    out = (result.stdout + result.stderr).lower()
    for form in ("12:34:56:78:9a:bc", "12-34-56-78-9a-bc", "123456789abc"):
        assert form not in out


@pytest.fixture
def build(tmp_path):
    root = tmp_path / "build"
    (root / "resources").mkdir(parents=True)
    (root / "LED Strip.exe").write_bytes(b"MZ\x00" * 100)
    (root / "resources" / "app.asar").write_bytes(b"console.log('hello')")
    return root


def test_clean_build_passes(build):
    r = run([build])
    assert r.returncode == 0, r.stderr
    assert "privacy check passed: 2 files" in r.stdout


@pytest.mark.parametrize("form", [
    "12:34:56:78:9A:BC", "12:34:56:78:9a:bc", "12-34-56-78-9A-BC",
    "123456789ABC", "123456789abc",
])
@pytest.mark.parametrize("encoding", ["utf-8", "utf-16-le"])
def test_address_found(build, form, encoding):
    (build / "resources" / "app.asar").write_bytes(b"x" * 50 + form.encode(encoding) + b"y" * 50)
    r = run([build])
    assert r.returncode == 1
    assert "strip address found in:" in r.stderr and "app.asar" in r.stderr
    assert_no_address(r)


def test_address_given_without_separators(build):
    (build / "a.bin").write_bytes(b"12:34:56:78:9A:BC")
    assert run([build], mac="123456789abc").returncode == 1


def test_match_across_chunk_boundary(tmp_path, monkeypatch):
    monkeypatch.setattr(check_release, "CHUNK", 16)
    f = tmp_path / "big.bin"
    f.write_bytes(b"x" * 10 + MAC.encode() + b"y" * 40)  # starts in chunk 1, ends in chunk 2
    pats = check_release.patterns(check_release.parse_mac(MAC))
    assert check_release.file_contains(f, pats)
    f.write_bytes(b"x" * 100)
    assert not check_release.file_contains(f, pats)


@pytest.mark.parametrize("name", [".env", "settings.json", "Settings.JSON"])
def test_private_files_found(build, name):
    (build / "resources" / name).write_text("{}")
    r = run([build])
    assert r.returncode == 1
    assert "private file in the build:" in r.stderr and name in r.stderr


@pytest.mark.parametrize("mac", [None, "", "  "])
def test_missing_secret_fails(build, mac):
    r = run([build], mac=mac)
    assert r.returncode == 1
    assert "REAL_STRIP_MAC is not set" in r.stderr


@pytest.mark.parametrize("mac", ["12:34:56", "zz:34:56:78:9A:BC", "hello"])
def test_invalid_secret_fails(build, mac):
    r = run([build], mac=mac)
    assert r.returncode == 1
    assert "is not a MAC address" in r.stderr


def test_missing_folder_fails(tmp_path):
    r = run([tmp_path / "nope"])
    assert r.returncode == 1
    assert "folder not found" in r.stderr


def test_several_folders(build, tmp_path):
    service = tmp_path / "led-service"
    service.mkdir()
    (service / "led-service.exe").write_bytes(MAC.lower().encode())
    r = run([build, service])
    assert r.returncode == 1
    assert "led-service.exe" in r.stderr
    assert_no_address(r)
