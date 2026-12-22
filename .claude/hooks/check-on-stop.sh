#!/bin/sh
# Claude Code Stop hook: runs scripts/check.sh when Claude finishes a turn and,
# if it fails, sends Claude back to fix it with the output.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
input=$(cat)

# Claude is already fixing a failure from this hook. Let it stop this time so a
# check it can't fix doesn't keep it looping; the next turn runs the check again.
case $input in
    *'"stop_hook_active":true'* | *'"stop_hook_active": true'*) exit 0 ;;
esac

out=$(sh scripts/check.sh 2>&1) && exit 0

# Block with JSON on stdout rather than exit 2: Claude Code reads a blocked
# Stop whose stderr says "No such file" as a missing hook script, and test
# output can say exactly that.
printf 'scripts/check.sh failed. Fix it before you finish, or say why you cannot.\n\n%s\n' \
    "$(printf '%s\n' "$out" | tail -n 80)" |
    uv run --quiet python -c 'import json, sys; print(json.dumps({"decision": "block", "reason": sys.stdin.read()}))'
