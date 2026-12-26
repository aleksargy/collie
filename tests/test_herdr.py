"""The herdr client against the shapes herdr 0.9.5 really prints."""

from __future__ import annotations

import pytest

from collie.herdr import HerdrError
from tests.conftest import FakeHerdr


def test_silent_success_is_not_an_error(fake_herdr: FakeHerdr):
    """`pane run` prints nothing on success (herdr 0.9.5), so an empty stdout must not be `bad_output`."""
    herdr = fake_herdr.client()
    herdr.pane_run("w1:p1", "echo hello")
    assert fake_herdr.calls()[-1] == ["pane", "run", "w1:p1", "echo hello"]


def test_json_error_on_stderr_becomes_herdr_error(fake_herdr: FakeHerdr):
    herdr = fake_herdr.client()
    with pytest.raises(HerdrError) as e:
        herdr.call("workspace", "create", "--label", "x")  # fine
        herdr.call("pane", "split", "w9:p9", "--direction", "right")
    assert e.value.code == "pane_not_found"


def test_server_not_running(fake_herdr: FakeHerdr, monkeypatch: pytest.MonkeyPatch):
    fake_herdr.down(monkeypatch)
    with pytest.raises(HerdrError) as e:
        fake_herdr.client().snapshot()
    assert e.value.code == "server_not_running"
    assert "no herdr server is running" in e.value.message
