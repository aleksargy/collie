"""Load and validate collie.toml.

The config is strict on purpose: a typo in a guardrail rule should fail loudly
instead of silently matching everything or nothing.
"""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from collie import paths

ACTIONS = ("deny", "ask", "log")
EVENT_KINDS = ("deny", "ask", "log", "auto_denied", "asked")
LAYOUTS = ("columns", "rows")
SOUNDS = ("none", "done", "request")
NAME_RE = re.compile(r"[a-z][a-z0-9_-]*")
AGENT_NAME_MAX = 32  # herdr agent names must match [a-z][a-z0-9_-]{0,31}

_MISSING: Any = object()


class ConfigError(ValueError):
    """The config file exists but can't be used. The message says where and why."""


def slug(text: str, max_len: int = AGENT_NAME_MAX) -> str:
    """Turn text into a herdr-safe agent name."""
    s = re.sub(r"[^a-z0-9_-]+", "-", text.lower())
    s = re.sub(r"-{2,}", "-", s).strip("-_")
    if not s:
        return "agent"
    if not s[0].isalpha():
        s = "a-" + s
    return s[:max_len].rstrip("-_")


@dataclass(frozen=True)
class AgentPreset:
    name: str
    kind: str = "claude"
    args: tuple[str, ...] = ()

    def argv(self, *, agent: str, project: Project) -> list[str]:
        """Arguments for herdr agent start, with {name}, {project} and {path} filled in."""
        subs = {"{name}": agent, "{project}": project.name, "{path}": str(project.path)}
        out = []
        for arg in self.args:
            for key, value in subs.items():
                arg = arg.replace(key, value)
            out.append(arg)
        return out


@dataclass(frozen=True)
class Project:
    name: str
    path: Path
    label: str
    repo: str | None = None
    agents: tuple[str, ...] = ()
    tabs: tuple[tuple[str, str], ...] = ()
    layout: str = "columns"
    autostart: bool = True

    def agent_names(self) -> list[str]:
        """herdr agent names, one per entry in `agents`: <project>-<preset>, deduplicated."""
        names: list[str] = []
        for preset in self.agents:
            base = slug(f"{self.name}-{preset}")
            name, n = base, 1
            while name in names:
                n += 1
                suffix = f"-{n}"
                name = base[: AGENT_NAME_MAX - len(suffix)] + suffix
            names.append(name)
        return names


@dataclass(frozen=True)
class Rule:
    name: str
    action: str
    tool: re.Pattern[str]
    match: re.Pattern[str] | None = None
    reason: str = ""
    projects: tuple[str, ...] = ()

    def applies(self, tool_name: str, subject: str, project: str | None) -> bool:
        if self.projects and project not in self.projects:
            return False
        if not self.tool.fullmatch(tool_name):
            return False
        return self.match is None or self.match.search(subject) is not None


@dataclass(frozen=True)
class Guardrails:
    rules: tuple[Rule, ...] = ()
    notify: tuple[str, ...] = ("deny", "auto_denied")
    sound: str = "none"
    badge: bool = True
    badge_ttl_minutes: int = 60
    log_permission_requests: bool = False
    fail_closed: bool = False


@dataclass(frozen=True)
class Dash:
    theme: str = "textual-dark"
    refresh_seconds: float = 2.0
    preview_lines: int = 40


@dataclass(frozen=True)
class Config:
    presets: dict[str, AgentPreset] = field(default_factory=lambda: {"claude": AgentPreset("claude")})
    projects: tuple[Project, ...] = ()
    guardrails: Guardrails = Guardrails()
    dash: Dash = Dash()
    source: Path | None = None

    def project(self, name: str) -> Project | None:
        return next((p for p in self.projects if p.name == name), None)

    def project_for(self, cwd: str | Path) -> Project | None:
        """The project whose folder holds cwd. The deepest folder wins, so nested repos work."""
        try:
            where = Path(cwd).expanduser().resolve()
        except (OSError, RuntimeError):
            return None
        best: Project | None = None
        best_depth = -1
        for project in self.projects:
            root = _resolve(project.path)
            if where == root or where.is_relative_to(root):
                depth = len(root.parts)
                if depth > best_depth:
                    best, best_depth = project, depth
        return best


def _resolve(path: Path) -> Path:
    try:
        return path.resolve()
    except (OSError, RuntimeError):
        return path


def load(path: Path | None = None, *, missing_ok: bool = True) -> Config:
    """Read the config. A missing file gives an empty config unless missing_ok is False."""
    path = path or paths.config_path()
    if not path.exists():
        if missing_ok:
            return Config()
        raise ConfigError(f"no config at {paths.tilde(path)}. Run `collie init` to create one.")
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"{paths.tilde(path)} isn't valid TOML: {e}") from None
    except OSError as e:
        raise ConfigError(f"can't read {paths.tilde(path)}: {e}") from None
    return parse(data, source=path)


def parse(data: dict[str, Any], source: Path | None = None) -> Config:
    _no_unknown(data, {"defaults", "agents", "projects", "guardrails", "dash"}, "the top level")

    presets = _parse_presets(data.get("agents", _MISSING))
    defaults = _table(data, "defaults", "the top level")
    _no_unknown(defaults, {"agents", "root", "layout"}, "[defaults]")
    default_agents = _str_list(defaults, "agents", "[defaults]", [next(iter(presets))])
    root = _str(defaults, "root", "[defaults]", None)
    default_layout = _choice(defaults, "layout", "[defaults]", LAYOUTS, "columns")
    for name in default_agents:
        if name not in presets:
            raise ConfigError(f"[defaults] agents: unknown agent preset {name!r}. Known: {', '.join(presets)}")

    projects = _parse_projects(data.get("projects", []), presets, default_agents, root, default_layout)
    guardrails = _parse_guardrails(_table(data, "guardrails", "the top level"), {p.name for p in projects})
    dash = _parse_dash(_table(data, "dash", "the top level"))
    return Config(presets=presets, projects=projects, guardrails=guardrails, dash=dash, source=source)


def _parse_presets(raw: Any) -> dict[str, AgentPreset]:
    if raw is _MISSING:
        return {"claude": AgentPreset("claude")}
    if not isinstance(raw, dict) or not raw:
        raise ConfigError("[agents] must hold at least one preset, like [agents.lead]")
    presets: dict[str, AgentPreset] = {}
    for name, table in raw.items():
        where = f"[agents.{name}]"
        if not NAME_RE.fullmatch(name):
            raise ConfigError(f"{where}: preset names use lowercase letters, digits, - and _")
        if not isinstance(table, dict):
            raise ConfigError(f"{where} must be a table")
        _no_unknown(table, {"kind", "args"}, where)
        kind = _str(table, "kind", where, "claude")
        if not NAME_RE.fullmatch(kind):
            raise ConfigError(f"{where} kind: {kind!r} isn't a herdr agent kind (claude, codex, pi, ...)")
        presets[name] = AgentPreset(name=name, kind=kind, args=tuple(_str_list(table, "args", where, [])))
    return presets


def _parse_projects(
    raw: Any,
    presets: dict[str, AgentPreset],
    default_agents: list[str],
    root: str | None,
    default_layout: str,
) -> tuple[Project, ...]:
    if not isinstance(raw, list):
        raise ConfigError("projects must be an array of tables: [[projects]]")
    projects: list[Project] = []
    labels: set[str] = set()
    for i, table in enumerate(raw):
        where = f"projects[{i}]"
        if not isinstance(table, dict):
            raise ConfigError(f"{where} must be a table")
        _no_unknown(table, {"name", "path", "label", "repo", "agents", "tabs", "layout", "autostart"}, where)
        name = _str(table, "name", where)
        where = f"project {name!r}"
        if not name.strip():
            raise ConfigError(f"{where}: name can't be empty")
        if any(p.name == name for p in projects):
            raise ConfigError(f"{where} is defined twice")
        path_text = _str(table, "path", where, None)
        if path_text is None:
            if root is None:
                raise ConfigError(f"{where} needs a path (or set root under [defaults])")
            path_text = str(Path(root) / name)
        path = Path(path_text).expanduser()
        if not path.is_absolute():
            if root is None:
                raise ConfigError(f"{where} path {path_text!r} is relative; make it absolute or set [defaults] root")
            path = Path(root).expanduser() / path
        label = _str(table, "label", where, name)
        if label in labels:
            raise ConfigError(f"{where}: another project already uses the workspace label {label!r}")
        labels.add(label)
        agents = _str_list(table, "agents", where, default_agents)
        for agent in agents:
            if agent not in presets:
                raise ConfigError(f"{where} agents: unknown agent preset {agent!r}. Known: {', '.join(presets)}")
        tabs_raw = _table(table, "tabs", where)
        tabs = []
        for tab_label, command in tabs_raw.items():
            if not isinstance(command, str) or not command.strip():
                raise ConfigError(f"{where} tabs.{tab_label} must be a command string")
            tabs.append((tab_label, command))
        projects.append(
            Project(
                name=name,
                path=path,
                label=label,
                repo=_str(table, "repo", where, None),
                agents=tuple(agents),
                tabs=tuple(tabs),
                layout=_choice(table, "layout", where, LAYOUTS, default_layout),
                autostart=_bool(table, "autostart", where, True),
            )
        )
    return tuple(projects)


def _parse_guardrails(table: dict[str, Any], project_names: set[str]) -> Guardrails:
    where = "[guardrails]"
    _no_unknown(
        table,
        {"rules", "notify", "sound", "badge", "badge_ttl_minutes", "log_permission_requests", "fail_closed"},
        where,
    )
    raw_rules = table.get("rules", [])
    if not isinstance(raw_rules, list):
        raise ConfigError("guardrails.rules must be an array of tables: [[guardrails.rules]]")
    rules: list[Rule] = []
    for i, rt in enumerate(raw_rules):
        rwhere = f"guardrails.rules[{i}]"
        if not isinstance(rt, dict):
            raise ConfigError(f"{rwhere} must be a table")
        _no_unknown(rt, {"name", "action", "tool", "match", "reason", "projects"}, rwhere)
        name = _str(rt, "name", rwhere)
        rwhere = f"guardrail {name!r}"
        if any(r.name == name for r in rules):
            raise ConfigError(f"{rwhere} is defined twice")
        action = _choice(rt, "action", rwhere, ACTIONS)
        tool = _regex(_str(rt, "tool", rwhere, ".*"), f"{rwhere} tool")
        match_text = _str(rt, "match", rwhere, None)
        match = _regex(match_text, f"{rwhere} match") if match_text is not None else None
        projects = _str_list(rt, "projects", rwhere, [])
        for p in projects:
            if p not in project_names:
                raise ConfigError(f"{rwhere} projects: no project named {p!r}")
        rules.append(
            Rule(
                name=name,
                action=action,
                tool=tool,
                match=match,
                reason=_str(rt, "reason", rwhere, ""),
                projects=tuple(projects),
            )
        )
    notify = _str_list(table, "notify", where, ["deny", "auto_denied"])
    for kind in notify:
        if kind not in EVENT_KINDS:
            raise ConfigError(f"{where} notify: {kind!r} isn't one of {', '.join(EVENT_KINDS)}")
    ttl = _int(table, "badge_ttl_minutes", where, 60)
    if not 1 <= ttl <= 1440:
        raise ConfigError(f"{where} badge_ttl_minutes must be between 1 and 1440")
    return Guardrails(
        rules=tuple(rules),
        notify=tuple(notify),
        sound=_choice(table, "sound", where, SOUNDS, "none"),
        badge=_bool(table, "badge", where, True),
        badge_ttl_minutes=ttl,
        log_permission_requests=_bool(table, "log_permission_requests", where, False),
        fail_closed=_bool(table, "fail_closed", where, False),
    )


def _parse_dash(table: dict[str, Any]) -> Dash:
    where = "[dash]"
    _no_unknown(table, {"theme", "refresh_seconds", "preview_lines"}, where)
    refresh = table.get("refresh_seconds", 2.0)
    if isinstance(refresh, bool) or not isinstance(refresh, (int, float)) or not 0.5 <= refresh <= 60:
        raise ConfigError(f"{where} refresh_seconds must be a number between 0.5 and 60")
    lines = _int(table, "preview_lines", where, 40)
    if not 5 <= lines <= 500:
        raise ConfigError(f"{where} preview_lines must be between 5 and 500")
    return Dash(theme=_str(table, "theme", where, "textual-dark"), refresh_seconds=float(refresh), preview_lines=lines)


# --- small typed getters with helpful errors ---------------------------------


def _no_unknown(table: dict[str, Any], allowed: set[str], where: str) -> None:
    unknown = sorted(set(table) - allowed)
    if unknown:
        raise ConfigError(f"{where}: unknown key {unknown[0]!r}. Allowed: {', '.join(sorted(allowed))}")


def _table(table: dict[str, Any], key: str, where: str) -> dict[str, Any]:
    value = table.get(key, {})
    if not isinstance(value, dict):
        raise ConfigError(f"{where}: {key} must be a table")
    return value


def _str(table: dict[str, Any], key: str, where: str, default: Any = _MISSING) -> Any:
    value = table.get(key, _MISSING)
    if value is _MISSING:
        if default is _MISSING:
            raise ConfigError(f"{where}: {key} is required")
        return default
    if not isinstance(value, str):
        raise ConfigError(f"{where}: {key} must be a string")
    return value


def _str_list(table: dict[str, Any], key: str, where: str, default: list[str]) -> list[str]:
    value = table.get(key, _MISSING)
    if value is _MISSING:
        return list(default)
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise ConfigError(f"{where}: {key} must be a list of strings")
    return value


def _bool(table: dict[str, Any], key: str, where: str, default: bool) -> bool:
    value = table.get(key, default)
    if not isinstance(value, bool):
        raise ConfigError(f"{where}: {key} must be true or false")
    return value


def _int(table: dict[str, Any], key: str, where: str, default: int) -> int:
    value = table.get(key, default)
    if isinstance(value, bool) or not isinstance(value, int):
        raise ConfigError(f"{where}: {key} must be a whole number")
    return value


def _choice(table: dict[str, Any], key: str, where: str, choices: tuple[str, ...], default: Any = _MISSING) -> str:
    value = _str(table, key, where, default)
    if value not in choices:
        raise ConfigError(f"{where}: {key} must be one of {', '.join(choices)}, not {value!r}")
    return value


def _regex(pattern: str, where: str) -> re.Pattern[str]:
    try:
        return re.compile(pattern)
    except re.error as e:
        raise ConfigError(f"{where}: {pattern!r} isn't a valid regex ({e})") from None
