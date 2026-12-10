from service.__main__ import parse_args


def test_sync_enabled_by_default():
    assert parse_args([]).no_night_light_sync is False


def test_no_night_light_sync_flag():
    assert parse_args(["--no-night-light-sync"]).no_night_light_sync is True
