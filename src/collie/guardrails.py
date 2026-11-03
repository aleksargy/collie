"""Evaluate guardrail rules against a tool call.

Rules can only make an agent stricter. There is deliberately no "allow" action:
collie never approves anything on your behalf.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from collie.config import Rule

SEVERITY = {"log": 0, "ask": 1, "deny": 2}

# Which tool_input field a rule's `match` regex is tested against, per tool.
SUBJECT_FIELDS = {
    "Bash": "command",
    "Read": "file_path",
    "Edit": "file_path",
    "Write": "file_path",
    "MultiEdit": "file_path",
    "NotebookEdit": "notebook_path",
    "WebFetch": "url",
    "WebSearch": "query",
}


def subject_for(tool_name: str, tool_input: Any) -> str:
    """The text a rule's `match` regex sees: the command, path or URL, else the input as JSON."""
    if not isinstance(tool_input, dict):
        return "" if tool_input is None else str(tool_input)
    key = SUBJECT_FIELDS.get(tool_name)
    if key is not None and isinstance(tool_input.get(key), str):
        return tool_input[key]
    return json.dumps(tool_input, sort_keys=True, ensure_ascii=False)


@dataclass(frozen=True)
class Verdict:
    """What the rules say about one tool call. action is None when no rule matched."""

    action: str | None
    subject: str
    matched: tuple[Rule, ...] = field(default=())

    @property
    def deciding(self) -> tuple[Rule, ...]:
        """The matched rules with the winning action, in config order."""
        return tuple(r for r in self.matched if r.action == self.action)

    @property
    def rule_names(self) -> str:
        return ", ".join(r.name for r in self.deciding)

    @property
    def reason(self) -> str:
        parts = []
        for rule in self.deciding:
            text = rule.reason or "matched a collie guardrail"
            parts.append(f"{text} (collie guardrail: {rule.name})")
        return " ".join(parts)


def evaluate(rules: tuple[Rule, ...], tool_name: str, tool_input: Any, project: str | None = None) -> Verdict:
    """Check every rule. The strictest match wins: deny beats ask beats log."""
    subject = subject_for(tool_name, tool_input)
    matched = tuple(r for r in rules if r.applies(tool_name, subject, project))
    if not matched:
        return Verdict(action=None, subject=subject)
    action = max(matched, key=lambda r: SEVERITY[r.action]).action
    return Verdict(action=action, subject=subject, matched=matched)
