import pytest

from service import bledom


def test_power_on_matches_legacy_frame():
    assert bledom.power(True) == bytes.fromhex("7E 04 04 01 00 00 FF 00 EF")


def test_power_off_matches_legacy_frame():
    assert bledom.power(False) == bytes.fromhex("7E 04 04 00 00 00 FF 00 EF")


def test_color_frame():
    assert bledom.color(255, 120, 0) == bytes.fromhex("7E 07 05 03 FF 78 00 10 EF")


def test_brightness_frame():
    assert bledom.brightness(40) == bytes.fromhex("7E 04 01 28 01 FF FF 00 EF")


@pytest.mark.parametrize("frame", [bledom.power(True), bledom.color(1, 2, 3), bledom.brightness(0)])
def test_every_frame_is_nine_bytes_with_markers(frame):
    assert len(frame) == 9
    assert frame[0] == 0x7E and frame[-1] == 0xEF


@pytest.mark.parametrize("rgb", [(256, 0, 0), (0, -1, 0), (0, 0, 300)])
def test_color_out_of_range(rgb):
    with pytest.raises(bledom.CommandError):
        bledom.color(*rgb)


@pytest.mark.parametrize("value", [-1, 101, 150])
def test_brightness_out_of_range(value):
    with pytest.raises(bledom.CommandError):
        bledom.brightness(value)


@pytest.mark.parametrize("value", [True, 1.5, "50", None])
def test_non_integers_are_rejected(value):
    with pytest.raises(bledom.CommandError):
        bledom.brightness(value)
