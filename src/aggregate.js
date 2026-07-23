const numeric = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'cost', 'messages', 'userMessages', 'assistantMessages', 'toolCalls', 'durationMs'];

function blank() {
  return Object.fromEntries(numeric.map(k => [k, 0]));
}
function add(target, value) {
  for (const k of numeric) target[k] += Number(value[k] || 0);
  return target;
}
function dateKey(value) {
  const d = new Date(value);
  return Number.isNaN(+d) ? 'Unknown' : d.toISOString().slice(0, 10);
}
function grouped(sessions, key) {
  const map = new Map();
  for (const s of sessions) {
    const label = typeof key === 'function' ? key(s) : s[key] || 'Unknown';
    if (!map.has(label)) map.set(label, { name: label, ...blank(), sessions: 0 });
    add(map.get(label), s); map.get(label).sessions++;
  }
  return [...map.values()].sort((a, b) => b.cost - a.cost || (b.input + b.output) - (a.input + a.output));
}

function dailyFromEvents(sessions) {
  const map = new Map();
  for (const s of sessions) {
    // Sessions without token events still contribute message/session activity.
    const key = dateKey(s.startedAt);
    if (!map.has(key)) map.set(key, { date: key, ...blank(), sessions: 0 });
    const day = map.get(key); day.sessions++; day.messages += s.messages; day.toolCalls += s.toolCalls; day.durationMs += s.durationMs;
    for (const e of s.events || []) {
      const ek = dateKey(e.timestamp || s.startedAt);
      if (!map.has(ek)) map.set(ek, { date: ek, ...blank(), sessions: 0 });
      add(map.get(ek), e);
    }
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function modelGroups(sessions) {
  const rows = new Map();
  for (const s of sessions) for (const e of s.events || []) {
    const name = e.model || s.model || 'Unknown';
    if (!rows.has(name)) rows.set(name, { name, ...blank(), sessions: new Set(), provider: s.provider });
    add(rows.get(name), e); rows.get(name).sessions.add(s.id);
  }
  return [...rows.values()].map(x => ({ ...x, sessions: x.sessions.size })).sort((a, b) => b.cost - a.cost || b.output - a.output);
}

function streak(daily) {
  const dates = new Set(daily.filter(x => x.messages || x.input || x.output).map(x => x.date));
  let best = 0, current = 0, cursor = null;
  for (const key of [...dates].sort()) {
    const d = new Date(`${key}T00:00:00Z`);
    current = cursor && d - cursor === 86400000 ? current + 1 : 1;
    best = Math.max(best, current); cursor = d;
  }
  let ongoing = 0; cursor = new Date(); cursor.setUTCHours(0, 0, 0, 0);
  while (dates.has(cursor.toISOString().slice(0, 10))) { ongoing++; cursor = new Date(+cursor - 86400000); }
  return { current: ongoing, longest: best };
}

export function aggregate(data, filters = {}) {
  let sessions = data.sessions;
  if (filters.provider && filters.provider !== 'all') sessions = sessions.filter(s => s.provider === filters.provider);
  if (filters.project && filters.project !== 'all') sessions = sessions.filter(s => s.project === filters.project);
  if (filters.from) sessions = sessions.filter(s => dateKey(s.startedAt) >= filters.from);
  if (filters.to) sessions = sessions.filter(s => dateKey(s.startedAt) <= filters.to);
  const totals = { ...blank(), sessions: sessions.length };
  sessions.forEach(s => add(totals, s));
  totals.totalTokens = totals.input + totals.output + totals.cacheWrite;
  totals.processedTokens = totals.totalTokens + totals.cacheRead;
  totals.activeDays = new Set(sessions.map(s => dateKey(s.startedAt))).size;
  totals.avgCostPerSession = totals.sessions ? totals.cost / totals.sessions : 0;
  totals.avgTokensPerSession = totals.sessions ? totals.totalTokens / totals.sessions : 0;
  const daily = dailyFromEvents(sessions);
  const hours = Array(24).fill(0);
  sessions.forEach(s => { const d = new Date(s.startedAt); if (!Number.isNaN(+d)) hours[d.getHours()]++; });
  const latestLimits = sessions.filter(s => s.provider === 'codex' && s.rateLimits).sort((a,b) => String(b.endedAt).localeCompare(String(a.endedAt)))[0]?.rateLimits || null;
  return {
    generatedAt: data.generatedAt, filters, totals, daily,
    providers: grouped(sessions, 'provider'), projects: grouped(sessions, 'project'), models: modelGroups(sessions),
    hours, streak: streak(daily), rateLimits: latestLimits,
    sessions: sessions.map(({ events, file, ...s }) => ({ ...s, eventCount: events.length })),
    discovery: { claude: data.roots.claude, codex: data.roots.codex, pi: data.roots.pi, files: data.files.length }
  };
}
