// The tests and other checks that a chat ran, when, and how they went. All of it is in what Claude Code writes down, so
// nobody has to take Claude's word for it.

import { parse } from "./transcripts.ts";

/** `checks` stands for a script that runs several of the others, like `make check`. */
export type Kind = "tests" | "types" | "lint" | "build" | "checks";

export interface Ran {
  kind: Kind;
  command: string;
  /** When it began. */
  at: number;
  /** Undefined when the transcript doesn't say, for example because it went on in the background. */
  isOk: boolean | undefined;
  /** The end of what it printed. */
  output: string;
}

/** Prints the lines of a chat, and of its helpers, that have a command or what came of one. */
export const FIND_RAN = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" 2>/dev/null || exit 0
for f in $(ls -d ./*/"$1.jsonl" 2>/dev/null) $(find ./*/"$1"/subagents -name '*.jsonl' 2>/dev/null); do
  tail -c 8000000 "$f" | grep -E '"name":"Bash"|"type":"tool_result"' | grep -v '"type":"image"'
done
exit 0`;

const KINDS: [Kind, RegExp][] = [
  ["tests", /^(pytest|py\.test|vitest|jest|mocha|ava|rspec|phpunit|ctest|tox|nox|unittest|playwright test|cypress run|go test|cargo (test|nextest)|(npm|pnpm|yarn|bun)( run)?( -\S+)* (test|tests|t|e2e|unit)\b|node( -\S+)* --test\b|deno test|dotnet test|swift test|(\.\/)?(mvnw?|gradlew?)\b.*\btest|make( -\S+)* \S*test|just \S*test|(\S*\/)?manage\.py test|rails test|(\S*\/)?(run[-_]?)?tests?\.(sh|py)\b)/],
  ["types", /^(tsc|vue-tsc|mypy|pyright|basedpyright|pyre|ty check|cargo check|(npm|pnpm|yarn|bun)( run)?( -\S+)* (type-?check|check-?types|types|tsc)\b)/],
  ["lint", /^(eslint|biome (check|lint|ci)|flake8|pylint|ruff( check)?(?! ?format)|golangci-lint|cargo clippy|(prettier|black|ruff format)\b.* (--check|-c)\b|(npm|pnpm|yarn|bun)( run)?( -\S+)* lint)/],
  ["build", /^(next build|vite build|webpack|cargo build|go build|dotnet build|(npm|pnpm|yarn|bun)( run)?( -\S+)* build|make( -\S+)* build)/],
  ["checks", /^((npm|pnpm|yarn|bun)( run)?( -\S+)* (check|verify|validate|ci)$|pre-commit run|(make|just) (check|verify|ci)\b|(\S*\/)?(check|verify|ci)\.(sh|py)\b)/],
]; // prettier-ignore

/** What stands before the command itself. */
const BEFORE = [
  /^\w+=("[^"]*"|'[^']*'|\S*)\s+/,
  /^(sudo|time|nice|env|exec|command|then|do|if|!|\()\s+/,
  /^timeout( -\S+)* \S+\s+/,
  /^(npx|bunx|uvx|pnpm exec|pnpm dlx|yarn exec|poetry run|pipenv run|hatch run|rye run|bundle exec|xvfb-run)( -\S+)*\s+/,
  /^uv run( --(with|extra|group|python|project|directory|package)[ =]\S+| -\S+)*\s+/,
  // They put secrets into the environment.
  /^(varlock|doppler|infisical|op|dotenvx?|chamber|aws-vault|teller)( [^\s'"]+)*? -- /,
  /^docker(-| )compose( -\S+)* (exec|run)( -\S+)* \S+\s+/,
  /^docker (exec|run)( -\S+)* \S+\s+/,
  /^(\S*\/)?python[\d.]* -m\s+/,
  /^(ba|z)?sh -\w*c ["']/,
  /^(\S*\/)?(ba|z)?sh\s+(?=\S+\.sh\b)/,
  /^(\S*\/)?(node_modules\/\.bin|\.?venv\/bin)\//,
];

interface Part {
  text: string;
  /** What comes after it: `&&`, `||`, `;`, `|` or nothing. */
  then: string;
}

/** Quotes, and texts that go into a command, are not commands. */
export function partsOf(command: string): Part[] {
  const text = command.replace(/<<-?\s*(['"]?)(\w+)\1[^]*?\n\s*\2(?=\n|$)/g, "").replace(/\\\n/g, " ");
  const parts: Part[] = [];
  let [now, quote] = ["", ""];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const sign = quote ? undefined : /^(&&|\|\||[;|\n]|&(?![>\d]))/.exec(text.slice(i, i + 2))?.[0];
    if (sign && !(sign === "&" && text[i - 1] === ">")) {
      parts.push({ text: now.trim(), then: sign === "\n" ? ";" : sign });
      now = "";
      i += sign.length - 1;
      continue;
    }
    if (c === "\\" && quote !== "'") now += c + (text[++i] ?? "");
    else {
      if (quote ? c === quote : c === '"' || c === "'") quote = quote ? "" : c;
      now += c;
    }
  }
  return [...parts, { text: now.trim(), then: "" }].filter((p) => p.text);
}

/** Without what only helps to run it. */
export function commandIn(part: string): string {
  let rest = part.trim();
  for (let before; rest !== before; ) {
    before = rest;
    for (const word of BEFORE) rest = rest.replace(word, "");
  }
  return rest;
}

export function kindOf(part: string): Kind | undefined {
  const rest = commandIn(part);
  // It only says what it would do, or how it is used.
  if (/ (--help|--version|--collect-only|--listTests|--list)\b/.test(rest)) return undefined;
  return KINDS.find(([, looks]) => looks.test(rest))?.[0];
}

const FAILED = /\b[1-9]\d* (failed|failing|failures?|errors?)\b|^\s*(FAIL|FAILED|ERROR)\b|[✖✗×] [1-9]|\berror TS\d+|^\S* ?fail [1-9]|\bFAILURES\b|test result: FAILED/m;
const PASSED = /\b\d+ (passed|passing)\b|^\S* ?fail 0\b|All checks passed|Success: no issues|\b0 errors\b|test result: ok|^OK\b|^ok\s/m;
const NONE = /no tests? (ran|found|files|to run)|no test files|collected 0 items/i;

/** `code` is what the whole command ended with, and that isn't always what the check itself did. */
export function resultOf(parts: Part[], at: number, hasFailed: boolean, output: string, hasPipefail: boolean): boolean | undefined {
  if (NONE.test(output)) return undefined;
  const after = parts.slice(at).map((p) => p.then);
  // Everything up to the end only runs, and only succeeds, if the check did.
  const isLast = after.every((t) => t === "" || t === "&&" || (t === "|" && hasPipefail));
  if (isLast && !hasFailed) return true;
  if (after[0] === "" && hasFailed) return false;
  return FAILED.test(output) ? false : PASSED.test(output) ? true : undefined;
}

const MOST_OUTPUT = 2000;

/** Goes through what FIND_RAN prints. The format is internal to Claude Code, so skip what doesn't fit. */
export function readRan(lines: string[]): Ran[] {
  const uses = new Map<string, { command: string; at: number; isAside: boolean }>();
  const results = new Map<string, { text: string; hasFailed: boolean }>();
  for (const line of lines) {
    const { message, timestamp } = parse(line) as { message?: { content?: unknown }; timestamp?: string };
    for (const block of Array.isArray(message?.content) ? (message.content as Record<string, unknown>[]) : []) {
      if (block?.type === "tool_use" && block.name === "Bash") {
        const { command, run_in_background: isAside } = (block.input ?? {}) as { command?: unknown; run_in_background?: unknown };
        if (typeof command === "string") uses.set(String(block.id), { command, at: Date.parse(String(timestamp)), isAside: isAside === true });
      }
      if (block?.type === "tool_result") results.set(String(block.tool_use_id), { text: textOf(block.content), hasFailed: block.is_error === true });
    }
  }
  return [...uses].flatMap(([id, { command, at, isAside }]): Ran[] => {
    const result = results.get(id);
    // It still waits for a yes, the answer was no, or there is no such command.
    if (!result || !at || /^(The user doesn't want|Permission to use|Claude requested permissions|Exit code 127\b)/.test(result.text)) return [];
    const parts = partsOf(command);
    const hasPipefail = /\bset -\w*o pipefail\b/.test(command);
    const output = result.text.replace(/\x1b\[[\d;]*m/g, "").trim();
    return parts.flatMap((part, i): Ran[] => {
      const kind = kindOf(part.text);
      if (!kind) return [];
      const isOk = isAside || /^Command running in background/.test(output) ? undefined : resultOf(parts, i, result.hasFailed, output, hasPipefail);
      return [{ kind, command: part.text, at, isOk, output: output.slice(-MOST_OUTPUT) }];
    });
  }).sort((a, b) => a.at - b.at);
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  return Array.isArray(content) ? content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("\n") : "";
}
