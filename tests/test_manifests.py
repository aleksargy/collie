"""The plugin manifests are part of the product, so check they point at real things."""

from __future__ import annotations

import json
import tomllib

from collie import __version__
from tests.conftest import ROOT


def test_herdr_plugin_manifest():
    manifest = tomllib.loads((ROOT / "herdr-plugin.toml").read_text())
    for key in ("id", "name", "version", "min_herdr_version"):
        assert manifest[key]
    assert manifest["version"] == __version__
    assert manifest["actions"][0]["command"] == ["collie", "up"]
    assert manifest["actions"][0]["contexts"] == ["workspace"]
    pane = manifest["panes"][0]
    assert pane["placement"] == "popup"
    assert pane["command"] == ["collie", "dash", "--popup"]


def test_claude_plugin_and_marketplace():
    plugin = json.loads((ROOT / "claude-plugin" / ".claude-plugin" / "plugin.json").read_text())
    assert plugin["version"] == __version__
    hooks = json.loads((ROOT / "claude-plugin" / "hooks" / "hooks.json").read_text())["hooks"]
    assert set(hooks) == {"PreToolUse", "PermissionRequest", "PermissionDenied"}
    for groups in hooks.values():
        command = groups[0]["hooks"][0]["command"]
        assert "matcher" not in groups[0]  # every tool
        assert command == 'sh "${CLAUDE_PLUGIN_ROOT}/hooks/collie-hook.sh"'
    assert (ROOT / "claude-plugin" / "hooks" / "collie-hook.sh").exists()

    market = json.loads((ROOT / ".claude-plugin" / "marketplace.json").read_text())
    [entry] = market["plugins"]
    assert entry["name"] == plugin["name"]
    assert (ROOT / entry["source"] / ".claude-plugin" / "plugin.json").exists()


def test_package_version_matches_pyproject():
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    assert pyproject["project"]["version"] == __version__
