import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { basename, dirname, join, normalize, resolve, sep } from 'node:path';
import { homedir, platform } from 'node:os';
import { estimateCost } from './pricing.js';

export function defaultRoots(env = process.env) {
  const home = env.HOME || env.USERPROFILE || homedir();
  const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
  return {
    claude: resolve(env.CLAUDE_CONFIG_DIR || (platform() === 'win32' ? join(home, '.claude') : join(home, '.claude'))),
    codex: resolve(env.CODEX_HOME || (platform() === 'win32' ? join(home, '.codex') : join(home, '.codex'))),
    pi: resolve(env.PI_CODING_AGENT_SESSION_DIR || join(home, '.pi', 'agent', 'sessions')),
    appData
  };
}

export function findJsonl(root, maxDepth = 8) {
  if (!root || !existsSync(root)) return [];
  const out = [];
  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory() && !['node_modules', '.git', 'file-history', 'plugins'].includes(e.name)) walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
    }
  }
  walk(root, 0);
  return out;
}

async function readJsonLines(file, visitor) {
  const input = createReadStream(file, { encoding: 'utf8' });
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try { visitor(JSON.parse(line)); } catch { /* tolerate partial/corrupt records */ }
  }
}

function projectName(cwd, fallback = 'Unknown') {
  if (!cwd) return fallback;
  const clean = normalize(cwd).replace(/[\\/]$/, '');
  return basename(clean) || clean || fallback;
}

function contentToolCalls(content) {
  return Array.isArray(content) ? content.filter(x => ['tool_use', 'function_call', 'toolCall'].includes(x?.type)).length : 0;
}

export async function scanClaude(root, customPrices = {}) {
  const base = join(root, 'projects');
  const files = findJsonl(base);
  const sessions = [];
  for (const file of files) {
    const session = { provider: 'claude', id: basename(file, '.jsonl'), file, project: projectName(dirname(file)), cwd: '', model: 'unknown', startedAt: '', endedAt: '', messages: 0, userMessages: 0, assistantMessages: 0, toolCalls: 0, durationMs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0, events: [] };
    await readJsonLines(file, d => {
      const ts = d.timestamp || d.message?.timestamp;
      if (ts) { session.startedAt ||= ts; session.endedAt = ts; }
      if (d.cwd) { session.cwd ||= d.cwd; session.project = projectName(d.cwd); }
      if (d.type === 'user') { session.messages++; session.userMessages++; }
      if (d.type !== 'assistant' || !d.message) return;
      session.messages++; session.assistantMessages++;
      const model = d.message.model || session.model;
      session.model = model;
      session.toolCalls += contentToolCalls(d.message.content);
      const u = d.message.usage || {};
      const usage = {
        input: Number(u.input_tokens || 0), output: Number(u.output_tokens || 0),
        cacheRead: Number(u.cache_read_input_tokens || 0), cacheWrite: Number(u.cache_creation_input_tokens || 0), reasoning: 0
      };
      session.input += usage.input; session.output += usage.output; session.cacheRead += usage.cacheRead; session.cacheWrite += usage.cacheWrite;
      const cost = estimateCost(usage, model, customPrices); session.cost += cost;
      session.events.push({ timestamp: ts || session.startedAt, model, ...usage, cost });
    });
    if (session.startedAt || session.messages) {
      session.durationMs = Math.max(0, new Date(session.endedAt) - new Date(session.startedAt));
      sessions.push(session);
    }
  }
  return { sessions, files };
}

function delta(current, previous) {
  const value = Number(current || 0), before = Number(previous || 0);
  return value >= before ? value - before : value;
}

export async function scanCodex(root, customPrices = {}) {
  const base = join(root, 'sessions');
  const files = findJsonl(base);
  const sessions = [];
  for (const file of files) {
    const session = { provider: 'codex', id: basename(file, '.jsonl').replace(/^rollout-[^-]+-[^-]+-/, ''), file, project: projectName(dirname(file)), cwd: '', model: 'unknown', startedAt: '', endedAt: '', messages: 0, userMessages: 0, assistantMessages: 0, toolCalls: 0, durationMs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0, events: [], rateLimits: null };
    let previous = {}, currentModel = 'unknown';
    await readJsonLines(file, d => {
      const p = d.payload || {}, ts = d.timestamp || p.timestamp;
      if (ts) { session.startedAt ||= ts; session.endedAt = ts; }
      if (d.type === 'session_meta') {
        session.id = p.id || p.session_id || session.id;
        session.cwd = p.cwd || session.cwd; session.project = projectName(session.cwd, session.project);
        session.startedAt = p.timestamp || session.startedAt;
      } else if (d.type === 'turn_context') {
        currentModel = p.model || currentModel; session.model = currentModel;
        if (p.cwd) { session.cwd = p.cwd; session.project = projectName(p.cwd); }
      } else if (d.type === 'event_msg' && p.type === 'user_message') {
        session.messages++; session.userMessages++;
      } else if (d.type === 'event_msg' && p.type === 'agent_message') {
        session.messages++; session.assistantMessages++;
      } else if (d.type === 'response_item' && ['function_call', 'custom_tool_call', 'web_search_call'].includes(p.type)) {
        session.toolCalls++;
      } else if (d.type === 'event_msg' && p.type === 'task_complete' && p.duration_ms) {
        session.durationMs += Number(p.duration_ms);
      } else if (d.type === 'event_msg' && p.type === 'token_count' && p.info?.total_token_usage) {
        const total = p.info.total_token_usage;
        const usage = {
          input: delta(total.input_tokens, previous.input_tokens), output: delta(total.output_tokens, previous.output_tokens),
          cacheRead: delta(total.cached_input_tokens, previous.cached_input_tokens), cacheWrite: 0,
          reasoning: delta(total.reasoning_output_tokens, previous.reasoning_output_tokens)
        };
        // Codex reports cached input as a subset of input. Expose both, but avoid charging it twice.
        const billable = { ...usage, input: Math.max(0, usage.input - usage.cacheRead) };
        const cost = estimateCost(billable, currentModel, customPrices);
        session.input += usage.input; session.output += usage.output; session.cacheRead += usage.cacheRead; session.reasoning += usage.reasoning; session.cost += cost;
        if (Object.values(usage).some(Number)) session.events.push({ timestamp: ts || session.startedAt, model: currentModel, ...usage, cost });
        previous = { ...total }; session.rateLimits = p.rate_limits || session.rateLimits;
      }
    });
    if (!session.durationMs && session.startedAt && session.endedAt) session.durationMs = Math.max(0, new Date(session.endedAt) - new Date(session.startedAt));
    if (session.startedAt || session.messages) sessions.push(session);
  }
  return { sessions, files };
}

function piProvider(provider = '', model = '') {
  if (/anthropic|claude/i.test(`${provider} ${model}`)) return 'claude';
  if (/openai|codex|gpt-|^o\d/i.test(`${provider} ${model}`)) return 'codex';
  return null;
}

export async function scanPi(root, customPrices = {}) {
  const files = findJsonl(root);
  const sessions = [];
  for (const file of files) {
    let header = { id: basename(file, '.jsonl'), cwd: '', timestamp: '' };
    let currentProvider = null, currentModel = 'unknown';
    const groups = new Map();
    const get = provider => {
      if (!groups.has(provider)) groups.set(provider, { provider, source: 'pi', id: `${header.id}:${provider}`, file, project: projectName(header.cwd, projectName(dirname(file))), cwd: header.cwd, model: currentModel, startedAt: header.timestamp, endedAt: header.timestamp, messages: 0, userMessages: 0, assistantMessages: 0, toolCalls: 0, durationMs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0, events: [], rateLimits: null });
      return groups.get(provider);
    };
    await readJsonLines(file, d => {
      if (d.type === 'session') { header = { ...header, ...d }; return; }
      if (d.type === 'model_change') {
        currentModel = d.modelId || currentModel; currentProvider = piProvider(d.provider, currentModel) || currentProvider;
        return;
      }
      const m = d.type === 'message' ? d.message : null;
      if (m?.role === 'assistant') {
        currentProvider = piProvider(m.provider, m.model) || currentProvider;
        currentModel = m.model || currentModel;
      }
      const provider = currentProvider || piProvider('', currentModel);
      if (!provider) return;
      const session = get(provider), ts = d.timestamp || (m?.timestamp ? new Date(m.timestamp).toISOString() : '');
      session.startedAt ||= ts; if (ts) session.endedAt = ts;
      session.model = currentModel; session.cwd = header.cwd; session.project = projectName(header.cwd, session.project);
      if (m?.role === 'user') { session.messages++; session.userMessages++; }
      if (m?.role === 'assistant') { session.messages++; session.assistantMessages++; session.toolCalls += contentToolCalls(m.content); }
      const raw = m?.usage || ((d.type === 'compaction' || d.type === 'branch_summary') ? d.usage : null);
      if (!raw) return;
      const usage = { input: Number(raw.input || 0), output: Number(raw.output || 0), cacheRead: Number(raw.cacheRead || 0), cacheWrite: Number(raw.cacheWrite || 0), reasoning: Number(raw.reasoning || 0) };
      const cost = Number(raw.cost?.total ?? estimateCost(usage, currentModel, customPrices));
      session.input += usage.input; session.output += usage.output; session.cacheRead += usage.cacheRead; session.cacheWrite += usage.cacheWrite; session.reasoning += usage.reasoning; session.cost += cost;
      session.events.push({ timestamp: ts || session.startedAt, model: currentModel, ...usage, cost });
    });
    for (const session of groups.values()) {
      session.durationMs = session.startedAt && session.endedAt ? Math.max(0, new Date(session.endedAt) - new Date(session.startedAt)) : 0;
      sessions.push(session);
    }
  }
  return { sessions, files };
}

export function loadConfig(path) {
  if (!path || !existsSync(path)) return {};
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new Error(`Invalid config ${path}: ${e.message}`); }
}

export async function scanAll(options = {}) {
  const roots = options.roots || defaultRoots();
  const [claude, codex, pi] = await Promise.all([
    scanClaude(roots.claude, options.prices), scanCodex(roots.codex, options.prices), scanPi(roots.pi, options.prices)
  ]);
  return { generatedAt: new Date().toISOString(), roots, sessions: [...claude.sessions, ...codex.sessions, ...pi.sessions].sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))), files: [...claude.files, ...codex.files, ...pi.files] };
}
