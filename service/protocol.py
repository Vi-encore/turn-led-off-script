"""JSON-lines protocol between the service and its client.

One JSON object per line, UTF-8, in both directions:

    request   {"id": 1, "cmd": "set_color", "params": {"r": 255, "g": 0, "b": 0}}
    response  {"id": 1, "ok": true, "result": {...}}
              {"id": 1, "ok": false, "error": {"code": "...", "message": "..."}}
    event     {"event": "state", "data": {...}}

Why lines of JSON: Node splits a stream into lines with one `readline` call,
JSON is native to JavaScript, and a human can type the same messages into a
terminal to test the service without Electron.
"""

import json
import logging
import sys
import threading
from dataclasses import dataclass, field
from typing import Any, BinaryIO, Callable

PROTOCOL_VERSION = 2

log = logging.getLogger(__name__)


class ErrorCode:
    BAD_REQUEST = "bad_request"
    UNKNOWN_COMMAND = "unknown_command"
    INVALID_PARAMS = "invalid_params"
    NOT_CONNECTED = "not_connected"
    NO_DEVICE = "no_device"
    NO_STREAM = "no_stream"
    BLUETOOTH_UNAVAILABLE = "bluetooth_unavailable"
    INTERNAL = "internal_error"


class ProtocolError(Exception):
    """An error that is reported to the client as {"ok": false, ...}."""

    def __init__(self, code: str, message: str, request_id: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.request_id = request_id


@dataclass
class Request:
    id: Any
    cmd: str
    params: dict = field(default_factory=dict)


def parse_request(line: str) -> Request:
    try:
        data = json.loads(line)
    except json.JSONDecodeError as e:
        # The id is unrecoverable, so the error goes out with "id": null.
        raise ProtocolError(ErrorCode.BAD_REQUEST, f"invalid JSON: {e.msg}") from None

    if not isinstance(data, dict):
        raise ProtocolError(ErrorCode.BAD_REQUEST, "request must be a JSON object")

    request_id = data.get("id")
    # Without an id the client could never match the response to its request.
    if isinstance(request_id, bool) or not isinstance(request_id, (int, str)):
        raise ProtocolError(ErrorCode.BAD_REQUEST, "request needs an integer or string 'id'")

    cmd = data.get("cmd")
    if not isinstance(cmd, str) or not cmd:
        raise ProtocolError(ErrorCode.BAD_REQUEST, "request needs a 'cmd' string", request_id)

    params = data.get("params", {})
    if not isinstance(params, dict):
        raise ProtocolError(ErrorCode.BAD_REQUEST, "'params' must be an object", request_id)

    return Request(request_id, cmd, params)


def ok(request_id: Any, result: Any = None) -> dict:
    return {"id": request_id, "ok": True, "result": result}


def error(request_id: Any, code: str, message: str) -> dict:
    return {"id": request_id, "ok": False, "error": {"code": code, "message": message}}


def event(name: str, data: Any = None) -> dict:
    return {"event": name, "data": data}


class LineWriter:
    """Writes protocol messages to stdout, one per line.

    Several threads write here (the asyncio loop, the power-events window
    thread via the loop, ...). The lock guarantees two messages never get
    interleaved into one broken line. flush() after every line matters: a
    pipe is block-buffered, and without it Electron would receive messages
    in delayed bursts.
    """

    def __init__(self, stream: BinaryIO | None):
        self._stream = stream
        self._lock = threading.Lock()

    def write(self, message: dict) -> None:
        if self._stream is None:  # pythonw has no stdout; nothing to talk to
            return
        line = json.dumps(message, ensure_ascii=False) + "\n"
        with self._lock:
            try:
                self._stream.write(line.encode("utf-8"))
                self._stream.flush()
            except (BrokenPipeError, OSError, ValueError):
                # The client is gone; stdin EOF will shut the service down.
                pass


def start_stdin_reader(
    on_line: Callable[[str], None],
    on_eof: Callable[[], None],
    stream: BinaryIO | None = None,
) -> threading.Thread:
    """Read lines from stdin on a background thread.

    Why a thread and not asyncio: on Windows, asyncio cannot reliably read a
    console or a redirected pipe without blocking. A plain blocking readline()
    on a daemon thread works the same in both cases. The callbacks are
    responsible for handing the line over to the event loop
    (loop.call_soon_threadsafe).
    """
    if stream is None:
        stream = sys.stdin.buffer

    def run() -> None:
        try:
            for raw in stream:
                line = raw.decode("utf-8", errors="replace").strip()
                if line:
                    on_line(line)
        except (OSError, ValueError) as e:
            log.warning("Помилка читання stdin: %s", e)
        on_eof()

    thread = threading.Thread(target=run, name="stdin-reader", daemon=True)
    thread.start()
    return thread
