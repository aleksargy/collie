"""The `collie` command. Imports stay lazy so `collie hook` starts fast."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

from collie import __version__, paths


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="collie",
        description="One config for all your projects and coding agents on herdr.",
    )
    parser.add_argument("--version", action="version", version=f"collie {__version__}")
    sub = parser.add_subparsers(metavar="command")

    p = sub.add_parser("init", help="write a starter config")
    p.add_argument("--scan", nargs="+", metavar="DIR", help="add every git repo found in these folders")
    p.add_argument("--force", action="store_true", help="replace an existing config")
    p.add_argument("--print", action="store_true", help="print the config instead of writing it")
    p.set_defaults(func=cmd_init)

    p = sub.add_parser("up", help="bring projects up as herdr workspaces with their agents")
    p.add_argument("projects", nargs="*", help="only these projects (default: every autostart project)")
    p.add_argument("-n", "--dry-run", action="store_true", help="show what would happen")
    p.set_defaults(func=cmd_up)

    p = sub.add_parser("dash", help="open the dashboard")
    p.add_argument("--popup", action="store_true", help="close after jumping to an agent (for herdr popups)")
    p.set_defaults(func=cmd_dash)

    p = sub.add_parser("check", help="test a tool call against your guardrails")
    p.add_argument("tool", help="tool name, like Bash, Read or WebFetch")
    p.add_argument("subject", help="the command, file path, URL, or JSON tool input")
    p.add_argument("--project", help="check as if inside this project")
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("log", help="show recent guardrail events")
    p.add_argument("-n", type=int, default=30, help="how many (default 30)")
    p.add_argument("-f", "--follow", action="store_true", help="keep printing new events")
    p.add_argument("--json", action="store_true", help="print raw JSON lines")
    p.set_defaults(func=cmd_log)

    p = sub.add_parser("doctor", help="check that everything is installed and wired up")
    p.set_defaults(func=cmd_doctor)

    p = sub.add_parser("hook", help="Claude Code hook entry point (reads JSON on stdin)")
    p.set_defaults(func=cmd_hook)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if not hasattr(args, "func"):
        parser.print_help()
        return 0
    try:
        return int(args.func(args) or 0)
    except KeyboardInterrupt:
        return 130


def _load(required: bool) -> Any:
    from collie import config

    try:
        return config.load(missing_ok=not required)
    except config.ConfigError as e:
        print(f"✗ {e}", file=sys.stderr)
        raise SystemExit(1) from None


def cmd_init(args: argparse.Namespace) -> int:
    from collie import init

    repos = init.find_repos([Path(d) for d in args.scan]) if args.scan else []
    text = init.render(repos)
    if args.print:
        sys.stdout.write(text)
        return 0
    path = paths.config_path()
    try:
        init.write_config(path, text, force=args.force)
    except FileExistsError as e:
        print(f"✗ {e}", file=sys.stderr)
        return 1
    found = f" with {len(repos)} projects" if repos else ""
    print(f"✓ Wrote {paths.tilde(path)}{found}")
    print("  Next: look it over, then run `collie doctor` and `collie up`.")
    return 0


def cmd_up(args: argparse.Namespace) -> int:
    from collie import up
    from collie.events import plural
    from collie.herdr import Herdr

    cfg = _load(required=True)
    try:
        report = up.bring_up(cfg, Herdr(), args.projects or None, dry_run=args.dry_run)
    except up.UpError as e:
        print(f"✗ {e}", file=sys.stderr)
        return 1
    projects, agents = plural(len(report.started), "project"), plural(report.agents_ready, "agent")
    if args.dry_run:
        print(f"\nDry run: would bring up {projects} with {agents}.")
    else:
        print(f"\n🐕 {projects} up, {agents} ready.", end="")
        print(f" {len(report.skipped)} already up." if report.skipped else "")
        if report.waiting:
            print(f"◐ Waiting for you in herdr: {', '.join(report.waiting)}")
    if report.failed:
        print(f"✗ {plural(len(report.failed), 'problem')}:", file=sys.stderr)
        for project, why in report.failed:
            print(f"  {project}: {why}", file=sys.stderr)
        return 1
    return 0


def cmd_dash(args: argparse.Namespace) -> int:
    cfg = _load(required=False)
    from collie import dash

    dash.run(cfg, popup=args.popup)
    return 0


def tool_input_for(tool: str, subject: str) -> dict[str, Any]:
    from collie.guardrails import SUBJECT_FIELDS

    if key := SUBJECT_FIELDS.get(tool):
        return {key: subject}
    try:
        data = json.loads(subject)
    except json.JSONDecodeError:
        return {"input": subject}
    return data if isinstance(data, dict) else {"input": subject}


def cmd_check(args: argparse.Namespace) -> int:
    """Exit status: 0 allowed or only logged, 1 would ask, 2 would deny."""
    from collie import events, guardrails

    cfg = _load(required=False)
    project = args.project
    if project is None and (found := cfg.project_for(Path.cwd())):
        project = found.name
    verdict = guardrails.evaluate(cfg.guardrails.rules, args.tool, tool_input_for(args.tool, args.subject), project)
    where = f" in {project}" if project else ""
    if verdict.action is None:
        print(f"✓ allowed{where}: no rule matches this {args.tool} call")
        return 0
    icon, _ = events.LABELS[verdict.action]
    label = {"deny": "would block this", "ask": "would ask you first", "log": "allowed, and logged"}[verdict.action]
    print(f"{icon} {label}{where} ({verdict.rule_names})")
    print(f"  {verdict.reason}")
    for rule in verdict.matched:
        if rule.action != verdict.action:
            print(f"  also matched {rule.name} ({rule.action})")
    return {"log": 0, "ask": 1, "deny": 2}[verdict.action]


def format_event(e: dict[str, Any]) -> str:
    from collie import events

    icon, label = events.LABELS.get(e.get("kind", ""), ("•", e.get("kind", "?")))
    rule = e.get("rule") or e.get("tool", "")
    return f"{events.local_time(e.get('ts', ''))}  {icon} {label:<11} {e.get('project', ''):<14} {rule:<18} {e.get('subject', '')}"


def cmd_log(args: argparse.Namespace) -> int:
    from collie import events

    def show(items: list[dict[str, Any]]) -> None:
        for e in items:
            print(json.dumps(e, ensure_ascii=False) if args.json else format_event(e), flush=True)

    recent = events.read_recent(limit=max(args.n, 0))
    if not recent and not args.follow:
        print(f"No guardrail events yet. They'll show up in {paths.tilde(paths.events_path())}.")
    show(recent)
    if args.follow:
        tail = events.Tail()
        tail.seek_end()
        while True:
            show(tail.read_new())
            time.sleep(1)
    return 0


def cmd_doctor(args: argparse.Namespace) -> int:
    from collie import doctor

    text, ok = doctor.report(doctor.run_checks())
    print(text)
    return 0 if ok else 1


def cmd_hook(args: argparse.Namespace) -> int:
    from collie import hook

    return hook.main()
