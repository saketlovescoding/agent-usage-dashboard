<p align="center">
  <img src="desktop/build/icon.png" width="96" alt="Agent Usage logo">
</p>

<h1 align="center">Agent Usage</h1>

<p align="center">
  <strong>Claude Code and Codex usage, finally in one place.</strong><br>
  A polished, private system-tray app and analytics dashboard that runs entirely on your machine.
</p>

<p align="center">
  <a href="https://github.com/saketlovescoding/agent-usage-dashboard/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/saketlovescoding/agent-usage-dashboard?style=flat-square&color=8b5cf6"></a>
  <a href="https://github.com/saketlovescoding/agent-usage-dashboard/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/saketlovescoding/agent-usage-dashboard/ci.yml?branch=main&style=flat-square"></a>
  <a href="https://github.com/saketlovescoding/agent-usage-dashboard/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/saketlovescoding/agent-usage-dashboard/total?style=flat-square"></a>
  <img alt="Linux" src="https://img.shields.io/badge/Linux-Ubuntu%20%7C%20GNOME-f59e0b?style=flat-square&logo=linux&logoColor=white">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-22c55e?style=flat-square"></a>
  <img alt="Local first" src="https://img.shields.io/badge/privacy-100%25%20local-22c55e?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/saketlovescoding/agent-usage-dashboard/releases/latest"><strong>Download</strong></a>
  · <a href="#what-you-get">Features</a>
  · <a href="#privacy-by-design">Privacy</a>
  · <a href="#cli-and-local-api">CLI</a>
</p>

![Agent Usage dashboard](docs/images/dashboard.png)

## Stop guessing where your tokens went

Agent Usage turns the session metadata already recorded by Claude Code, OpenAI Codex, and Pi into useful local analytics. See today's activity from the system tray, then open the full dashboard when you need model, project, cost, cache, or session-level detail.

No account. No API key. No hosted database. No telemetry. No transcript uploads.

## Install on Linux

1. Open the **[latest release](https://github.com/saketlovescoding/agent-usage-dashboard/releases/latest)**.
2. Download `Agent-Usage-…-linux-amd64.deb`.
3. Double-click the file and choose **Install**.
4. Open **Agent Usage** from your applications menu.

That is it. The app appears in the top panel and starts automatically on future logins. There is no repository to clone, server to configure, Node.js to install, or GNOME extension/logout cycle.

> **Ubuntu / Debian direct download:** [Agent Usage v1.1.2](https://github.com/saketlovescoding/agent-usage-dashboard/releases/download/v1.1.2/Agent-Usage-1.1.2-linux-amd64.deb)

## What you get

<table>
<tr>
<td width="38%"><img src="docs/images/tray-details.png" alt="Expandable Agent Usage tray view"></td>
<td valign="top">

### At a glance

- Native GNOME/Ubuntu panel menu
- Expandable compact usage view
- Today's token and cache totals
- Claude versus Codex split
- Session, message, and tool-call counts
- Codex 5-hour and weekly limit snapshots
- One-click access to the complete dashboard
- Automatic refresh and login startup

</td>
</tr>
</table>

### Full analytics dashboard

- Input, output, cache-read, cache-write, reasoning, and processed tokens
- Transparent per-model API-cost estimates
- Daily activity chart and hourly working rhythm
- Provider, model, project, and session breakdowns
- Active days, streaks, duration, and tool usage
- Provider, project, and date filters
- Searchable session metadata
- JSON and CSV exports
- Live updates as local logs change
- Responsive dark and light themes

## Supported sources

| Source | Default location | What is collected |
|---|---|---|
| Claude Code | `~/.claude/projects/**/*.jsonl` | Usage counters and session metadata |
| OpenAI Codex | `~/.codex/sessions/**/*.jsonl` | Usage counters, rate-limit snapshots, and metadata |
| Pi using Claude/Codex | `~/.pi/agent/sessions/**/*.jsonl` | Underlying provider, model, usage, and cost |

Agent Usage tolerates corrupt and partially-written JSONL records. Codex cumulative counters are converted into deltas and duplicate snapshots are ignored.

## Privacy by design

Agent Usage intentionally extracts only:

- timestamps
- provider and model names
- working-directory/project names
- numeric usage counters
- event types, durations, and rate-limit snapshots

It does **not** display, export, or transmit prompts, responses, source code, images, credentials, or API tokens. The scanner and dashboard bind to `127.0.0.1`, make no analytics calls, and require no cloud account.

> Project names and usage metadata are still personal information. Keep the local service bound to localhost unless you place it behind authentication.

## Cost estimates

Cost values are estimates, not invoices. Rates are defined in [`src/pricing.js`](src/pricing.js) and can be overridden for an exact model name:

```json
{
  "prices": {
    "my-model": {
      "input": 2.5,
      "output": 10,
      "cacheRead": 0.25,
      "cacheWrite": 3.125
    }
  }
}
```

Subscription quotas and API billing are separate systems. An unknown model receives a `$0` estimate instead of an invented fallback price.

## Run from source

The scanner and web dashboard have zero runtime dependencies and require Node.js 20 or newer:

```bash
git clone https://github.com/saketlovescoding/agent-usage-dashboard.git
cd agent-usage-dashboard
npm install
npm test
npm start
```

Open [http://127.0.0.1:4141](http://127.0.0.1:4141).

Override discovery paths with `--claude-dir`, `--codex-dir`, `--pi-dir`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or `PI_CODING_AGENT_SESSION_DIR`.

## CLI and local API

```text
agent-usage serve [--port 4141] [--host 127.0.0.1] [--open]
agent-usage report [--provider claude|codex] [--project NAME]
                   [--from YYYY-MM-DD] [--to YYYY-MM-DD]
agent-usage export [--output usage.json]
agent-usage doctor
```

```text
GET /api/health
GET /api/usage?provider=codex&project=my-app&from=2026-01-01
GET /api/export.csv
GET /api/events
```

The source CLI works on Linux, macOS, and Windows. The downloadable tray package currently targets Debian/Ubuntu x64.

## Development

```bash
npm test                 # Parser and aggregation fixtures
npm run check            # JavaScript syntax checks
npm run dev              # Live-reloading local dashboard
npm run desktop:dev      # Desktop tray development
npm run desktop:linux    # Build .deb and AppImage packages
```

Releases are built by GitHub Actions. CI runs on Linux, macOS, and Windows with Node.js 20 and 22.

## Data accuracy

Claude Code and Codex session formats are implementation details and may evolve. The parser is defensive and fixture-tested against current structures. If a provider changes its schema, open an issue with a sanitized record containing keys and numeric values only.

## Contributing

Issues and pull requests are welcome. Useful contributions include parser fixtures for new schema versions, updated public pricing, additional package targets, and accessibility improvements.

## License

[MIT](LICENSE) © Saket
