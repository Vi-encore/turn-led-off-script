import pytest

from service import bledom
from service.led import LedConnection, NotConnectedError
from service.protocol import ProtocolError
from service.state_store import StateStore
from service.strips import GroupConfig, StripConfig, Strips, parse_config

from .fakes import FakeStrip, wait_until

TABLE = "AA:BB:CC:DD:EE:01"
SHELF = "AA:BB:CC:DD:EE:02"
BED = "AA:BB:CC:DD:EE:03"


class Bench:
    """One FakeStrip per address, so writes can be checked per strip."""

    def __init__(self, tmp_path):
        self.fakes: dict[str, FakeStrip] = {}
        self.changes = 0
        self.strips = Strips(StateStore(tmp_path / "s.json"), self.make, self.changed)

    def changed(self):
        self.changes += 1

    def make(self, address, memory):
        fake = self.fakes.setdefault(address, FakeStrip())
        return LedConnection(address, memory, client_factory=fake.factory, write_interval=0.0, min_delay=0.01,
                             max_delay=0.05, connect_timeout=0.3, startup_window=0)

    async def connected(self, *addresses):
        await wait_until(lambda: all(self.strips.get(a).connection == "connected" for a in addresses))


@pytest.fixture
async def bench(tmp_path):
    b = Bench(tmp_path)
    yield b
    await b.strips.stop()


def desk(joined=True, night_light=False, off_with_pc=True):
    return GroupConfig("desk", joined=joined, night_light=night_light, off_with_pc=off_with_pc)


async def configure_desk_and_bed(bench, **group):
    await bench.strips.configure(
        [StripConfig(TABLE, group="desk"), StripConfig(SHELF, group="desk"), StripConfig(BED)],
        [desk(**group)],
    )
    await bench.connected(TABLE, SHELF, BED)


# ------------------------------------------------------------ parse_config

def test_parse_config_with_defaults():
    strips, groups = parse_config(
        {"strips": [{"address": TABLE.lower(), "group": "desk"}], "groups": [{"id": "desk"}]}
    )
    assert strips == [StripConfig(TABLE, group="desk", night_light=False, off_with_pc=True, connected=True)]
    assert groups == [GroupConfig("desk", joined=True, night_light=False, off_with_pc=True)]


@pytest.mark.parametrize(
    "params",
    [
        {"strips": [{"address": "nope"}]},
        {"strips": [{"address": TABLE}, {"address": TABLE}]},
        {"strips": [{"address": TABLE, "group": "ghost"}]},
        {"strips": [{"address": TABLE, "connected": "yes"}]},
        {"groups": [{"id": ""}]},
        {"groups": [{"id": "a"}, {"id": "a"}]},
        {"strips": "all of them"},
    ],
)
def test_parse_config_rejects(params):
    with pytest.raises(ProtocolError) as e:
        parse_config(params)
    assert e.value.code == "invalid_params"


# --------------------------------------------------------------- configure

async def test_adding_a_strip_keeps_the_other_connection(bench):
    await bench.strips.configure([StripConfig(TABLE)], [])
    await bench.connected(TABLE)
    await bench.strips.configure([StripConfig(TABLE), StripConfig(SHELF)], [])
    await bench.connected(TABLE, SHELF)
    assert len(bench.fakes[TABLE].clients) == 1


async def test_removing_a_strip_disconnects_and_forgets_it(bench):
    await bench.strips.configure([StripConfig(TABLE), StripConfig(SHELF)], [])
    await bench.connected(TABLE, SHELF)
    await bench.strips.get(SHELF).set_color(1, 2, 3)
    await bench.strips.configure([StripConfig(TABLE)], [])
    assert bench.strips.get(SHELF) is None
    assert not bench.fakes[SHELF].clients[0].connected
    assert bench.fakes[SHELF].data == [bledom.color(1, 2, 3)]  # nothing sent on removal
    assert [s["address"] for s in bench.strips.summary()["strips"]] == [TABLE]


async def test_connection_switch_releases_and_reconnects(bench):
    await bench.strips.configure([StripConfig(TABLE)], [])
    await bench.connected(TABLE)
    await bench.strips.configure([StripConfig(TABLE, connected=False)], [])
    assert bench.strips.get(TABLE).connection == "released"
    await bench.strips.configure([StripConfig(TABLE)], [])
    await bench.connected(TABLE)


async def test_strip_added_released_never_connects(bench):
    await bench.strips.configure([StripConfig(TABLE, connected=False)], [])
    assert bench.strips.get(TABLE).connection == "released"
    assert bench.fakes[TABLE].clients == []


# ----------------------------------------------------------------- targets

async def test_group_target_reaches_every_member(bench):
    await configure_desk_and_bed(bench)
    leds = bench.strips.resolve({"group": "desk"})
    assert {led.address for led in leds} == {TABLE, SHELF}


async def test_split_group_is_not_a_target(bench):
    await configure_desk_and_bed(bench, joined=False)
    with pytest.raises(ProtocolError):
        bench.strips.resolve({"group": "desk"})
    assert [led.address for led in bench.strips.resolve({"strip": TABLE.lower()})] == [TABLE]


@pytest.mark.parametrize("target", [None, {}, {"strip": SHELF}, {"group": "ghost"}, {"all": True}, {"strip": TABLE, "group": "desk"}])
async def test_bad_targets(bench, target):
    await bench.strips.configure([StripConfig(TABLE)], [GroupConfig("desk")])
    with pytest.raises(ProtocolError):
        bench.strips.resolve(target)


async def test_all_leaves_out_released_strips(bench):
    await bench.strips.configure([StripConfig(TABLE), StripConfig(SHELF, connected=False)], [])
    assert [led.address for led in bench.strips.resolve({"all": True}, allow_all=True)] == [TABLE]


async def test_group_with_only_released_members_is_not_connected(bench):
    await bench.strips.configure([StripConfig(TABLE, group="desk", connected=False)], [desk()])
    with pytest.raises(NotConnectedError):
        bench.strips.resolve({"group": "desk"})


# ------------------------------------------------------------------- flags

async def test_grouped_strip_takes_flags_from_its_group(bench):
    await bench.strips.configure(
        [StripConfig(TABLE, group="desk", night_light=False, off_with_pc=True), StripConfig(BED, night_light=True, off_with_pc=False)],
        [desk(night_light=True, off_with_pc=False)],
    )
    assert bench.strips.effective(TABLE) == (True, False)
    assert {led.address for led in bench.strips.with_flag("night_light")} == {TABLE, BED}
    assert bench.strips.with_flag("off_with_pc") == []


async def test_split_group_keeps_its_flags(bench):
    await configure_desk_and_bed(bench, joined=False, night_light=True)
    assert {led.address for led in bench.strips.with_flag("night_light")} == {TABLE, SHELF}


async def test_released_strips_have_no_flags(bench):
    await bench.strips.configure([StripConfig(TABLE, night_light=True, connected=False)], [])
    assert bench.strips.with_flag("night_light") == []


# ----------------------------------------------------------------- summary

def group_summary(bench):
    return bench.strips.summary()["groups"][0]


async def test_group_summary_power_and_color(bench):
    await configure_desk_and_bed(bench)
    table, shelf = bench.strips.get(TABLE), bench.strips.get(SHELF)
    assert group_summary(bench)["power"] == "off"

    await table.set_power(True)
    assert group_summary(bench)["power"] == "partial"
    await shelf.set_power(True)
    assert group_summary(bench)["power"] == "on"

    await table.set_color(255, 0, 0)
    await shelf.set_color(255, 0, 0)
    assert group_summary(bench)["color"] == [255, 0, 0]
    await table.set_color(0, 0, 255)
    assert group_summary(bench)["color"] == "mixed"
    assert group_summary(bench)["brightness"] is None


async def test_group_power_counts_only_connected_members(bench):
    await configure_desk_and_bed(bench)
    await bench.strips.get(TABLE).set_power(True)
    await bench.strips.configure(
        [StripConfig(TABLE, group="desk"), StripConfig(SHELF, group="desk", connected=False), StripConfig(BED)],
        [desk()],
    )
    summary = group_summary(bench)
    assert summary["power"] == "on"
    assert summary["connected"] == 1
    assert summary["members"] == [TABLE, SHELF]


async def test_strip_summary_lists_strips_in_config_order_with_group(bench):
    await bench.strips.configure([StripConfig(BED), StripConfig(TABLE, group="desk")], [desk()])
    strips = bench.strips.summary()["strips"]
    assert [(s["address"], s["group"]) for s in strips] == [(BED, None), (TABLE, "desk")]


async def test_state_changes_are_reported(bench):
    await bench.strips.configure([StripConfig(TABLE)], [])
    before = bench.changes
    await bench.connected(TABLE)
    await bench.strips.get(TABLE).set_power(True)
    assert bench.changes > before
