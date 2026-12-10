from types import SimpleNamespace

from service import discovery


def test_looks_like_strip():
    assert discovery.looks_like_strip("ELK-BLEDOM")
    assert discovery.looks_like_strip("Triones-123")
    assert not discovery.looks_like_strip("Galaxy Buds")
    assert not discovery.looks_like_strip(None)


async def test_scan_flags_and_sorts():
    def dev(address, name, rssi):
        return SimpleNamespace(address=address, name=name), SimpleNamespace(local_name=None, rssi=rssi)

    async def fake_discover(timeout, return_adv):
        assert return_adv is True
        return {
            "1": dev("01", "Galaxy Buds", -40),
            "2": dev("02", "ELK-BLEDOM", -80),
            "3": dev("03", None, -30),
            "4": dev("04", "ledstrip", -60),
        }

    result = await discovery.scan(1, discover=fake_discover)
    assert [d["address"] for d in result] == ["04", "02", "03", "01"]
    assert [d["likely_strip"] for d in result] == [True, True, False, False]
    assert result[1] == {"address": "02", "name": "ELK-BLEDOM", "rssi": -80, "likely_strip": True}
