const $ = id => document.getElementById(id);
const state = { report: null, loading: false };
const demoMode = new URLSearchParams(location.search).has('demo');
const compact = n => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
const integer = n => new Intl.NumberFormat('en').format(Math.round(n || 0));
const money = n => `$${Number(n || 0).toLocaleString('en', { minimumFractionDigits: n < 1 ? 3 : 2, maximumFractionDigits: n < 1 ? 4 : 2 })}`;
const escape = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' })[c]);
const duration = ms => ms >= 3600000 ? `${(ms / 3600000).toFixed(1)}h` : ms >= 60000 ? `${Math.round(ms / 60000)}m` : `${Math.round(ms / 1000)}s`;
const date = value => { const d = new Date(value); return Number.isNaN(+d) ? '—' : d.toLocaleString([], { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' }); };
function params(refresh = false) {
  const p = new URLSearchParams();
  for (const id of ['provider','project','from','to']) { const v = $(id).value; if (v && v !== 'all') p.set(id, v); }
  if (refresh) p.set('refresh', '1'); return p;
}
async function load(refresh = false) {
  if (state.loading) return; state.loading = true; $('refresh').classList.add('spinning'); $('error').classList.add('hidden');
  try {
    const response = await fetch(demoMode ? '/demo.json' : `/api/usage?${params(refresh)}`); if (!response.ok) throw new Error(`Server returned ${response.status}`);
    state.report = await response.json(); render(state.report);
  } catch (e) { $('error').textContent = `Could not load usage: ${e.message}`; $('error').classList.remove('hidden'); }
  finally { state.loading = false; $('refresh').classList.remove('spinning'); }
}
function setProjects(rows) {
  const select = $('project'), selected = select.value;
  if (select.options.length > 1 && selected !== 'all') return;
  select.innerHTML = '<option value="all">All projects</option>' + rows.map(p => `<option value="${escape(p.name)}">${escape(p.name)}</option>`).join('');
  if ([...select.options].some(o => o.value === selected)) select.value = selected;
}
function lineChart(daily) {
  if (!daily.length) return '<div class="empty">No activity in this period</div>';
  let rows = daily;
  if (rows.length > 60) { const step = Math.ceil(rows.length / 60); rows = rows.filter((_, i) => i % step === 0 || i === daily.length - 1); }
  const w = 760, h = 205, pad = { l:42, r:8, t:10, b:25 };
  const max = Math.max(1, ...rows.flatMap(d => [d.input, d.output, d.cacheRead]));
  const x = i => pad.l + i * (w-pad.l-pad.r) / Math.max(1, rows.length-1);
  const y = v => pad.t + (h-pad.t-pad.b) * (1-v/max);
  const points = key => rows.map((d,i) => `${x(i).toFixed(1)},${y(d[key] || 0).toFixed(1)}`).join(' ');
  const area = `${pad.l},${h-pad.b} ${points('input')} ${x(rows.length-1)},${h-pad.b}`;
  const grid = [0,.25,.5,.75,1].map(v => `<line class="gridline" x1="${pad.l}" y1="${y(max*v)}" x2="${w-pad.r}" y2="${y(max*v)}"/><text x="0" y="${y(max*v)+3}">${compact(max*v)}</text>`).join('');
  const labels = rows.filter((_,i) => i===0 || i===rows.length-1 || i===Math.floor(rows.length/2)).map((d,i,a) => { const idx=rows.indexOf(d); return `<text text-anchor="${i===0?'start':i===a.length-1?'end':'middle'}" x="${x(idx)}" y="${h-4}">${escape(d.date.slice(5))}</text>`; }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Daily token activity"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a78bfa" stop-opacity=".2"/><stop offset="1" stop-color="#a78bfa" stop-opacity="0"/></linearGradient></defs>${grid}<polygon class="area" points="${area}"/><polyline class="line-cache" points="${points('cacheRead')}"/><polyline class="line-input" points="${points('input')}"/><polyline class="line-output" points="${points('output')}"/>${labels}</svg>`;
}
function providerDonut(rows) {
  const basis = rows.reduce((n,r) => n + (r.cost || r.input+r.output), 0) || 1; let cursor = 0;
  const colors = { claude:'var(--claude)', codex:'var(--codex)' };
  const segments = rows.map(r => { const start=cursor; cursor += (r.cost || r.input+r.output)/basis*100; return `${colors[r.name] || 'var(--accent)'} ${start}% ${cursor}%`; });
  return `<div class="donut" style="background:conic-gradient(${segments.join(',') || 'var(--line) 0 100%'})"><div class="donut-center"><b>${money(state.report.totals.cost)}</b><small>estimated</small></div></div><div class="provider-list">${rows.map(r => `<div><span class="dot ${escape(r.name)}"></span><span>${escape(r.name === 'claude' ? 'Claude Code' : 'Codex')}</span><b>${basis ? Math.round((r.cost || r.input+r.output)/basis*100) : 0}%</b><small>· ${r.sessions}</small></div>`).join('')}</div>`;
}
function renderLimits(limits) {
  if (!limits?.primary) { $('limits').classList.add('hidden'); return; }
  const row = (name,x) => x ? `<article class="limit"><div class="limit-top"><span>${name} · ${x.window_minutes >= 10080 ? 'weekly' : `${Math.round(x.window_minutes/60)} hour`} window</span><b>${Number(x.used_percent || 0).toFixed(0)}% used</b></div><div class="progress"><i style="width:${Math.min(100,x.used_percent || 0)}%"></i></div><div class="muted" style="font-size:8px;margin-top:7px">Resets ${x.resets_at ? date(x.resets_at*1000) : '—'}</div></article>` : '';
  $('limits').innerHTML = row('Codex primary limit', limits.primary) + row('Codex secondary limit', limits.secondary); $('limits').classList.remove('hidden');
}
function renderSessions(rows) {
  const q = $('search').value.toLowerCase(); const filtered = rows.filter(s => `${s.project} ${s.model} ${s.provider}`.toLowerCase().includes(q)).slice(0,100);
  $('sessionRows').innerHTML = filtered.map(s => `<tr><td><span class="provider-pill ${escape(s.provider)}">${escape(s.provider)}</span></td><td>${escape(s.project)}</td><td class="muted">${escape(s.model)}</td><td class="muted">${date(s.startedAt)}</td><td>${integer(s.messages)}</td><td>${compact(s.input+s.output)}</td><td class="muted">${duration(s.durationMs)}</td><td>${money(s.cost)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No matching sessions</td></tr>';
}
function render(r) {
  const t=r.totals; $('totalTokens').textContent=compact(t.totalTokens); $('processedTokens').textContent=`${compact(t.processedTokens)} processed with cache`;
  $('cost').textContent=money(t.cost); $('sessionCount').textContent=integer(t.sessions); $('avgSession').textContent=`${compact(t.avgTokensPerSession)} avg tokens`;
  $('tools').textContent=compact(t.toolCalls); $('messages').textContent=`${compact(t.messages)} messages`; $('subtitle').textContent=`${t.activeDays} active days · updated ${new Date(r.generatedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}`;
  $('claudeStatus').textContent=`${r.providers.find(x=>x.name==='claude')?.sessions || 0} sessions`; $('codexStatus').textContent=`${r.providers.find(x=>x.name==='codex')?.sessions || 0} sessions`; $('scanned').textContent=`${r.discovery.files} files scanned`;
  setProjects(r.projects); $('chart').innerHTML=lineChart(r.daily); $('donut').innerHTML=providerDonut(r.providers); renderLimits(r.rateLimits);
  $('modelRows').innerHTML=r.models.slice(0,12).map(m=>`<tr><td>${escape(m.name)}<div class="muted">${escape(m.provider)}</div></td><td>${compact(m.input+m.output)}</td><td class="muted">${compact(m.cacheRead+m.cacheWrite)}</td><td>${money(m.cost)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No model usage found</td></tr>';
  const max=Math.max(1,...r.projects.map(p=>p.input+p.output)); $('projectRows').innerHTML=r.projects.slice(0,8).map(p=>`<div><div class="rank-top"><b>${escape(p.name)}</b><span>${compact(p.input+p.output)} · ${money(p.cost)}</span></div><div class="bar"><i style="width:${(p.input+p.output)/max*100}%"></i></div></div>`).join('') || '<div class="muted">No projects found</div>';
  const hourMax=Math.max(1,...r.hours); $('hours').innerHTML=r.hours.map((v,i)=>`<i class="hour" style="height:${Math.max(3,v/hourMax*100)}%" data-tip="${i}:00 · ${v} sessions"></i>`).join('')+'<div class="hour-labels" style="position:absolute"></div>'; $('hours').insertAdjacentHTML('afterend','');
  $('streak').textContent=`🔥 ${r.streak.current} day streak`;
  $('keyStats').innerHTML=`<div><span>Input tokens</span><b>${compact(t.input)}</b></div><div><span>Output tokens</span><b>${compact(t.output)}</b></div><div><span>Cache read</span><b>${compact(t.cacheRead)}</b></div><div><span>Reasoning tokens</span><b>${compact(t.reasoning)}</b></div><div><span>Active time</span><b>${duration(t.durationMs)}</b></div><div><span>Longest streak</span><b>${r.streak.longest} days</b></div>`;
  renderSessions(r.sessions); $('export').href=`/api/export.csv?${params()}`;
}
for (const id of ['provider','project','from','to']) $(id).addEventListener('change',()=>load());
$('clear').onclick=()=>{ for(const id of ['provider','project','from','to']) $(id).value=id==='provider'||id==='project'?'all':''; load(); };
$('refresh').onclick=()=>load(true); $('search').addEventListener('input',()=>state.report&&renderSessions(state.report.sessions));
$('theme').onclick=()=>{ document.documentElement.classList.toggle('light'); localStorage.setItem('theme',document.documentElement.classList.contains('light')?'light':'dark'); };
if(localStorage.getItem('theme')==='light') document.documentElement.classList.add('light');
document.querySelector('.mobile-menu')?.addEventListener('click',()=>document.querySelector('aside').classList.toggle('open')); document.querySelectorAll('nav a').forEach(a=>a.onclick=()=>document.querySelector('aside').classList.remove('open'));
let liveTimer; if(!demoMode)new EventSource('/api/events').addEventListener('refresh',()=>{ clearTimeout(liveTimer); liveTimer=setTimeout(()=>load(),500); });
load();
