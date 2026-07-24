# Reddit launch post

## Suggested title

**I built a free, local system-tray usage tracker for Claude Code and Codex**

## Post

I kept switching between Claude Code and Codex and realized I had no simple answer to basic questions: How many tokens did I use today? Which model or project used them? How much context came from cache? What would the equivalent API cost be?

So I built **Agent Usage**, a free and open-source Linux tray app and dashboard.

It reads the session metadata the CLIs already save locally and shows:

- input/output/cache/reasoning tokens
- model, provider, project, and session breakdowns
- estimated API cost
- daily activity, working hours, active days, and streaks
- tool calls and messages
- the latest Codex 5-hour and weekly limit snapshots
- local JSON/CSV export

The panel icon expands into a quick daily summary, and the full dashboard is one click away.

Privacy was the main constraint: there is no account, telemetry, hosted database, or API key. It does not display or upload prompts, responses, source code, images, or credentials. Everything is parsed and served on localhost.

It supports native Claude Code and Codex logs, plus Pi sessions that use Claude or Codex underneath. The `.deb` is a normal download/install—no cloning, Node setup, server command, or GNOME extension/logout step.

It is early, so I would genuinely appreciate feedback—especially sanitized fixtures if the parser misses a newer CLI log format.

**GitHub / download:** https://github.com/saketlovescoding/agent-usage-dashboard

MIT licensed.

## Short version

I built **Agent Usage**, a free local tray app for Claude Code + Codex usage. It tracks tokens, cache, cost estimates, sessions, models, projects, tool calls, and Codex limit snapshots. No account or telemetry, and transcript content never leaves your machine.

Screenshot and `.deb`: https://github.com/saketlovescoding/agent-usage-dashboard

## Suggested first comment

A few implementation notes for anyone curious:

- Claude data comes from `~/.claude/projects/**/*.jsonl`
- Codex data comes from `~/.codex/sessions/**/*.jsonl`
- Codex counters are cumulative, so the parser deduplicates snapshots and calculates deltas
- Pi usage is attributed to its underlying Claude/Codex provider
- the scanner/dashboard itself uses only Node core modules
- cost numbers are editable estimates, not subscription billing

Happy to answer implementation questions or add support for other local agent formats.
