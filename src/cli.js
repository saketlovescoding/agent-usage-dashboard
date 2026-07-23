#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { aggregate } from './aggregate.js';
import { defaultRoots, loadConfig, scanAll } from './scanner.js';
import { startServer } from './server.js';

const argv = process.argv.slice(2);
const command = argv[0]?.startsWith('-') ? 'serve' : (argv.shift() || 'serve');
function arg(name, fallback) { const i = argv.indexOf(`--${name}`); return i >= 0 ? (argv[i + 1]?.startsWith('--') ? true : argv[i + 1] ?? true) : fallback; }
function number(n) { return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(n || 0); }
function money(n) { return `$${Number(n || 0).toFixed(n < 1 ? 4 : 2)}`; }

const help = `
Agent Usage Dashboard — local analytics for Claude Code and Codex

Usage:
  agent-usage serve [--port 4141] [--host 127.0.0.1] [--open]
  agent-usage report [--provider claude|codex] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
  agent-usage export [--output usage.json] [--format json|csv]
  agent-usage doctor

Options:
  --claude-dir PATH   Override Claude config directory
  --codex-dir PATH    Override Codex home directory
  --pi-dir PATH       Override Pi session directory (Claude/Codex models only)
  --config PATH       JSON config with a "prices" object
  --refresh           Force a fresh scan (dashboard refreshes automatically)

Environment: CLAUDE_CONFIG_DIR, CODEX_HOME, PI_CODING_AGENT_SESSION_DIR, PORT
No transcript or prompt content is read into reports or sent over the network.
`;

async function options() {
  const configPath = arg('config'); const config = configPath ? loadConfig(resolve(configPath)) : {};
  const roots = defaultRoots();
  roots.claude = resolve(String(arg('claude-dir', config.claudeDir || roots.claude)));
  roots.codex = resolve(String(arg('codex-dir', config.codexDir || roots.codex)));
  roots.pi = resolve(String(arg('pi-dir', config.piDir || roots.pi)));
  return { roots, prices: config.prices || {}, config };
}
function filters() { return { provider: arg('provider'), project: arg('project'), from: arg('from'), to: arg('to') }; }

async function main() {
  if (['help', '--help', '-h'].includes(command)) { console.log(help); return; }
  const opts = await options();
  if (command === 'serve') {
    const app = await startServer({ ...opts, host: arg('host', opts.config.host || '127.0.0.1'), port: arg('port', process.env.PORT || opts.config.port || 4141), open: Boolean(arg('open', false)) });
    console.log(`\n  Agent Usage Dashboard is running at ${app.url}`);
    console.log(`  Claude: ${opts.roots.claude}\n  Codex:  ${opts.roots.codex}\n  Pi:     ${opts.roots.pi}\n  Press Ctrl+C to stop.\n`);
    return;
  }
  const data = await scanAll(opts); const report = aggregate(data, filters());
  if (command === 'doctor') {
    console.log('Agent Usage Dashboard diagnostics\n');
    console.log(`Node      ${process.version} (${process.platform}/${process.arch})`);
    console.log(`Claude    ${opts.roots.claude} — ${data.sessions.filter(x => x.provider === 'claude' && x.source !== 'pi').length} native sessions`);
    console.log(`Codex     ${opts.roots.codex} — ${data.sessions.filter(x => x.provider === 'codex' && x.source !== 'pi').length} native sessions`);
    console.log(`Pi        ${opts.roots.pi} — ${data.sessions.filter(x => x.source === 'pi').length} Claude/Codex sessions`);
    console.log(`Files     ${data.files.length} JSONL files discovered`); return;
  }
  if (command === 'report') {
    const t = report.totals;
    console.log(`\nUsage report  ${filters().from || 'all time'} → ${filters().to || 'today'}\n`);
    console.log(`Sessions       ${number(t.sessions)}\nMessages       ${number(t.messages)}\nTool calls     ${number(t.toolCalls)}\nInput tokens   ${number(t.input)}\nOutput tokens  ${number(t.output)}\nCache read     ${number(t.cacheRead)}\nEstimated cost ${money(t.cost)}\nActive days    ${t.activeDays}\n`);
    console.log('By provider'); for (const p of report.providers) console.log(`  ${p.name.padEnd(10)} ${String(p.sessions).padStart(5)} sessions  ${number(p.input + p.output).padStart(8)} tokens  ${money(p.cost).padStart(10)}`);
    return;
  }
  if (command === 'export') {
    const format = String(arg('format', 'json')); const output = resolve(String(arg('output', `agent-usage.${format}`)));
    if (format !== 'json') throw new Error('CLI export currently supports --format json; use /api/export.csv for CSV.');
    writeFileSync(output, JSON.stringify(report, null, 2)); console.log(`Wrote ${output}`); return;
  }
  throw new Error(`Unknown command: ${command}\n${help}`);
}
main().catch(e => { console.error(`Error: ${e.message}`); process.exitCode = 1; });
