from __future__ import annotations

import os
import stat
from pathlib import Path

from collie import events


def test_append_and_read_back(tmp_path: Path):
    path = tmp_path / "state" / "events.jsonl"
    events.append({"kind": "deny", "n": 1}, path)
    events.append({"kind": "log", "n": 2}, path)
    assert [e["n"] for e in events.read_recent(path)] == [1, 2]
    assert [e["n"] for e in events.read_recent(path, limit=1)] == [2]
    assert stat.S_IMODE(path.stat().st_mode) == 0o600


def test_bad_lines_are_skipped(tmp_path: Path):
    path = tmp_path / "events.jsonl"
    path.write_text('{"n": 1}\nnot json\n[1, 2]\n{"n": 2}\n')
    assert [e["n"] for e in events.read_recent(path)] == [1, 2]


def test_rotation(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(events, "MAX_BYTES", 100)
    path = tmp_path / "events.jsonl"
    for n in range(10):
        events.append({"kind": "log", "n": n, "pad": "x" * 20}, path)
    assert (tmp_path / "events.jsonl.1").exists()
    assert path.stat().st_size <= 200


def test_tail_reads_only_new_complete_lines(tmp_path: Path):
    path = tmp_path / "events.jsonl"
    events.append({"n": 1}, path)
    tail = events.Tail(path)
    tail.seek_end()
    assert tail.read_new() == []
    events.append({"n": 2}, path)
    with open(path, "a") as f:
        f.write('{"n": 3')  # a writer is halfway through this line
    assert [e["n"] for e in tail.read_new()] == [2]
    with open(path, "a") as f:
        f.write("}\n")
    assert [e["n"] for e in tail.read_new()] == [3]


def test_tail_follows_rotation(tmp_path: Path):
    path = tmp_path / "events.jsonl"
    events.append({"n": 1}, path)
    tail = events.Tail(path)
    assert [e["n"] for e in tail.read_new()] == [1]
    os.replace(path, tmp_path / "events.jsonl.1")
    events.append({"n": 2}, path)
    assert [e["n"] for e in tail.read_new()] == [2]


def test_tail_of_missing_file(tmp_path: Path):
    assert events.Tail(tmp_path / "nope.jsonl").read_new() == []


def test_count_blocks(tmp_path: Path):
    path = tmp_path / "events.jsonl"
    for kind, pane, session in [
        ("deny", "w1:p1", "s1"),
        ("auto_denied", "w1:p1", "s1"),
        ("ask", "w1:p1", "s1"),
        ("deny", "w1:p2", "s1"),
        ("deny", "w1:p1", "s0"),
    ]:
        events.append({"kind": kind, "pane_id": pane, "session_id": session}, path)
    assert events.count_blocks("w1:p1", "s1", path) == 2


def test_clip():
    assert events.clip("a\n  b\tc") == "a b c"
    assert events.clip("x" * 10, 5) == "xxxx…"


def test_times():
    assert events.local_time("nonsense") == "--:--"
    assert events.is_today(events.now_iso())
    assert not events.is_today("2001-01-01T00:00:00Z")
