import io
import json
import threading

import pytest

from service import protocol
from service.protocol import ErrorCode, ProtocolError


def test_parse_valid_request():
    req = protocol.parse_request('{"id": 1, "cmd": "set_color", "params": {"r": 1}}')
    assert (req.id, req.cmd, req.params) == (1, "set_color", {"r": 1})


def test_params_default_to_empty_dict():
    assert protocol.parse_request('{"id": "a", "cmd": "get_state"}').params == {}


def test_malformed_json_has_no_id():
    with pytest.raises(ProtocolError) as e:
        protocol.parse_request("{not json")
    assert e.value.code == ErrorCode.BAD_REQUEST
    assert e.value.request_id is None


@pytest.mark.parametrize("line", ['{"cmd": "get_state"}', '{"id": true, "cmd": "x"}', "[1, 2]"])
def test_request_without_valid_id_is_bad_request(line):
    with pytest.raises(ProtocolError) as e:
        protocol.parse_request(line)
    assert e.value.code == ErrorCode.BAD_REQUEST


def test_missing_cmd_keeps_id():
    with pytest.raises(ProtocolError) as e:
        protocol.parse_request('{"id": 5}')
    assert e.value.request_id == 5


def test_message_builders():
    assert protocol.ok(1, {"a": 1}) == {"id": 1, "ok": True, "result": {"a": 1}}
    assert protocol.error(7, "unknown_command", "nope") == {
        "id": 7,
        "ok": False,
        "error": {"code": "unknown_command", "message": "nope"},
    }
    assert protocol.event("ready", {"protocol": 1}) == {"event": "ready", "data": {"protocol": 1}}


def test_writer_outputs_utf8_json_lines():
    buf = io.BytesIO()
    protocol.LineWriter(buf).write({"msg": "стрічка"})
    assert buf.getvalue().decode("utf-8") == '{"msg": "стрічка"}\n'


def test_concurrent_writes_do_not_interleave():
    buf = io.BytesIO()
    writer = protocol.LineWriter(buf)

    def spam(n):
        for i in range(200):
            writer.write({"thread": n, "i": i, "pad": "x" * 200})

    threads = [threading.Thread(target=spam, args=(n,)) for n in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    lines = buf.getvalue().decode("utf-8").splitlines()
    assert len(lines) == 8 * 200
    for line in lines:
        json.loads(line)  # every line is a complete JSON object


def test_writer_without_stream_is_silent():
    protocol.LineWriter(None).write({"a": 1})


def test_stdin_reader_delivers_lines_then_eof():
    stream = io.BytesIO('{"id": 1}\n\n  \n{"id": 2}\n'.encode("utf-8"))
    lines, done = [], threading.Event()
    protocol.start_stdin_reader(lines.append, done.set, stream).join(timeout=2)
    assert done.is_set()
    assert lines == ['{"id": 1}', '{"id": 2}']
