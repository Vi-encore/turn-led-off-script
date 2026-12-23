"""All configured strips and groups, and how commands find their strips.

The app owns the list (names, membership, checkboxes) and sends it with the
`configure` command. This module keeps one LedConnection per strip, applies a
new configuration as a difference (a strip that did not change keeps its
connection), resolves command targets to connections, and summarizes groups
for the `state` event.

Group rules (see the strip-groups spec):
* a grouped strip takes Night Light, "turn off with the PC" from its group;
  the connection switch is per strip (the app sets all members at once);
* a group is a command target only while it is joined;
* group power is on / off / partial over its connected members, and group
  color/brightness is the shared value or "mixed".
"""

import logging
import re
from dataclasses import dataclass
from typing import Callable, Iterable

from .led import LedConnection, NotConnectedError
from .protocol import ErrorCode, ProtocolError
from .state_store import StateStore, StripMemory

log = logging.getLogger(__name__)

MAC_RE = re.compile(r"^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$")


@dataclass(frozen=True)
class StripConfig:
    address: str
    group: str | None = None
    night_light: bool = False
    off_with_pc: bool = True
    connected: bool = True


@dataclass(frozen=True)
class GroupConfig:
    id: str
    joined: bool = True
    night_light: bool = False
    off_with_pc: bool = True


def parse_config(params: dict) -> tuple[list[StripConfig], list[GroupConfig]]:
    """Validate a `configure` request. Raises invalid_params, never half-applies."""

    def bad(message: str) -> ProtocolError:
        return ProtocolError(ErrorCode.INVALID_PARAMS, message)

    def flag(entry: dict, name: str, default: bool) -> bool:
        value = entry.get(name, default)
        if not isinstance(value, bool):
            raise bad(f"'{name}' must be true or false")
        return value

    raw_groups = params.get("groups", [])
    raw_strips = params.get("strips", [])
    if not isinstance(raw_groups, list) or not isinstance(raw_strips, list):
        raise bad("'strips' and 'groups' must be lists")

    groups: list[GroupConfig] = []
    for entry in raw_groups:
        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not entry["id"]:
            raise bad("every group needs a non-empty 'id'")
        if any(g.id == entry["id"] for g in groups):
            raise bad(f"group '{entry['id']}' is listed twice")
        groups.append(
            GroupConfig(
                entry["id"],
                joined=flag(entry, "joined", True),
                night_light=flag(entry, "night_light", False),
                off_with_pc=flag(entry, "off_with_pc", True),
            )
        )

    group_ids = {g.id for g in groups}
    strips: list[StripConfig] = []
    for entry in raw_strips:
        address = entry.get("address") if isinstance(entry, dict) else None
        if not isinstance(address, str) or not MAC_RE.match(address):
            raise bad("every strip needs an 'address' like AA:BB:CC:DD:EE:FF")
        address = address.upper()
        if any(s.address == address for s in strips):
            raise bad(f"strip {address} is listed twice")
        group = entry.get("group")
        if group is not None and group not in group_ids:
            raise bad(f"strip {address} refers to unknown group '{group}'")
        strips.append(
            StripConfig(
                address,
                group=group,
                night_light=flag(entry, "night_light", False),
                off_with_pc=flag(entry, "off_with_pc", True),
                connected=flag(entry, "connected", True),
            )
        )
    return strips, groups


class Strips:
    def __init__(
        self,
        store: StateStore,
        make_connection: Callable[[str, StripMemory], LedConnection],
        on_change: Callable[[], None] = lambda: None,
    ):
        self.store = store
        self._make = make_connection
        self.on_change = on_change
        self._configs: dict[str, StripConfig] = {}  # in the app's order
        self._groups: dict[str, GroupConfig] = {}
        self._leds: dict[str, LedConnection] = {}

    # -------------------------------------------------------- configuration

    async def configure(self, strips: list[StripConfig], groups: list[GroupConfig]) -> None:
        new = {s.address: s for s in strips}
        for address in [a for a in self._leds if a not in new]:
            log.info("Стрічку %s прибрано", address)
            led = self._leds.pop(address)
            await led.stop()
            self.store.forget(address)

        for config in strips:
            led = self._leds.get(config.address)
            if led is None:
                log.info("Додано стрічку %s", config.address)
                led = self._make(config.address, self.store.strip(config.address))
                led.on_change = self.on_change
                led.set_released(not config.connected)
                self._leds[config.address] = led
                led.start()
            else:
                led.set_released(not config.connected)

        self._configs = new
        self._groups = {g.id: g for g in groups}
        self.on_change()

    async def stop(self) -> None:
        for led in self._leds.values():
            await led.stop()

    # ------------------------------------------------------------- lookups

    def __iter__(self):
        return iter(self._leds.values())

    def __len__(self) -> int:
        return len(self._leds)

    def get(self, address: str) -> LedConnection | None:
        return self._leds.get(address.upper())

    def members(self, group_id: str) -> list[LedConnection]:
        return [self._leds[a] for a, c in self._configs.items() if c.group == group_id]

    def usable_after(self, target: dict, strips: list[StripConfig], groups: list[GroupConfig]) -> set[str]:
        """Addresses a stream target would cover under a new configuration:
        empty if it is gone, split, or has only released strips."""
        if "strip" in target:
            return {s.address for s in strips if s.address == target["strip"] and s.connected}
        if not any(g.id == target["group"] and g.joined for g in groups):
            return set()
        return {s.address for s in strips if s.group == target["group"] and s.connected}

    def effective(self, address: str) -> tuple[bool, bool]:
        """(night_light, off_with_pc) for a strip, taken from its group if it has one."""
        config = self._configs[address]
        group = self._groups.get(config.group) if config.group else None
        source = group or config
        return source.night_light, source.off_with_pc

    def with_flag(self, name: str) -> list[LedConnection]:
        """Strips with Night Light (name="night_light") or "turn off with the PC"
        checked, leaving out strips the user released."""
        index = 0 if name == "night_light" else 1
        return [
            led for address, led in self._leds.items()
            if self.effective(address)[index] and not led.released
        ]

    def resolve(self, target, *, allow_all: bool = False) -> list[LedConnection]:
        """Connections a command goes to. Released strips are left out of a group
        or "all"; a single released strip is returned so the command fails with
        a clear not_connected."""
        if not isinstance(target, dict) or len(target) != 1:
            raise ProtocolError(ErrorCode.INVALID_PARAMS, "'target' must be {\"strip\": ...}, {\"group\": ...} or {\"all\": true}")
        if "strip" in target:
            led = self.get(target["strip"]) if isinstance(target["strip"], str) else None
            if led is None:
                raise ProtocolError(ErrorCode.INVALID_PARAMS, f"unknown strip {target['strip']}")
            return [led]
        if "group" in target:
            group = self._groups.get(target["group"]) if isinstance(target["group"], str) else None
            if group is None:
                raise ProtocolError(ErrorCode.INVALID_PARAMS, f"unknown group {target['group']}")
            if not group.joined:
                raise ProtocolError(ErrorCode.INVALID_PARAMS, f"group {group.id} is split; control its strips one by one")
            leds = self.members(group.id)
        elif target.get("all") is True and allow_all:
            leds = list(self._leds.values())
        else:
            raise ProtocolError(ErrorCode.INVALID_PARAMS, "this target is not allowed here")
        leds = [led for led in leds if not led.released]
        if not leds:
            raise NotConnectedError("немає підключених стрічок")
        return leds

    # -------------------------------------------------------------- summary

    def summary(self) -> dict:
        strips = [{**self._leds[a].snapshot(), "group": c.group} for a, c in self._configs.items()]
        groups = []
        for group in self._groups.values():
            members = self.members(group.id)
            connected = [m for m in members if m.connection == "connected"]
            groups.append(
                {
                    "id": group.id,
                    "joined": group.joined,
                    "members": [m.address for m in members],
                    "connected": len(connected),
                    "power": _group_power(connected or members),
                    "color": _shared(list(m.color) if m.color else None for m in members),
                    "brightness": _shared(m.brightness for m in members),
                }
            )
        return {"strips": strips, "groups": groups}


def _group_power(leds: list[LedConnection]) -> str:
    on = [led.power is True for led in leds]
    if on and all(on):
        return "on"
    return "partial" if any(on) else "off"


def _shared(values: Iterable):
    values = list(values)
    if not values:
        return None
    first = values[0]
    return first if all(v == first for v in values) else "mixed"
