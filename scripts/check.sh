#!/bin/sh
# Every check collie cares about, in one place. You, the Claude Code Stop hook
# and CI all run this same script, so "it passed for me" means the same thing
# everywhere. Add a check here, not in one of its callers.
set -u
cd "$(dirname "$0")/.." || exit 1

status=0
run() {
    echo "==> $*"
    "$@" || status=1
}

run uv run pytest
run uv run ruff check .
run uv run mypy

# The VS Code extension, for anyone who has set it up with `npm ci`.
if [ -d vscode/node_modules ]; then
    run npm --prefix vscode run check
fi

if [ "$status" -eq 0 ]; then
    echo "All checks passed."
else
    echo "Some checks failed. See above."
fi
exit "$status"
