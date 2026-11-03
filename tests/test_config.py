from __future__ import annotations

import tomllib
from pathlib import Path

import pytest

from collie import config, init
from collie.config import ConfigError, Project, parse, slug


def cfg(text: str) -> config.Config:
    return parse(tomllib.loads(text))


def test_starter_template_is_valid():
    c = cfg(init.render([]))
    assert list(c.presets) == ["lead", "reviewer", "scout"]
    assert c.projects == ()
    assert [r.name for r in c.guardrails.rules][:2] == ["no-force-push", "ask-push-to-main"]
    assert c.dash.theme == "catppuccin-mocha"


def test_scanned_projects_round_trip(tmp_path: Path):
    repos = [
        init.FoundRepo("api", tmp_path / "api", "git@github.com:me/api.git"),
        init.FoundRepo("we\"ird", tmp_path / "w", None),
    ]
    c = cfg(init.render(repos))
    assert [p.name for p in c.projects] == ["api", 'we"ird']
    assert c.projects[0].repo == "git@github.com:me/api.git"
    assert c.projects[0].path == tmp_path / "api"
    assert c.projects[0].agents == ("lead",)  # from [defaults]


def test_empty_config_has_one_claude_preset():
    c = cfg("")
    assert list(c.presets) == ["claude"]
    assert c.guardrails.rules == ()


def test_missing_file(tmp_path: Path):
    assert config.load(tmp_path / "nope.toml").projects == ()
    with pytest.raises(ConfigError, match="collie init"):
        config.load(tmp_path / "nope.toml", missing_ok=False)


def test_bad_toml(tmp_path: Path):
    path = tmp_path / "c.toml"
    path.write_text("[[projects]\n")
    with pytest.raises(ConfigError, match="isn't valid TOML"):
        config.load(path)


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("[agnets.lead]\n", "unknown key 'agnets'"),
        ('[[projects]]\nname = "a"\npath = "/a"\nagents = ["nope"]\n', "unknown agent preset 'nope'"),
        ('[[projects]]\nname = "a"\npath = "/a"\n[[projects]]\nname = "a"\npath = "/b"\n', "defined twice"),
        ('[[projects]]\nname = "a"\npath = "/a"\n[[projects]]\nname = "b"\npath = "/b"\nlabel = "a"\n', "label"),
        ('[[projects]]\nname = "a"\npath = "rel"\n', "relative"),
        ('[[projects]]\nname = "a"\n', "needs a path"),
        ('[[guardrails.rules]]\nname = "r"\naction = "deny"\nmatch = "("\n', "isn't a valid regex"),
        ('[[guardrails.rules]]\nname = "r"\nmatch = "x"\n', "action is required"),
        ('[[guardrails.rules]]\nname = "r"\naction = "allow"\n', "must be one of deny, ask, log"),
        ('[[guardrails.rules]]\nname = "r"\naction = "deny"\nmacth = "x"\n', "unknown key 'macth'"),
        ('[[guardrails.rules]]\nname = "r"\naction = "deny"\nprojects = ["ghost"]\n', "no project named 'ghost'"),
        ('[guardrails]\nnotify = ["everything"]\n', "notify"),
        ('[dash]\nrefresh_seconds = 0\n', "refresh_seconds"),
        ('[agents.Lead]\n', "lowercase"),
    ],
)
def test_errors_say_what_is_wrong(text: str, message: str):
    with pytest.raises(ConfigError, match=message):
        cfg(text)


def test_root_makes_relative_paths_work(tmp_path: Path):
    c = cfg(f'[defaults]\nroot = "{tmp_path}"\n[[projects]]\nname = "api"\n[[projects]]\nname = "web"\npath = "apps/web"\n')
    assert c.projects[0].path == tmp_path / "api"
    assert c.projects[1].path == tmp_path / "apps" / "web"


def test_tilde_expands(isolated: Path):
    c = cfg('[[projects]]\nname = "api"\npath = "~/code/api"\n')
    assert c.projects[0].path == isolated / "code" / "api"


def test_agent_names_are_herdr_safe_and_unique():
    p = Project(name="My API!", path=Path("/x"), label="x", agents=("lead", "scout", "scout", "scout"))
    assert p.agent_names() == ["my-api-lead", "my-api-scout", "my-api-scout-2", "my-api-scout-3"]
    assert slug("2048 game") == "a-2048-game"
    assert slug("x" * 50) == "x" * 32
    assert slug("!!!") == "agent"


def test_preset_args_fill_placeholders():
    c = cfg('[agents.scout]\nargs = ["--worktree", "{name}", "--settings", "{\\"a\\": 1}", "{project}@{path}"]\n')
    project = Project(name="api", path=Path("/code/api"), label="api")
    assert c.presets["scout"].argv(agent="api-scout", project=project) == [
        "--worktree",
        "api-scout",
        "--settings",
        '{"a": 1}',
        "api@/code/api",
    ]


def test_project_for_picks_the_deepest_folder(tmp_path: Path):
    (tmp_path / "mono" / "apps" / "web" / ".claude" / "worktrees" / "x").mkdir(parents=True)
    c = cfg(
        f'[[projects]]\nname = "mono"\npath = "{tmp_path / "mono"}"\n'
        f'[[projects]]\nname = "web"\npath = "{tmp_path / "mono" / "apps" / "web"}"\n'
    )
    assert c.project_for(tmp_path / "mono").name == "mono"
    assert c.project_for(tmp_path / "mono" / "apps").name == "mono"
    assert c.project_for(tmp_path / "mono" / "apps" / "web" / ".claude" / "worktrees" / "x").name == "web"
    assert c.project_for(tmp_path) is None
    assert c.project_for(tmp_path / "mono-other") is None
