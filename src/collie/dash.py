"""`collie dash`: every agent in every project on one screen.

Left: all agents from `herdr api snapshot`, the ones that need you first.
Right: the live screen of the selected agent.
Bottom: the guardrail feed, newest first.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

from rich.text import Text
from textual import on, work
from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical
from textual.screen import ModalScreen
from textual.widgets import DataTable, Footer, Input, Label, Static
from textual.worker import get_current_worker

from collie import events as events_mod
from collie.config import Config
from collie.events import is_today, local_time, plural
from collie.herdr import Herdr, HerdrError

STATUS_ORDER = {"blocked": 0, "working": 1, "done": 2, "idle": 3, "unknown": 4}
STATUS_ICON = {"blocked": "◐", "working": "●", "done": "✓", "idle": "○", "unknown": "?"}
FEED_SIZE = 200


class Source(Protocol):
    """Where the dashboard gets its data and sends its actions. herdr in real life."""

    def snapshot(self) -> dict[str, Any]: ...
    def read(self, target: str, lines: int) -> str: ...
    def focus(self, target: str) -> None: ...
    def interrupt(self, target: str) -> None: ...
    def prompt(self, target: str, text: str) -> None: ...


class HerdrSource:
    def __init__(self, herdr: Herdr) -> None:
        self.herdr = herdr

    def snapshot(self) -> dict[str, Any]:
        return self.herdr.snapshot()

    def read(self, target: str, lines: int) -> str:
        return self.herdr.agent_read(target, lines)

    def focus(self, target: str) -> None:
        self.herdr.agent_focus(target)

    def interrupt(self, target: str) -> None:
        self.herdr.agent_send_keys(target, "esc")

    def prompt(self, target: str, text: str) -> None:
        self.herdr.agent_prompt(target, text)


@dataclass(frozen=True)
class AgentRow:
    pane_id: str
    name: str
    kind: str
    status: str
    project: str
    tab: str
    title: str
    blocked: str
    order: int


def agent_rows(snapshot: dict[str, Any]) -> list[AgentRow]:
    workspaces = {w.get("workspace_id"): w for w in snapshot.get("workspaces", [])}
    tabs = {t.get("tab_id"): t for t in snapshot.get("tabs", [])}
    rows = []
    for a in snapshot.get("agents", []):
        if not a.get("pane_id"):
            continue
        ws = workspaces.get(a.get("workspace_id"), {})
        tab = tabs.get(a.get("tab_id"), {})
        tokens = a.get("tokens") or {}
        rows.append(
            AgentRow(
                pane_id=a["pane_id"],
                name=a.get("name") or a.get("display_agent") or a.get("agent") or a["pane_id"],
                kind=a.get("agent") or "?",
                status=a.get("agent_status") or "unknown",
                project=ws.get("label", ""),
                tab=tab.get("label", ""),
                title=a.get("terminal_title_stripped") or a.get("title") or "",
                blocked=str(tokens.get("blocked", "")),
                order=int(ws.get("number") or 0),
            )
        )
    rows.sort(key=lambda r: (STATUS_ORDER.get(r.status, 9), r.order, r.name))
    return rows


@dataclass
class Poll:
    snapshot: dict[str, Any] | None
    error: str
    new_events: list[dict[str, Any]]
    preview: tuple[str, str] | None  # (pane_id, screen text)


class AgentTable(DataTable):
    BINDINGS = [Binding("enter", "select_cursor", "Jump", key_display="⏎")]


class PromptScreen(ModalScreen[str | None]):
    BINDINGS = [Binding("escape", "cancel", "Cancel")]
    DEFAULT_CSS = """
    PromptScreen { align: center middle; }
    #dialog { width: 72; height: auto; padding: 1 2; border: thick $accent; background: $surface; }
    #dialog Label { margin-bottom: 1; }
    """

    def __init__(self, agent: str) -> None:
        super().__init__()
        self.agent = agent

    def compose(self) -> ComposeResult:
        with Vertical(id="dialog"):
            yield Label(f"Send a prompt to [b]{self.agent}[/b]")
            yield Input(placeholder="What should it do next?  (esc to cancel)", id="prompt-text")

    @on(Input.Submitted)
    def submit(self, event: Input.Submitted) -> None:
        self.dismiss(event.value.strip() or None)

    def action_cancel(self) -> None:
        self.dismiss(None)


class CollieApp(App[None]):
    TITLE = "collie"
    CSS = """
    Screen { layout: vertical; }
    #summary { height: 1; padding: 0 1; background: $panel; color: $foreground; }
    #top { height: 1fr; }
    #agents { width: 3fr; height: 100%; border: round $primary; }
    #preview { width: 2fr; height: 100%; border: round $secondary; padding: 0 1; overflow: hidden; }
    #preview.blocked { border: round $warning; }
    #feed { height: 11; border: round $warning; }
    """
    BINDINGS = [
        Binding("i", "interrupt", "Interrupt"),
        Binding("p", "prompt", "Prompt"),
        Binding("u", "up", "Bring projects up"),
        Binding("r", "refresh", "Refresh"),
        Binding("q", "quit", "Quit"),
        Binding("escape", "close", "Close", show=False),
    ]

    def __init__(
        self,
        cfg: Config,
        source: Source,
        *,
        popup: bool = False,
        up: Callable[[], str] | None = None,
        events_tail: events_mod.Tail | None = None,
        history: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__()
        self.cfg = cfg
        self.source = source
        self.popup = popup
        self.up_fn = up
        self.tail = events_tail or events_mod.Tail()
        self.feed: deque[dict[str, Any]] = deque(maxlen=FEED_SIZE)
        if history is None:
            history = events_mod.read_recent(self.tail.path, FEED_SIZE)
            self.tail.seek_end()
        self.feed.extend(history)
        self.rows: list[AgentRow] = []
        self.selected: str | None = None
        self.preview_text: dict[str, str] = {}
        self.error = ""

    # --- layout ---------------------------------------------------------------

    def compose(self) -> ComposeResult:
        yield Static(id="summary")
        with Horizontal(id="top"):
            yield AgentTable(id="agents", cursor_type="row")
            yield Static(id="preview")
        yield DataTable(id="feed", cursor_type="none")
        yield Footer()

    def on_mount(self) -> None:
        try:
            self.theme = self.cfg.dash.theme
        except Exception:  # noqa: BLE001 - unknown theme names shouldn't stop the dashboard
            self.notify(f"Unknown theme {self.cfg.dash.theme!r}, using textual-dark", severity="warning")
        agents = self.query_one("#agents", DataTable)
        agents.border_title = "Agents"
        agents.add_column("", key="icon", width=2)
        agents.add_column("agent", key="name")
        agents.add_column("project", key="project")
        agents.add_column("status", key="status")
        agents.add_column("🛡", key="blocked", width=3)
        agents.add_column("doing", key="title")
        feed = self.query_one("#feed", DataTable)
        feed.border_title = "Guardrails"
        feed.can_focus = False  # keys always drive the agent list; scroll the feed with the mouse
        for label in ("time", "what", "who", "rule", "call"):
            feed.add_column(label, key=label)
        self.query_one("#preview", Static).border_title = "Screen"
        agents.focus()
        self.render_feed()
        self.render_summary()
        self.render_preview()
        self.poll()
        self.set_interval(self.cfg.dash.refresh_seconds, self.poll)

    # --- data -----------------------------------------------------------------

    @work(thread=True, exclusive=True, group="poll")
    def poll(self) -> None:
        worker = get_current_worker()
        snapshot, error = None, ""
        try:
            snapshot = self.source.snapshot()
        except HerdrError as e:
            error = e.message
        new_events = self.tail.read_new()
        preview = None
        target = self.selected
        if target and snapshot is not None:
            preview = (target, self._read_screen(target))
        if not worker.is_cancelled:
            self.call_from_thread(self.apply, Poll(snapshot, error, new_events, preview))

    def _read_screen(self, target: str) -> str:
        try:
            return self.source.read(target, self.cfg.dash.preview_lines)
        except HerdrError as e:
            return f"(can't read this agent's screen: {e.message})"

    def apply(self, poll: Poll) -> None:
        self.error = poll.error
        if poll.snapshot is not None:
            rows = agent_rows(poll.snapshot)
            if rows != self.rows:
                names_changed = {(r.pane_id, r.name) for r in rows} != {(r.pane_id, r.name) for r in self.rows}
                self.rows = rows
                self.render_agents()
                if names_changed and not poll.new_events:
                    self.render_feed()  # the feed shows agent names, so refresh them
        if poll.new_events:
            self.feed.extend(poll.new_events)
            self.render_feed()
        if poll.preview:
            self.preview_text[poll.preview[0]] = poll.preview[1]
            self.render_preview()
        self.render_summary()

    # --- rendering ------------------------------------------------------------

    def _color(self, status: str) -> str:
        theme = self.current_theme
        return {
            "blocked": theme.warning or "yellow",
            "working": theme.primary or "blue",
            "done": theme.success or "green",
        }.get(status, theme.foreground or "white")

    def render_agents(self) -> None:
        table = self.query_one("#agents", DataTable)
        keep = self.selected
        table.clear()
        room = self._title_room(table)
        for row in self.rows:
            color = self._color(row.status)
            dim = row.status in ("idle", "unknown")
            table.add_row(
                Text(STATUS_ICON.get(row.status, "?"), style=f"bold {color}"),
                Text(row.name, style="bold" if not dim else "dim"),
                Text(row.project, style="dim" if dim else ""),
                Text(row.status, style=color if not dim else "dim"),
                Text(row.blocked, style=f"bold {self.current_theme.error or 'red'}"),
                Text(events_mod.clip(row.title, room), style="dim" if dim else ""),
                key=row.pane_id,
            )
        if not self.rows:
            self.selected = None
            self.render_preview()
            return
        index = next((i for i, r in enumerate(self.rows) if r.pane_id == keep), 0)
        table.move_cursor(row=index)
        self.selected = self.rows[index].pane_id
        if self.selected != keep:
            self.render_preview()
            self.refresh_preview(self.selected)

    def _title_room(self, table: DataTable) -> int:
        """How many characters the "doing" column can use without a horizontal scrollbar."""
        if not table.size.width:
            return 40
        name = max([len("agent"), *(len(r.name) for r in self.rows)])
        project = max([len("project"), *(len(r.project) for r in self.rows)])
        used = 2 + name + project + len("blocked") + 3 + 2 * 6 * table.cell_padding + 1
        return max(12, table.size.width - used)

    def on_resize(self) -> None:
        if self.rows:
            self.render_agents()

    def render_preview(self) -> None:
        panel = self.query_one("#preview", Static)
        row = self.selected_row()
        if row is None:
            panel.border_title = "Screen"
            panel.update(Text("No agent selected. Start some with `collie up` (press u).", style="dim"))
            return
        panel.border_title = f"{row.name} · {row.pane_id}"
        panel.set_class(row.status == "blocked", "blocked")
        text = self.preview_text.get(row.pane_id)
        if text is None:
            panel.update(Text("Reading the screen…", style="dim"))
            return
        height = max(1, panel.size.height or self.cfg.dash.preview_lines)
        lines = text.rstrip("\n").splitlines()[-height:]
        panel.update(Text("\n".join(lines)))

    def render_feed(self) -> None:
        table = self.query_one("#feed", DataTable)
        table.clear()
        names = {r.pane_id: r.name for r in self.rows}
        for e in reversed(self.feed):
            icon, label = events_mod.LABELS.get(e.get("kind", ""), ("•", e.get("kind", "")))
            who = names.get(e.get("pane_id", "")) or e.get("project", "")
            style = f"bold {self.current_theme.error or 'red'}" if e.get("kind") in events_mod.BLOCK_KINDS else ""
            table.add_row(
                local_time(e.get("ts", "")),
                Text(f"{icon} {label}", style=style),
                who,
                e.get("rule", ""),
                events_mod.clip(e.get("subject", ""), 90),
            )

    def render_summary(self) -> None:
        summary = self.query_one("#summary", Static)
        if self.error:
            summary.update(Text(f"herdr isn't reachable: {self.error}. Start herdr and I'll reconnect.", style="bold red"))
            return
        projects = len({r.project for r in self.rows})
        waiting = sum(1 for r in self.rows if r.status == "blocked")
        working = sum(1 for r in self.rows if r.status == "working")
        blocks = sum(1 for e in self.feed if e.get("kind") in events_mod.BLOCK_KINDS and is_today(e.get("ts", "")))
        parts = [
            Text("🐕 collie", style="bold"),
            Text(f"{plural(projects, 'project')} · {plural(len(self.rows), 'agent')} · {working} working"),
            Text(f"{waiting} need{'s' if waiting == 1 else ''} you", style=f"bold {self._color('blocked')}" if waiting else "dim"),
            Text(f"{blocks} blocked today", style=f"bold {self.current_theme.error or 'red'}" if blocks else "dim"),
        ]
        summary.update(Text("  ·  ").join(parts))

    def selected_row(self) -> AgentRow | None:
        return next((r for r in self.rows if r.pane_id == self.selected), None)

    @on(DataTable.RowHighlighted, "#agents")
    def highlight(self, event: DataTable.RowHighlighted) -> None:
        key = event.row_key.value if event.row_key else None
        if key and key != self.selected:
            self.selected = key
            self.render_preview()
            self.refresh_preview(key)

    @work(thread=True, exclusive=True, group="preview")
    def refresh_preview(self, target: str) -> None:
        text = self._read_screen(target)
        if not get_current_worker().is_cancelled:
            self.call_from_thread(self._set_preview, target, text)

    def _set_preview(self, target: str, text: str) -> None:
        self.preview_text[target] = text
        self.render_preview()

    # --- actions --------------------------------------------------------------

    @on(DataTable.RowSelected, "#agents")
    def selected_with_enter(self, _: DataTable.RowSelected) -> None:
        self.action_jump()

    def action_jump(self) -> None:
        row = self.selected_row()
        if row:
            self._act(lambda: self.source.focus(row.pane_id), f"Jumped to {row.name}", exit_after=self.popup)

    def action_interrupt(self) -> None:
        row = self.selected_row()
        if row:
            self._act(lambda: self.source.interrupt(row.pane_id), f"Sent Esc to {row.name}")

    def action_prompt(self) -> None:
        row = self.selected_row()
        if row is None:
            return

        def send(text: str | None) -> None:
            if text:
                self._act(lambda: self.source.prompt(row.pane_id, text), f"Prompted {row.name}")

        self.push_screen(PromptScreen(row.name), send)

    def action_up(self) -> None:
        if self.up_fn is None:
            self.notify("Run `collie up` in a shell to bring projects up.")
            return
        self.notify("Bringing projects up…")
        self._run_up()

    @work(thread=True, exclusive=True, group="up")
    def _run_up(self) -> None:
        assert self.up_fn is not None
        try:
            message = self.up_fn()
            self.call_from_thread(self.notify, message)
        except Exception as e:  # noqa: BLE001
            self.call_from_thread(self.notify, str(e), severity="error")
        self.call_from_thread(self.poll)

    def action_refresh(self) -> None:
        self.poll()

    def action_close(self) -> None:
        if self.popup:  # in a herdr popup, esc closes it; elsewhere it does nothing
            self.exit()

    @work(thread=True, group="actions")
    def _act(self, fn: Callable[[], None], done: str, exit_after: bool = False) -> None:
        try:
            fn()
        except HerdrError as e:
            message = e.message
            if e.code == "agent_blocked":
                message = "It's waiting on a question. Press enter to jump to it."
            self.call_from_thread(self.notify, message, severity="error")
            return
        if exit_after:
            self.call_from_thread(self.exit)
        else:
            self.call_from_thread(self.notify, done, timeout=2)
            self.call_from_thread(self.poll)


def run(cfg: Config, *, popup: bool = False, herdr: Herdr | None = None) -> None:
    from collie import up as up_mod

    herdr = herdr or Herdr()

    def bring_up() -> str:
        lines: list[str] = []
        report = up_mod.bring_up(
            cfg, herdr, say=lines.append, clone=lambda repo, path: up_mod.git_clone(repo, path, quiet=True)
        )
        if report.started:
            message = f"Up: {', '.join(report.started)}. {plural(report.agents_ready, 'agent')} ready."
        elif report.skipped:
            message = "Everything is already up."
        else:
            message = lines[0] if lines else "Nothing to bring up."
        if report.waiting:
            message += " Waiting for you: " + ", ".join(report.waiting) + "."
        if report.failed:
            message += " Problems: " + "; ".join(f"{p}: {why}" for p, why in report.failed)
        return message

    CollieApp(cfg, HerdrSource(herdr), popup=popup, up=bring_up).run()
