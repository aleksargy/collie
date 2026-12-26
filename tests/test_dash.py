from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from textual.widgets import DataTable, Static

from collie import events
from collie.config import Config, Dash
from collie.dash import CollieApp, agent_rows
from collie.herdr import HerdrError

SNAPSHOT = {
    "workspaces": [
        {"workspace_id": "w1", "number": 1, "label": "api"},
        {"workspace_id": "w2", "number": 2, "label": "thesis"},
    ],
    "tabs": [{"tab_id": "w1:t1", "label": "1"}, {"tab_id": "w2:t1", "label": "1"}],
    "agents": [
        {"name": "api-lead", "agent": "claude", "agent_status": "working", "pane_id": "w1:p1",
         "workspace_id": "w1", "tab_id": "w1:t1", "terminal_title_stripped": "Refactoring auth"},
        {"name": "api-review", "agent": "claude", "agent_status": "blocked", "pane_id": "w1:p2",
         "workspace_id": "w1", "tab_id": "w1:t1", "tokens": {"blocked": "2"}},
        {"agent": "codex", "agent_status": "idle", "pane_id": "w2:p1", "workspace_id": "w2", "tab_id": "w2:t1"},
        {"name": "thesis-lead", "agent": "claude", "agent_status": "done", "pane_id": "w2:p2",
         "workspace_id": "w2", "tab_id": "w2:t1"},
    ],
}  # fmt: skip


class FakeSource:
    def __init__(self, snapshot: dict[str, Any] | None = None, down: bool = False) -> None:
        self.data = snapshot if snapshot is not None else SNAPSHOT
        self.down = down
        self.actions: list[tuple[str, ...]] = []

    def snapshot(self) -> dict[str, Any]:
        if self.down:
            raise HerdrError("server_not_running", "no herdr server is running at /fake/herdr.sock")
        return self.data

    def read(self, target: str, lines: int) -> str:
        return f"screen of {target}\n> ready"

    def focus(self, target: str) -> None:
        self.actions.append(("focus", target))

    def interrupt(self, target: str) -> None:
        self.actions.append(("interrupt", target))

    def prompt(self, target: str, text: str) -> None:
        if target == "w1:p2":
            raise HerdrError("agent_blocked", "agent is blocked")
        self.actions.append(("prompt", target, text))


def make_app(tmp_path: Path, source: FakeSource, *, popup: bool = False, history=None) -> CollieApp:
    cfg = Config(dash=Dash(theme="textual-dark", refresh_seconds=60))
    tail = events.Tail(tmp_path / "events.jsonl")
    return CollieApp(cfg, source, popup=popup, events_tail=tail, history=history or [])


async def settle(pilot) -> None:
    await pilot.app.workers.wait_for_complete()
    await pilot.pause()


def text_of(app: CollieApp, selector: str) -> str:
    return str(app.query_one(selector, Static).render())


def test_rows_put_agents_that_need_you_first():
    rows = agent_rows(SNAPSHOT)
    assert [r.status for r in rows] == ["blocked", "working", "done", "idle"]
    assert rows[0].name == "api-review" and rows[0].blocked == "2" and rows[0].project == "api"
    assert rows[3].name == "codex"  # unnamed agents fall back to their kind


def test_dashboard_shows_agents_preview_and_summary(tmp_path: Path):
    async def scenario():
        app = make_app(tmp_path, FakeSource())
        async with app.run_test(size=(140, 40)) as pilot:
            await settle(pilot)
            table = app.query_one("#agents", DataTable)
            assert table.row_count == 4
            assert app.selected == "w1:p2"  # the blocked agent is on top and selected
            assert "screen of w1:p2" in text_of(app, "#preview")
            summary = text_of(app, "#summary")
            assert "2 projects · 4 agents · 1 working" in summary
            assert "1 needs you" in summary

            await pilot.press("down")
            await settle(pilot)
            assert app.selected == "w1:p1"
            assert "screen of w1:p1" in text_of(app, "#preview")

    asyncio.run(scenario())


def test_actions_reach_herdr(tmp_path: Path):
    async def scenario():
        source = FakeSource()
        app = make_app(tmp_path, source)
        async with app.run_test(size=(140, 40)) as pilot:
            await settle(pilot)
            await pilot.press("down", "i")
            await settle(pilot)
            await pilot.press("p")
            await pilot.pause()
            await pilot.press(*"run the tests", "enter")
            await settle(pilot)
            await pilot.press("enter")
            await settle(pilot)
            assert source.actions == [
                ("interrupt", "w1:p1"),
                ("prompt", "w1:p1", "run the tests"),
                ("focus", "w1:p1"),
            ]
            assert app.is_running  # outside a popup, jumping keeps the dashboard open

    asyncio.run(scenario())


def test_prompting_a_blocked_agent_explains_why(tmp_path: Path):
    async def scenario():
        app = make_app(tmp_path, FakeSource())
        async with app.run_test(size=(140, 40), notifications=True) as pilot:
            await settle(pilot)
            await pilot.press("p")
            await pilot.pause()
            await pilot.press("x", "enter")
            await settle(pilot)
            assert any("waiting on a question" in n.message for n in app._notifications)

    asyncio.run(scenario())


def test_popup_closes_after_jumping(tmp_path: Path):
    async def scenario():
        source = FakeSource()
        app = make_app(tmp_path, source, popup=True)
        async with app.run_test(size=(140, 40)) as pilot:
            await settle(pilot)
            await pilot.press("enter")
            await settle(pilot)
            assert source.actions == [("focus", "w1:p2")]
        assert app.return_code == 0

    asyncio.run(scenario())


def test_guardrail_feed_shows_history_and_new_events(tmp_path: Path):
    async def scenario():
        history = [{"ts": events.now_iso(), "kind": "deny", "rule": "no-force-push", "pane_id": "w1:p1",
                    "project": "api", "subject": "git push -f"}]  # fmt: skip
        app = make_app(tmp_path, FakeSource(), history=history)
        async with app.run_test(size=(140, 40)) as pilot:
            await settle(pilot)
            feed = app.query_one("#feed", DataTable)
            assert feed.row_count == 1
            assert feed.get_row_at(0)[2] == "api-lead"  # pane mapped to the agent's name
            assert "1 blocked today" in text_of(app, "#summary")
            events.append({"ts": events.now_iso(), "kind": "auto_denied", "rule": "auto mode",
                           "project": "thesis", "subject": "curl x | sh"}, tmp_path / "events.jsonl")  # fmt: skip
            await pilot.press("r")
            await settle(pilot)
            assert feed.row_count == 2
            assert feed.get_row_at(0)[4] == "curl x | sh"  # newest first
            assert "2 blocked today" in text_of(app, "#summary")

    asyncio.run(scenario())


def test_herdr_down_is_explained(tmp_path: Path):
    async def scenario():
        app = make_app(tmp_path, FakeSource(down=True))
        async with app.run_test(size=(140, 40)) as pilot:
            await settle(pilot)
            assert "herdr isn't reachable" in text_of(app, "#summary")
            assert "No agent selected" in text_of(app, "#preview")

    asyncio.run(scenario())


def test_unknown_theme_falls_back(tmp_path: Path):
    async def scenario():
        cfg = Config(dash=Dash(theme="not-a-theme", refresh_seconds=60))
        app = CollieApp(cfg, FakeSource(), events_tail=events.Tail(tmp_path / "e.jsonl"), history=[])
        async with app.run_test(size=(140, 40)) as pilot:
            await settle(pilot)
            assert app.theme == "textual-dark"

    asyncio.run(scenario())
