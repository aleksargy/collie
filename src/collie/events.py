"""The guardrail event log: one JSON object per line, shared by every agent.

Writes use O_APPEND with a single write() per line, so parallel agents can log
at the same time without interleaving. The file is private to you (0600).
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from collie import paths

MAX_BYTES = 5 * 1024 * 1024
MAX_SUBJECT = 500
TAIL_BYTES = 512 * 1024

# How each event kind reads in the CLI and dashboard.
LABELS = {
    "deny": ("🛡", "blocked"),
    "ask": ("✋", "asked you"),
    "log": ("📝", "logged"),
    "auto_denied": ("⛔", "auto-denied"),
    "asked": ("❔", "prompted"),
}
BLOCK_KINDS = ("deny", "auto_denied")


def local_time(ts: str) -> str:
    try:
        when = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return "--:--"
    return when.astimezone().strftime("%H:%M")


def is_today(ts: str) -> bool:
    try:
        when = datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone()
    except (ValueError, AttributeError):
        return False
    return when.date() == datetime.now(timezone.utc).astimezone().date()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def plural(n: int, noun: str) -> str:
    return f"{n} {noun}" if n == 1 else f"{n} {noun}s"


def clip(text: str, limit: int = MAX_SUBJECT) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def append(event: dict[str, Any], path: Path | None = None) -> None:
    path = path or paths.events_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    _rotate_if_needed(path)
    line = (json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
    fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
    try:
        os.write(fd, line)
    finally:
        os.close(fd)


def _rotate_if_needed(path: Path) -> None:
    try:
        if path.stat().st_size > MAX_BYTES:
            os.replace(path, path.with_name(path.name + ".1"))
    except FileNotFoundError:
        pass


def _parse_lines(data: bytes) -> list[dict[str, Any]]:
    out = []
    for raw in data.splitlines():
        try:
            item = json.loads(raw)
        except (json.JSONDecodeError, UnicodeDecodeError):
            continue
        if isinstance(item, dict):
            out.append(item)
    return out


def read_recent(path: Path | None = None, limit: int = 200) -> list[dict[str, Any]]:
    """The last `limit` events, oldest first."""
    path = path or paths.events_path()
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            f.seek(max(0, size - TAIL_BYTES))
            data = f.read()
    except FileNotFoundError:
        return []
    if size > TAIL_BYTES:
        data = data.split(b"\n", 1)[-1]  # drop the partial first line
    return _parse_lines(data)[-limit:]


def count_blocks(pane_id: str, session_id: str, path: Path | None = None) -> int:
    """How many calls were blocked in this pane during this Claude session."""
    return sum(
        1
        for e in read_recent(path, limit=10_000)
        if e.get("pane_id") == pane_id and e.get("session_id") == session_id and e.get("kind") in BLOCK_KINDS
    )


class Tail:
    """Reads only the events written since the last call. Survives log rotation."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or paths.events_path()
        self.offset = 0
        self.inode: int | None = None

    def seek_end(self) -> None:
        """Skip what's already in the file. Pair with read_recent() for history."""
        try:
            st = self.path.stat()
        except FileNotFoundError:
            return
        self.offset, self.inode = st.st_size, st.st_ino

    def read_new(self) -> list[dict[str, Any]]:
        try:
            st = self.path.stat()
        except FileNotFoundError:
            self.offset, self.inode = 0, None
            return []
        if st.st_ino != self.inode or st.st_size < self.offset:
            self.offset, self.inode = 0, st.st_ino
        if st.st_size == self.offset:
            return []
        with open(self.path, "rb") as f:
            f.seek(self.offset)
            data = f.read()
        end = data.rfind(b"\n") + 1  # leave a half-written last line for next time
        self.offset += end
        return _parse_lines(data[:end])
