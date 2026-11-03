"""`collie hook`: the Claude Code hook behind the collie-guardrails plugin.

Claude Code pipes one JSON object to stdin for each event:

- PreToolUse: check the guardrail rules, then answer deny or ask, or just log.
- PermissionDenied: log what auto mode refused, so you can see it later.
- PermissionRequest: optionally log that Claude stopped to ask you.

Blocks also update a `$blocked` badge on the agent's herdr pane and can pop a
herdr notification. The hook must never break Claude, so errors fail open
unless you set `fail_closed = true` (or COLLIE_FAIL_CLOSED=1).
"""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from collie import config as config_mod
from collie import events, guardrails
from collie.config import Config, Guardrails
from collie.herdr import Herdr, badge_args, notify_args


@dataclass(frozen=True)
class Outcome:
    stdout: str = ""
    stderr: str = ""
    exit_code: int = 0


def decision(action: str, reason: str) -> str:
    return json.dumps(
        {
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": action,
                "permissionDecisionReason": reason,
            }
        }
    )


def run(
    stdin_text: str,
    *,
    env: Mapping[str, str] | None = None,
    herdr: Herdr | None = None,
    config_path: Path | None = None,
    events_path: Path | None = None,
) -> Outcome:
    env = os.environ if env is None else env
    try:
        payload = json.loads(stdin_text)
        if not isinstance(payload, dict):
            raise ValueError("expected a JSON object")
    except ValueError as e:
        return Outcome(stderr=f"collie hook: can't read the hook input ({e})", exit_code=1)

    event = str(payload.get("hook_event_name") or "")
    env_fail_closed = env.get("COLLIE_FAIL_CLOSED") == "1"
    warning = ""
    try:
        cfg = config_mod.load(config_path)
    except config_mod.ConfigError as e:
        if event == "PreToolUse" and env_fail_closed:
            return Outcome(stdout=decision("deny", f"collie guardrails can't load their config, so they block everything: {e}"))
        cfg = Config()
        warning = f"collie hook: guardrails are OFF because the config is broken: {e}"

    problems = [warning] if warning else []
    try:
        out = handle(payload, cfg, env=env, herdr=herdr or Herdr(), events_path=events_path, problems=problems)
    except Exception as e:  # noqa: BLE001 - a hook must not crash the agent
        if event == "PreToolUse" and (cfg.guardrails.fail_closed or env_fail_closed):
            return Outcome(stdout=decision("deny", f"collie guardrails hit an error and fail_closed is on: {e}"))
        return Outcome(stderr=f"collie hook: {type(e).__name__}: {e}", exit_code=1)
    # Claude Code only reads a decision from stdout when the exit status is 0, so a
    # decision always exits 0. Without one, problems exit 1 so they show up in Claude.
    return Outcome(stdout=out, stderr="\n".join(problems), exit_code=1 if problems and not out else 0)


def handle(
    payload: dict[str, Any],
    cfg: Config,
    *,
    env: Mapping[str, str],
    herdr: Herdr,
    events_path: Path | None = None,
    problems: list[str] | None = None,
) -> str:
    """Process one hook event. Returns what to print on stdout (empty for no decision).

    Logging and herdr updates are best effort: if they fail, the problem is added to
    `problems` and the verdict still stands. A full disk must never turn a deny into an allow.
    """
    problems = [] if problems is None else problems
    event = str(payload.get("hook_event_name") or "")
    tool = str(payload.get("tool_name") or "")
    tool_input = payload.get("tool_input") or {}
    cwd = str(payload.get("cwd") or os.getcwd())
    project = cfg.project_for(cwd)
    project_name = project.name if project else None
    rails = cfg.guardrails

    def record(kind: str, *, rule: str, subject: str, reason: str) -> None:
        item = {
            "ts": events.now_iso(),
            "kind": kind,
            "rule": rule,
            "tool": tool,
            "subject": events.clip(subject),
            "reason": events.clip(reason, 300),
            "project": project_name or Path(cwd).name,
            "cwd": cwd,
            "session_id": str(payload.get("session_id") or ""),
            "pane_id": env.get("HERDR_PANE_ID", ""),
            "workspace_id": env.get("HERDR_WORKSPACE_ID", ""),
        }
        if payload.get("agent_type"):
            item["subagent"] = str(payload["agent_type"])
        try:
            events.append(item, events_path)
            _tell_herdr(item, rails, herdr, events_path)
        except Exception as e:  # noqa: BLE001
            problems.append(f"collie hook: couldn't log this {kind} ({type(e).__name__}: {e})")

    if event == "PreToolUse":
        verdict = guardrails.evaluate(rails.rules, tool, tool_input, project_name)
        if verdict.action is None:
            return ""
        record(verdict.action, rule=verdict.rule_names, subject=verdict.subject, reason=verdict.reason)
        if verdict.action in ("deny", "ask"):
            return decision(verdict.action, verdict.reason)
        return ""

    if event == "PermissionDenied":
        record(
            "auto_denied",
            rule="auto mode",
            subject=guardrails.subject_for(tool, tool_input),
            reason=str(payload.get("reason") or ""),
        )
        return ""

    if event == "PermissionRequest" and rails.log_permission_requests:
        verdict = guardrails.evaluate(rails.rules, tool, tool_input, project_name)
        if verdict.action != "ask":  # an "ask" rule already logged this call
            record("asked", rule="", subject=verdict.subject, reason="")
    return ""


def _tell_herdr(item: dict[str, Any], rails: Guardrails, herdr: Herdr, events_path: Path | None) -> None:
    kind = item["kind"]
    pane = item["pane_id"]
    if rails.badge and pane and item["session_id"] and kind in events.BLOCK_KINDS:
        count = events.count_blocks(pane, item["session_id"], events_path)
        herdr.spawn(*badge_args(pane, count, rails.badge_ttl_minutes))
    if kind in rails.notify:
        icon, label = events.LABELS[kind]
        title = f"{icon} {item['project']}: {label}"
        body = events.clip(f"{item['rule']}: {item['subject']}" if item["rule"] else item["subject"], 160)
        herdr.spawn(*notify_args(title, body, rails.sound))


def main() -> int:
    out = run(sys.stdin.read())
    if out.stdout:
        sys.stdout.write(out.stdout + "\n")
    if out.stderr:
        print(out.stderr, file=sys.stderr)
    return out.exit_code
