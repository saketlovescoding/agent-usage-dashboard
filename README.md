# Agent Usage Dashboard

A fast, private dashboard and CLI for understanding **Claude Code** and **OpenAI Codex** usage. It scans JSONL session metadata stored by the official CLIs, plus Pi sessions that use Claude or Codex models, and turns it into useful local analytics.

- No account, API key, database, telemetry, or cloud service
- Does not display, export, or send prompts, responses, source code, or credentials
- Works on Linux, macOS, and Windows
- Zero runtime dependencies

## What it shows

- Input, output, cache-read, cache-write, reasoning, and processed tokens
- Transparent API-cost estimates by model
- Sessions, messages, tool calls, active time, active days, and streaks
- Daily usage chart, hourly working rhythm, provider share, model breakdown
- Project rankings and searchable session metadata
- Latest Codex 5-hour/weekly rate-limit snapshots when present in logs
- Provider/project/date filters, JSON and CSV exports, live updates
- A terminal report for scripts and SSH sessions

> This reports token activity recorded by local CLIs. Subscription quota and API billing are separate systems. Codex rate-limit values are the most recent snapshots in its local event log, not a live billing API.

## Quick start

Requires Node.js 20 or newer.

```bash
git clone https://github.com/saketlovescoding/agent-usage-dashboard.git
cd agent-usage-dashboard
npm install
npm test
npm start
```

Open <http://127.0.0.1:4141>. The server binds only to localhost by default.

### GNOME panel widget

On Ubuntu/GNOME, install the compact panel integration:

```bash
npm run install:gnome
```

It adds a live token count to the top panel. Click it to expand today's tokens, cache usage, sessions, messages, tool calls, provider split, and cost, or open the full dashboard. The installer also creates a user-level systemd service so tracking starts automatically after login.

If GNOME has already cached its extension list, log out and back in once, then enable **Agent Usage** in the Extensions app. Remove everything with `npm run uninstall:gnome`.

### Linux

```bash
# NodeSource, nvm, fnm, distro Node 20+, or another Node installation works
git clone https://github.com/saketlovescoding/agent-usage-dashboard.git
cd agent-usage-dashboard
npm install && npm link
agent-usage serve --open
```

`--open` uses `xdg-open`; omit it on a headless server and use an SSH tunnel:

```bash
ssh -L 4141:127.0.0.1:4141 user@server
agent-usage serve
```

### macOS / Windows

The same npm commands work. On Windows use PowerShell or Windows Terminal. The scanner honors `USERPROFILE`, `APPDATA`, `CLAUDE_CONFIG_DIR`, and `CODEX_HOME`.

## CLI

```text
agent-usage serve [--port 4141] [--host 127.0.0.1] [--open]
agent-usage report [--provider claude|codex] [--project NAME]
                   [--from YYYY-MM-DD] [--to YYYY-MM-DD]
agent-usage export [--output usage.json]
agent-usage doctor
```

Examples:

```bash
agent-usage report --provider codex --from 2025-01-01
agent-usage export --output ~/usage-summary.json
agent-usage serve --claude-dir /mnt/home/.claude --codex-dir /mnt/home/.codex
```

## Discovery

By default the scanner reads:

| Provider | Path |
|---|---|
| Claude Code | `~/.claude/projects/**/*.jsonl` |
| Codex | `~/.codex/sessions/**/*.jsonl` |
| Pi with Claude/Codex models | `~/.pi/agent/sessions/**/*.jsonl` |

Override paths with `--claude-dir`, `--codex-dir`, `--pi-dir`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or `PI_CODING_AGENT_SESSION_DIR`. Corrupt and partially-written JSONL records are safely skipped. New log changes are detected with portable polling, including on Linux where recursive filesystem watches are not generally available.

Pi records each assistant message's underlying provider, model, usage, and cost. These are attributed to Claude or Codex in the dashboard. This lets activity performed through Pi appear alongside native CLI activity without reading transcript content.

The parser intentionally extracts only timestamps, working-directory/project names, models, usage counters, event types, durations, and rate-limit snapshots. API responses remove source log paths and token events from session rows.

## Cost estimates and configuration

Costs are estimates based on editable per-million-token rates in [`src/pricing.js`](src/pricing.js). They are **not invoices**. Model prices change, subscription usage may not be billed per token, providers can apply tiers, and an unknown model has a $0 estimate rather than a misleading fallback.

Use exact model overrides in a JSON config:

```json
{
  "port": 4141,
  "prices": {
    "my-model-name": {
      "input": 2.5,
      "output": 10,
      "cacheRead": 0.25,
      "cacheWrite": 3.125
    }
  }
}
```

```bash
agent-usage serve --config ~/.config/agent-usage.json
```

Codex's `cached_input_tokens` is a subset of `input_tokens`; the cost estimator subtracts it from regular input before applying the cache rate. Claude's cache fields are reported separately by Claude Code.

## Local API

The dashboard exposes a localhost-only JSON API:

```text
GET /api/health
GET /api/usage?provider=codex&project=my-app&from=2025-01-01&to=2025-12-31
GET /api/export.csv
GET /api/events             # Server-Sent Events for refresh notifications
```

If you bind with `--host 0.0.0.0`, put the app behind authentication. It contains project names and usage metadata even though it never exposes transcript contents.

## Development

```bash
npm test       # fixture-based parser and aggregation tests
npm run check  # syntax checks
npm run dev    # restart server after source edits
```

The project uses only Node core modules. The browser UI uses plain HTML, CSS, SVG, and JavaScript, with no CDN requests.

## Data accuracy

Claude Code and Codex session files are implementation details and may evolve. The parser is defensive and covered with fixtures for current structures. Codex emits cumulative token counters; identical snapshots are ignored and increasing snapshots are converted into deltas. If a provider changes its local schema, please open an issue with a sanitized record containing keys and numeric values only.

## License

MIT
