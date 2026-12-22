"""A stand-in for the herdr CLI, so tests run without a herdr server.

It answers in herdr's JSON shapes, keeps workspaces, panes and agents in a state
file, and records every call. Environment:

  FAKE_HERDR_DIR   folder for state.json and calls.jsonl (required)
  FAKE_HERDR_DOWN  "1" makes every command fail as if the server is down
  FAKE_HERDR_FAIL  JSON like {"agent start": {"code": "agent_pane_busy", "times": 2}}
"""

from __future__ import annotations

import fcntl
import json
import os
import sys
from pathlib import Path

DIR = Path(os.environ["FAKE_HERDR_DIR"])
STATE = DIR / "state.json"
CALLS = DIR / "calls.jsonl"


def load() -> dict:
    if STATE.exists():
        return json.loads(STATE.read_text())
    return {"workspaces": [], "tabs": [], "panes": [], "agents": [], "failed": {}}


def save(state: dict) -> None:
    STATE.write_text(json.dumps(state))


REQUEST_ID = "cli"  # herdr 0.9.5 answers with "cli:<noun>:<verb>"; set by main()


def ok(result: dict) -> int:
    print(json.dumps({"id": REQUEST_ID, "result": result}))
    return 0


def fail(code: str, message: str) -> int:
    print(json.dumps({"id": REQUEST_ID, "error": {"code": code, "message": message}}), file=sys.stderr)
    return 1


def silent() -> int:
    """herdr 0.9.5 prints nothing for `pane run`, `pane send-text` and `pane report-metadata`."""
    return 0


def opt(args: list[str], name: str, default: str | None = None) -> str | None:
    return args[args.index(name) + 1] if name in args else default


def pane_info(pane: dict) -> dict:
    return {
        "pane_id": pane["pane_id"],
        "terminal_id": pane["pane_id"].replace(":", "-t"),
        "workspace_id": pane["workspace_id"],
        "tab_id": pane["tab_id"],
        "focused": False,
        "agent_status": "unknown",
        "revision": 1,
        "cwd": pane.get("cwd"),
    }


def new_pane(state: dict, ws_id: str, tab_id: str, cwd: str | None) -> dict:
    n = sum(1 for p in state["panes"] if p["workspace_id"] == ws_id) + 1
    pane = {"pane_id": f"{ws_id}:p{n}", "workspace_id": ws_id, "tab_id": tab_id, "cwd": cwd}
    state["panes"].append(pane)
    return pane


def new_tab(state: dict, ws_id: str, label: str) -> dict:
    n = sum(1 for t in state["tabs"] if t["workspace_id"] == ws_id) + 1
    tab = {"tab_id": f"{ws_id}:t{n}", "workspace_id": ws_id, "number": n, "label": label,
           "focused": False, "pane_count": 1, "agent_status": "unknown"}  # fmt: skip
    state["tabs"].append(tab)
    return tab


def main(argv: list[str]) -> int:
    DIR.mkdir(parents=True, exist_ok=True)
    with open(CALLS, "a") as f:
        f.write(json.dumps(argv) + "\n")
    if argv == ["--version"]:
        print("herdr 0.9.5 (fake)")
        return 0
    global REQUEST_ID
    REQUEST_ID = "cli:" + ":".join(argv[:2])
    if os.environ.get("FAKE_HERDR_DOWN") == "1":
        return fail("server_not_running", "no herdr server is running at /fake/herdr.sock; run `herdr` to start it")

    state = load()
    command = " ".join(argv[:2])
    rules = json.loads(os.environ.get("FAKE_HERDR_FAIL") or "{}")
    if command in rules:
        rule = rules[command]
        done = state["failed"].get(command, 0)
        if done < rule.get("times", 1_000_000):
            state["failed"][command] = done + 1
            save(state)
            return fail(rule["code"], rule.get("message", f"injected {rule['code']}"))

    args = argv[2:]
    if command == "api snapshot":
        snap = {
            "version": "0.9.5",
            "protocol": 22,
            "workspaces": state["workspaces"],
            "tabs": state["tabs"],
            "panes": [pane_info(p) for p in state["panes"]],
            "layouts": [],
            "agents": state["agents"],
        }
        return ok({"type": "session_snapshot", "snapshot": snap})

    if command == "workspace create":
        n = len(state["workspaces"]) + 1
        ws_id = f"w{n}"
        ws = {"workspace_id": ws_id, "number": n, "label": opt(args, "--label", f"ws{n}"), "focused": False,
              "pane_count": 1, "tab_count": 1, "active_tab_id": f"{ws_id}:t1", "agent_status": "unknown"}  # fmt: skip
        state["workspaces"].append(ws)
        tab = new_tab(state, ws_id, "1")
        pane = new_pane(state, ws_id, tab["tab_id"], opt(args, "--cwd"))
        save(state)
        return ok({"type": "workspace_created", "workspace": ws, "tab": tab, "root_pane": pane_info(pane)})

    if command == "tab create":
        ws_id = opt(args, "--workspace")
        tab = new_tab(state, ws_id, opt(args, "--label", "tab"))
        pane = new_pane(state, ws_id, tab["tab_id"], opt(args, "--cwd"))
        save(state)
        return ok({"type": "tab_created", "tab": tab, "root_pane": pane_info(pane)})

    if command == "pane split":
        target = next((p for p in state["panes"] if p["pane_id"] == args[0]), None)
        if target is None:
            return fail("pane_not_found", f"pane {args[0]} not found")
        pane = new_pane(state, target["workspace_id"], target["tab_id"], opt(args, "--cwd"))
        save(state)
        return ok({"type": "pane_info", "pane": pane_info(pane)})

    if command == "agent start":
        name, pane_id = args[0], opt(args, "--pane")
        if any(a.get("name") == name for a in state["agents"]):
            return fail("agent_name_taken", f"agent name {name} is already used")
        pane = next((p for p in state["panes"] if p["pane_id"] == pane_id), None)
        if pane is None:
            return fail("agent_pane_not_found", f"agent target pane {pane_id} not found")
        extra = args[args.index("--") + 1 :] if "--" in args else []
        agent = {"name": name, "agent": opt(args, "--kind"), "agent_status": "idle", "pane_id": pane_id,
                 "workspace_id": pane["workspace_id"], "tab_id": pane["tab_id"], "terminal_id": pane_id,
                 "focused": False, "revision": 1, "cwd": pane.get("cwd")}  # fmt: skip
        state["agents"].append(agent)
        save(state)
        return ok({"type": "agent_started", "agent": agent, "argv": [opt(args, "--kind"), *extra]})

    if command in ("agent focus", "agent send-keys", "agent prompt"):
        target = args[0]
        agent = next((a for a in state["agents"] if target in (a.get("name"), a["pane_id"])), None)
        if agent is None:
            return fail("agent_not_found", f"no agent {target}")
        if command == "agent prompt" and agent["agent_status"] == "blocked":
            return fail("agent_blocked", f"agent {target} is blocked")
        return ok({"type": "ok"})

    if command == "agent read":
        return print(f"screen of {args[0]}\n> waiting for input") or 0

    if command in ("pane run", "pane send-text", "pane report-metadata"):
        return silent()

    if command == "notification show":
        return ok({"type": "notification_show", "shown": True, "reason": "shown"})

    print(f"fake herdr: unknown command {argv}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    DIR.mkdir(parents=True, exist_ok=True)
    with open(DIR / "lock", "w") as lock:  # collie starts agents in parallel; herdr's server serializes them
        fcntl.flock(lock, fcntl.LOCK_EX)
        raise SystemExit(main(sys.argv[1:]))
