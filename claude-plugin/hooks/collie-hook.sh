#!/bin/sh
# Hands the hook event to `collie hook`. Claude Code may run hooks without your
# shell's PATH (for example from an editor), so look in ~/.local/bin as well.
for c in "$(command -v collie 2>/dev/null)" "$HOME/.local/bin/collie"; do
  if [ -n "$c" ] && [ -x "$c" ]; then
    exec "$c" hook
  fi
done

msg="collie-guardrails: the collie CLI isn't installed, so guardrails are off. Install it with: uv tool install git+https://github.com/aleksargy/collie"
if [ "${COLLIE_FAIL_CLOSED:-0}" = "1" ]; then
  echo "$msg (blocking because COLLIE_FAIL_CLOSED=1)" >&2
  exit 2
fi
echo "$msg" >&2
exit 1
