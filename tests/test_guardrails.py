from __future__ import annotations

import tomllib

import pytest

from collie import init
from collie.config import parse
from collie.guardrails import evaluate, subject_for

RULES = parse(tomllib.loads(init.render([]))).guardrails.rules


def rules(text: str):
    return parse(tomllib.loads(text)).guardrails.rules


def test_subject_per_tool():
    assert subject_for("Bash", {"command": "ls", "description": "list"}) == "ls"
    assert subject_for("Read", {"file_path": "/a/b"}) == "/a/b"
    assert subject_for("NotebookEdit", {"notebook_path": "/n.ipynb"}) == "/n.ipynb"
    assert subject_for("WebFetch", {"url": "https://x.dev", "prompt": "p"}) == "https://x.dev"
    assert subject_for("mcp__github__merge_pull_request", {"pr": 1, "repo": "a/b"}) == '{"pr": 1, "repo": "a/b"}'
    assert subject_for("Bash", None) == ""


def test_strictest_rule_wins():
    rs = rules(
        '[[guardrails.rules]]\nname = "l"\ntool = "Bash"\naction = "log"\n'
        '[[guardrails.rules]]\nname = "a"\ntool = "Bash"\nmatch = "push"\naction = "ask"\n'
        '[[guardrails.rules]]\nname = "d"\ntool = "Bash"\nmatch = "--force"\naction = "deny"\nreason = "nope"\n'
    )
    assert evaluate(rs, "Bash", {"command": "ls"}).action == "log"
    assert evaluate(rs, "Bash", {"command": "git push"}).action == "ask"
    v = evaluate(rs, "Bash", {"command": "git push --force"})
    assert v.action == "deny"
    assert v.rule_names == "d"
    assert v.reason == "nope (collie guardrail: d)"
    assert [r.name for r in v.matched] == ["l", "a", "d"]


def test_tool_regex_must_match_the_whole_name():
    rs = rules('[[guardrails.rules]]\nname = "b"\ntool = "Bash"\naction = "deny"\n')
    assert evaluate(rs, "Bash", {"command": "x"}).action == "deny"
    assert evaluate(rs, "BashOutput", {"command": "x"}).action is None
    mcp = rules('[[guardrails.rules]]\nname = "m"\ntool = "mcp__github__.*"\naction = "ask"\n')
    assert evaluate(mcp, "mcp__github__merge_pull_request", {}).action == "ask"


def test_rules_can_be_scoped_to_projects():
    rs = rules(
        '[[projects]]\nname = "api"\npath = "/api"\n'
        '[[guardrails.rules]]\nname = "s"\ntool = "Bash"\nmatch = "deploy"\naction = "deny"\nprojects = ["api"]\n'
    )
    assert evaluate(rs, "Bash", {"command": "deploy"}, "api").action == "deny"
    assert evaluate(rs, "Bash", {"command": "deploy"}, "web").action is None
    assert evaluate(rs, "Bash", {"command": "deploy"}, None).action is None


def test_no_rules_no_verdict():
    assert evaluate((), "Bash", {"command": "rm -rf /"}).action is None


# The starter rules are what most people will run, so pin down what they catch.
@pytest.mark.parametrize(
    ("tool", "subject", "expected"),
    [
        ("Bash", "git push --force origin main", "deny"),
        ("Bash", "git push -f", "deny"),
        ("Bash", "git push --force-with-lease", "deny"),
        ("Bash", "git push origin feature-f", None),
        ("Bash", "git push -u origin feature/x", None),
        ("Bash", "git push origin main", "ask"),
        ("Bash", "git push origin HEAD:master", "ask"),
        ("Bash", "git push origin maintenance", None),
        ("Read", "/code/api/.env", "deny"),
        ("Edit", "/code/api/.env.local", "deny"),
        ("Read", "/code/api/.env.example", None),
        ("Read", "/code/api/.env.sample", None),
        ("Read", "/code/api/src/environment.ts", None),
        ("Write", "/home/me/.ssh/id_ed25519", "deny"),
        ("Read", "/home/me/.ssh/id_ed25519.pub", None),
        ("Read", "/certs/server.pem", "deny"),
        ("Bash", "cat .env", "deny"),
        ("Bash", "grep API_KEY ./.env.production", "deny"),
        ("Bash", "source .env && npm start", "deny"),
        ("Bash", "cp .env.example .env", None),
        ("Bash", "cat .env.example", None),
        ("Bash", "node -e 'console.log(process.env.HOME)'", None),
        ("Bash", "python -m venv .venv", None),
        ("Bash", "rm -rf /", "deny"),
        ("Bash", "rm -rf ~", "deny"),
        ("Bash", "rm -rf ~/", "deny"),
        ("Bash", "sudo rm -r -f $HOME", "deny"),
        ("Bash", 'rm -rf "$HOME"', "deny"),
        ("Bash", "rm --recursive --force /*", "deny"),
        ("Bash", "rm -rf --no-preserve-root /", "deny"),
        ("Bash", "rm -rf ~/code/api/node_modules", None),
        ("Bash", "rm -rf ./build /tmp/x", None),
        ("Bash", "vercel deploy --prod", "ask"),
        ("Bash", "vercel --prod", "ask"),
        ("Bash", "kubectl apply -f k8s.yaml", "ask"),
        ("Bash", "terraform plan", None),
        ("Bash", "kubectl get pods", None),
        ("WebFetch", "https://docs.python.org", "log"),
        ("Bash", "ls -la", None),
    ],
)
def test_starter_rules(tool: str, subject: str, expected: str | None):
    key = {"Bash": "command", "WebFetch": "url"}.get(tool, "file_path")
    assert evaluate(RULES, tool, {key: subject}).action == expected
