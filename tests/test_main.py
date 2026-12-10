import pytest

from service.__main__ import parse_args


def test_address_argument():
    assert parse_args(["--address", "aa:bb:cc:dd:ee:ff"]).address == "aa:bb:cc:dd:ee:ff"


def test_night_light_flag_is_gone():
    # Night Light is now part of the configuration the app sends.
    with pytest.raises(SystemExit):
        parse_args(["--no-night-light-sync"])
