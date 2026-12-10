import json

from service.state_store import StateStore

ADDR = "AA:BB:CC:DD:EE:FF"
OTHER = "11:22:33:44:55:66"


async def test_strips_are_remembered_separately(tmp_path):
    path = tmp_path / "state.json"
    store = StateStore(path, min_interval=0.01)
    store.strip(ADDR).update(color=(255, 0, 0))
    store.strip(OTHER).update(color=(255, 255, 0), brightness=30)
    await store.flush()

    reloaded = StateStore(path)
    reloaded.load()
    assert reloaded.strip(ADDR).color == (255, 0, 0)
    assert reloaded.strip(OTHER).color == (255, 255, 0)
    assert reloaded.strip(OTHER).brightness == 30
    assert json.loads(path.read_text())["strips"][ADDR] == {"color": [255, 0, 0], "brightness": None}


async def test_old_format_goes_to_the_first_strip_and_is_rewritten(tmp_path):
    path = tmp_path / "state.json"
    path.write_text(json.dumps({"color": [255, 140, 60], "brightness": 60}), encoding="utf-8")
    store = StateStore(path)
    store.load()
    first = store.strip(ADDR)
    second = store.strip(OTHER)
    assert (first.color, first.brightness) == ((255, 140, 60), 60)
    assert (second.color, second.brightness) == (None, None)
    await store.flush()
    assert json.loads(path.read_text()) == {"strips": {ADDR: {"color": [255, 140, 60], "brightness": 60}}}


async def test_forgotten_strip_is_dropped_from_the_file(tmp_path):
    path = tmp_path / "state.json"
    store = StateStore(path, min_interval=0.01)
    store.strip(ADDR).update(brightness=10)
    store.strip(OTHER).update(brightness=20)
    store.forget(OTHER)
    await store.flush()
    assert list(json.loads(path.read_text())["strips"]) == [ADDR]


def test_corrupted_state_file_is_treated_as_empty(tmp_path, caplog):
    path = tmp_path / "state.json"
    path.write_text("{broken", encoding="utf-8")
    store = StateStore(path)
    store.load()
    memory = store.strip(ADDR)
    assert memory.color is None and memory.brightness is None
    assert any(r.levelname == "WARNING" for r in caplog.records)


def test_invalid_values_in_state_file_are_ignored(tmp_path):
    path = tmp_path / "state.json"
    path.write_text(json.dumps({"strips": {ADDR: {"color": [999, 0, 0], "brightness": True}}}), encoding="utf-8")
    store = StateStore(path)
    store.load()
    memory = store.strip(ADDR)
    assert memory.color is None and memory.brightness is None


def test_addresses_are_case_insensitive(tmp_path):
    path = tmp_path / "state.json"
    path.write_text(json.dumps({"strips": {ADDR.lower(): {"color": [1, 2, 3], "brightness": 4}}}), encoding="utf-8")
    store = StateStore(path)
    store.load()
    assert store.strip(ADDR).color == (1, 2, 3)
