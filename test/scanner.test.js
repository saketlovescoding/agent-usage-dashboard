import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scanAll, scanPi, findJsonl } from '../src/scanner.js';
import { aggregate } from '../src/aggregate.js';

function line(x) { return JSON.stringify(x); }
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'agent-usage-'));
  const claude = join(root, '.claude'), codex = join(root, '.codex');
  mkdirSync(join(claude, 'projects', '-tmp-my-app'), { recursive: true });
  mkdirSync(join(codex, 'sessions', '2025', '01', '02'), { recursive: true });
  writeFileSync(join(claude, 'projects', '-tmp-my-app', 'claude-session.jsonl'), [
    line({ type:'user', timestamp:'2025-01-02T10:00:00Z', cwd:'/tmp/my-app', message:{ role:'user', content:'private' } }),
    '{corrupt partial record',
    line({ type:'assistant', timestamp:'2025-01-02T10:01:00Z', cwd:'/tmp/my-app', message:{ model:'claude-sonnet-4-5', content:[{type:'tool_use'}], usage:{ input_tokens:100, output_tokens:20, cache_read_input_tokens:50, cache_creation_input_tokens:10 } } })
  ].join('\n'));
  writeFileSync(join(codex, 'sessions', '2025', '01', '02', 'rollout-test.jsonl'), [
    line({ type:'session_meta', timestamp:'2025-01-02T11:00:00Z', payload:{ id:'codex-session', cwd:'/tmp/other-app', timestamp:'2025-01-02T11:00:00Z' } }),
    line({ type:'turn_context', timestamp:'2025-01-02T11:00:01Z', payload:{ model:'gpt-5-codex', cwd:'/tmp/other-app' } }),
    line({ type:'event_msg', timestamp:'2025-01-02T11:00:02Z', payload:{ type:'user_message', message:'private' } }),
    line({ type:'response_item', timestamp:'2025-01-02T11:00:03Z', payload:{ type:'function_call' } }),
    line({ type:'event_msg', timestamp:'2025-01-02T11:00:04Z', payload:{ type:'token_count', info:{ total_token_usage:{ input_tokens:100, cached_input_tokens:20, output_tokens:10, reasoning_output_tokens:4 } } } }),
    line({ type:'event_msg', timestamp:'2025-01-02T11:00:05Z', payload:{ type:'token_count', info:{ total_token_usage:{ input_tokens:100, cached_input_tokens:20, output_tokens:10, reasoning_output_tokens:4 } } } }),
    line({ type:'event_msg', timestamp:'2025-01-02T11:01:00Z', payload:{ type:'token_count', info:{ total_token_usage:{ input_tokens:160, cached_input_tokens:30, output_tokens:25, reasoning_output_tokens:8 } } } })
  ].join('\n'));
  return { root, claude, codex };
}

test('discovers JSONL recursively and parses both providers', async t => {
  const f = fixture(); t.after(() => rmSync(f.root, { recursive:true, force:true }));
  assert.equal(findJsonl(f.codex).length, 1);
  const data = await scanAll({ roots:{ claude:f.claude, codex:f.codex }, prices:{} });
  assert.equal(data.sessions.length, 2);
  const claude = data.sessions.find(s => s.provider === 'claude');
  assert.deepEqual({ input:claude.input, output:claude.output, cache:claude.cacheRead, tools:claude.toolCalls, project:claude.project }, { input:100, output:20, cache:50, tools:1, project:'my-app' });
  const codex = data.sessions.find(s => s.provider === 'codex');
  assert.deepEqual({ input:codex.input, output:codex.output, cache:codex.cacheRead, reasoning:codex.reasoning, tools:codex.toolCalls }, { input:160, output:25, cache:30, reasoning:8, tools:1 });
  assert.equal(codex.events.length, 2, 'unchanged cumulative events are deduplicated');
});

test('parses Pi sessions using their underlying Claude or Codex provider', async t => {
  const root = mkdtempSync(join(tmpdir(), 'agent-usage-pi-')); t.after(() => rmSync(root, { recursive:true, force:true }));
  mkdirSync(join(root, '--tmp-app--'), { recursive:true });
  writeFileSync(join(root, '--tmp-app--', 'session.jsonl'), [
    line({ type:'session', version:3, id:'pi-session', timestamp:'2025-01-03T09:00:00Z', cwd:'/tmp/pi-app' }),
    line({ type:'model_change', id:'1', parentId:null, timestamp:'2025-01-03T09:00:01Z', provider:'openai-codex', modelId:'gpt-5-codex' }),
    line({ type:'message', id:'2', parentId:'1', timestamp:'2025-01-03T09:00:02Z', message:{ role:'user', content:'private' } }),
    line({ type:'message', id:'3', parentId:'2', timestamp:'2025-01-03T09:00:03Z', message:{ role:'assistant', provider:'openai-codex', model:'gpt-5-codex', content:[{type:'toolCall'}], usage:{ input:200, output:30, cacheRead:50, cacheWrite:0, reasoning:7, cost:{ total:0.123 } } } })
  ].join('\n'));
  const result = await scanPi(root);
  assert.equal(result.sessions.length, 1);
  assert.deepEqual({ provider:result.sessions[0].provider, source:result.sessions[0].source, project:result.sessions[0].project, input:result.sessions[0].input, cost:result.sessions[0].cost, tools:result.sessions[0].toolCalls }, { provider:'codex', source:'pi', project:'pi-app', input:200, cost:0.123, tools:1 });
});

test('aggregation filters and creates breakdowns', async t => {
  const f = fixture(); t.after(() => rmSync(f.root, { recursive:true, force:true }));
  const data = await scanAll({ roots:{ claude:f.claude, codex:f.codex }, prices:{} });
  const all = aggregate(data);
  assert.equal(all.totals.sessions, 2); assert.equal(all.totals.input, 260); assert.equal(all.daily.length, 1);
  const onlyClaude = aggregate(data, { provider:'claude' });
  assert.equal(onlyClaude.totals.sessions, 1); assert.equal(onlyClaude.models[0].name, 'claude-sonnet-4-5');
  assert.equal(aggregate(data, { from:'2025-02-01' }).totals.sessions, 0);
});
