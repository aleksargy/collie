"""A thin client for the herdr CLI.

Every call is an argv list (never a shell string), and herdr answers in JSON:
`{"id": ..., "result": {...}}` on stdout, or `{"error": {"code", "message"}}`
on stderr with exit status 1. Usage errors exit with status 2. A few commands
that only send input to a pane print nothing at all on success.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any

BADGE_SOURCE = "collie.guardrails"


class HerdrError(RuntimeError):
    def __init__(self, code: str, message: str, argv: list[str] | None = None) -> None:
        super().__init__(f"{message} [{code}]")
        self.code = code
        self.message = message
        self.argv = argv or []


def find_binary() -> str | None:
    for candidate in (os.environ.get("COLLIE_HERDR"), os.environ.get("HERDR_BIN_PATH")):
        if candidate:
            return candidate
    return shutil.which("herdr")


@dataclass(frozen=True)
class Created:
    workspace_id: str
    tab_id: str
    pane_id: str


class Herdr:
    def __init__(self, binary: str | None = None, timeout: float = 15.0) -> None:
        self.binary = binary or find_binary()
        self.timeout = timeout

    @property
    def available(self) -> bool:
        return bool(self.binary)

    # --- plumbing -------------------------------------------------------------

    def _run(self, args: tuple[str, ...], timeout: float | None) -> subprocess.CompletedProcess[str]:
        if not self.binary:
            raise HerdrError("herdr_not_found", "herdr isn't installed or isn't on PATH")
        argv = [self.binary, *args]
        try:
            return subprocess.run(
                argv,
                capture_output=True,
                text=True,
                stdin=subprocess.DEVNULL,
                timeout=timeout or self.timeout,
            )
        except FileNotFoundError:
            raise HerdrError("herdr_not_found", f"can't run {self.binary}", argv) from None
        except subprocess.TimeoutExpired:
            raise HerdrError("timeout", f"`herdr {' '.join(args[:2])}` took too long", argv) from None

    def call(self, *args: str, timeout: float | None = None) -> dict[str, Any]:
        """Run a JSON command and return its `result` object."""
        proc = self._run(args, timeout)
        if proc.returncode != 0:
            raise _error(proc, list(args))
        if not proc.stdout.strip():
            # `pane run`, `pane send-text` and `pane report-metadata` succeed silently (herdr 0.9.5).
            return {}
        try:
            data = json.loads(proc.stdout)
        except json.JSONDecodeError:
            raise HerdrError("bad_output", f"herdr didn't answer in JSON: {proc.stdout[:200]!r}", list(args)) from None
        result = data.get("result", data) if isinstance(data, dict) else {}
        return result if isinstance(result, dict) else {}

    def text(self, *args: str, timeout: float | None = None) -> str:
        """Run a command that prints plain text, such as `agent read`."""
        proc = self._run(args, timeout)
        if proc.returncode != 0:
            raise _error(proc, list(args))
        return proc.stdout

    def spawn(self, *args: str) -> None:
        """Fire and forget, for hooks that must answer Claude fast. Never raises."""
        if not self.binary:
            return
        try:
            subprocess.Popen(
                [self.binary, *args],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
        except OSError:
            pass

    # --- typed helpers --------------------------------------------------------

    def version(self) -> str:
        proc = self._run(("--version",), 5)
        return (proc.stdout or proc.stderr).strip()

    def snapshot(self) -> dict[str, Any]:
        result = self.call("api", "snapshot")
        return result.get("snapshot", result)

    def workspace_create(self, cwd: Path, label: str) -> Created:
        r = self.call("workspace", "create", "--cwd", str(cwd), "--label", label, "--no-focus")
        return Created(r["workspace"]["workspace_id"], r["tab"]["tab_id"], r["root_pane"]["pane_id"])

    def tab_create(self, workspace_id: str, cwd: Path, label: str) -> Created:
        r = self.call(
            "tab", "create", "--workspace", workspace_id, "--cwd", str(cwd), "--label", label, "--no-focus"
        )
        return Created(workspace_id, r["tab"]["tab_id"], r["root_pane"]["pane_id"])

    def pane_split(self, pane_id: str, direction: str, cwd: Path, ratio: float | None = None) -> str:
        args = ["pane", "split", pane_id, "--direction", direction, "--cwd", str(cwd), "--no-focus"]
        if ratio is not None:
            args += ["--ratio", f"{ratio:.4f}"]
        return self.call(*args)["pane"]["pane_id"]

    def pane_run(self, pane_id: str, command: str) -> None:
        self.call("pane", "run", pane_id, command)

    def agent_start(
        self, name: str, kind: str, pane_id: str, args: list[str] | None = None, timeout_ms: int = 60_000
    ) -> dict[str, Any]:
        argv = ["agent", "start", name, "--kind", kind, "--pane", pane_id, "--timeout", str(timeout_ms)]
        if args:
            argv += ["--", *args]
        return self.call(*argv, timeout=timeout_ms / 1000 + 10)

    def agent_focus(self, target: str) -> None:
        self.call("agent", "focus", target)

    def agent_send_keys(self, target: str, *keys: str) -> None:
        self.call("agent", "send-keys", target, *keys)

    def agent_prompt(self, target: str, text: str) -> None:
        self.call("agent", "prompt", target, text)

    def agent_read(self, target: str, lines: int = 40) -> str:
        return self.text("agent", "read", target, "--source", "visible", "--lines", str(lines))


def badge_args(pane_id: str, blocked: int, ttl_minutes: int) -> list[str]:
    """Show the block count as the `$blocked` token in herdr's agent sidebar."""
    return [
        "pane", "report-metadata", pane_id,
        "--source", BADGE_SOURCE,
        "--token", f"blocked={blocked}",
        "--ttl-ms", str(ttl_minutes * 60_000),
    ]  # fmt: skip


def notify_args(title: str, body: str, sound: str = "none") -> list[str]:
    return ["notification", "show", title, "--body", body, "--sound", sound]


def _error(proc: subprocess.CompletedProcess[str], args: list[str]) -> HerdrError:
    err = (proc.stderr or "").strip()
    for line in reversed(err.splitlines()):
        try:
            body = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(body, dict) and isinstance(body.get("error"), dict):
            e = body["error"]
            return HerdrError(str(e.get("code", "error")), str(e.get("message", err)), args)
    code = "usage" if proc.returncode == 2 else "error"
    return HerdrError(code, err or f"herdr exited with status {proc.returncode}", args)
