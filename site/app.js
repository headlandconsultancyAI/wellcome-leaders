(function(){
const D = JSON.parse(document.getElementById('data').textContent);
const P = Object.fromEntries(D.people.map(p => [p.key, p]));
const ORDER = D.people.map(p => p.key);
const AS_OF = new Date(D.asOf);
const fmtN = n => n.toLocaleString('en-GB');
const fmtDate = s => new Date(s.length > 10 ? s : s + 'T12:00:00Z').toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'});
const monthLbl = m => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-GB', {month:'short'}) + (m.endsWith('-01') || m === D.months[0] ? ' ' + m.slice(0,4) : '');
const first = k => P[k].name.split(' ')[0];
const fmtRate = r => r == null ? '–' : (r >= 10 ? r.toFixed(1) : r.toFixed(2)) + '%';
const median = a => { if (!a.length) return 0; const s = [...a].sort((x,y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m-1] + s[m]) / 2); };
function el(tag, attrs, ...kids){
  const e = document.createElement(tag);
  for (const [k,v] of Object.entries(attrs || {})) {
    if (v == null) continue;
    if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) e.append(k);
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs){ const e = document.createElementNS(NS, tag); for (const [k,v] of Object.entries(attrs||{})) e.setAttribute(k, v); return e; }
function tipFor(container){
  const t = el('div',{class:'tip', role:'tooltip'}); container.append(t);
  return {
    show(kids, x, y){ t.replaceChildren(...kids); t.style.opacity = 1;
      t.style.left = Math.min(Math.max(0, x + 14), container.clientWidth - t.offsetWidth) + 'px'; t.style.top = (y + 14) + 'px'; },
    hide(){ t.style.opacity = 0; }
  };
}

// ---------- Periods ----------
const PERIODS = [{id:'7', label:'7 days', days:7}, {id:'30', label:'30 days', days:30}, {id:'90', label:'90 days', days:90}, {id:'all', label:'All', days:null}];
let period = '30';
const cutoff = () => { const p = PERIODS.find(x => x.id === period); return p.days ? new Date(AS_OF.getTime() - p.days * 864e5) : null; };
const inWindow = at => { const c = cutoff(); return !c || new Date(at) >= c; };
const periodWords = () => period === 'all' ? 'over the past 12 months' : `in the last ${PERIODS.find(x => x.id === period).label}`;

// ---------- Static bits ----------
document.getElementById('barMeta').textContent = `Refreshed ${fmtDate(D.asOf)} · next refresh ${fmtDate(D.nextRefresh)}`;
const seg = document.getElementById('filter');
PERIODS.forEach(p => {
  const b = el('button',{type:'button', role:'radio', 'aria-checked': String(p.id === period), 'data-id': p.id, text:p.label});
  b.addEventListener('click', () => setPeriod(p.id));
  b.addEventListener('keydown', e => {
    const i = PERIODS.findIndex(x => x.id === period);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = PERIODS[(i + (e.key === 'ArrowRight' ? 1 : PERIODS.length - 1)) % PERIODS.length]; setPeriod(n.id); seg.querySelector(`[data-id="${n.id}"]`).focus(); }
  });
  seg.append(b);
});
function setPeriod(id){
  period = id;
  seg.querySelectorAll('button').forEach(b => { const on = b.dataset.id === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  render();
}

// ---------- Stats per person for the window ----------
function stats(){
  const posts = D.allPosts.filter(p => inWindow(p.at));
  const reps = D.reposts.filter(r => inWindow(r.at));
  const per = Object.fromEntries(ORDER.map(k => {
    const ps = posts.filter(p => p.person === k), es = ps.map(p => p.total);
    const byFormat = Object.fromEntries(D.formats.map(f => { const fs = ps.filter(p => p.format === f).map(p => p.total); return [f, {n: fs.length, avg: fs.length ? Math.round(fs.reduce((a,b) => a + b, 0) / fs.length) : null}]; }));
    const w = ps.filter(p => p.wellcome), o = ps.filter(p => !p.wellcome);
    const avgOf = L => L.length ? Math.round(L.reduce((a,p) => a + p.total, 0) / L.length) : null;
    return [k, {posts: ps, n: ps.length, reposts: reps.filter(r => r.person === k).length,
      total: es.reduce((a,b) => a + b, 0), avg: es.length ? Math.round(es.reduce((a,b) => a + b, 0) / es.length) : 0, median: median(es),
      reactions: ps.reduce((a,p) => a + p.reactions, 0), comments: ps.reduce((a,p) => a + p.comments, 0), shares: ps.reduce((a,p) => a + p.shares, 0),
      byFormat, wellcomePosts: w.length, wellcomeAvg: avgOf(w), otherAvg: avgOf(o),
      followers: P[k].followers, rate: es.length ? es.reduce((a,b) => a + b, 0) / es.length / P[k].followers * 100 : null}];
  }));
  return {posts, reps, per};
}

// ---------- Render ----------
function render(){
  const S = stats(), c = cutoff();
  document.getElementById('frange').textContent = c
    ? `${fmtDate(c.toISOString())} to ${fmtDate(D.asOf)}`
    : `${fmtDate(D.windowStart)} to ${fmtDate(D.asOf)}`;
  renderPosts(S); renderPeople(S); renderAvg(S); renderRate(S); renderFormats(S); renderTable(S); shadeTrend(); renderComments();
}

function postCard(sp, tag, why){
  const p = P[sp.person];
  let vis;
  const v = sp.visual || {kind:'none'};
  if (v.kind === 'image') {
    vis = el('a',{class:'vis', href:sp.url, target:'_blank', rel:'noopener', 'aria-label':'Open the post on LinkedIn'});
    const img = el('img',{src:v.src, alt:'Image from ' + p.name + "'s post", loading:'lazy', referrerpolicy:'no-referrer'});
    img.addEventListener('error', () => { vis.classList.add('fallback'); vis.replaceChildren(el('span',{text:'Image no longer available. Open the post on LinkedIn.'})); });
    vis.append(img);
    if (v.more > 0) vis.append(el('span',{class:'more',text:'+' + v.more + ' more'}));
  } else if (v.kind === 'video') {
    const g = s('svg',{width:20, height:20, viewBox:'0 0 20 20'}); g.append(s('path',{d:'M6 3 L17 10 L6 17 Z', fill:'#f5f6ee'}));
    vis = el('a',{class:'vis video', href:sp.url, target:'_blank', rel:'noopener'}, el('span',{class:'play'}, g), el('span',{text:'Video post. Watch on LinkedIn'}));
  } else if (v.kind === 'link') {
    vis = el('a',{class:'vis link', href:sp.url, target:'_blank', rel:'noopener'}, el('span',{class:'lk',text:'Shared link'}), el('span',{class:'lt',text:v.title || 'Shared article'}));
  } else vis = el('a',{class:'vis link', href:sp.url, target:'_blank', rel:'noopener'}, el('span',{class:'lk',text:'Text post'}));
  return el('article',{class:'post'},
    vis,
    el('div',{class:'pmeta'}, el('span',{class:'dot', style:'background:' + p.color}), el('strong',{text:p.name}), el('span',{text:'· ' + fmtDate(sp.at) + ' · ' + sp.format})),
    el('div',{class:'tag',text:tag}),
    el('div',{class:'nums'}, el('span',null, el('b',{text:fmtN(sp.total)}), ' engagements'), el('span',null, el('b',{text:fmtN(sp.reactions)}), ' reactions'), el('span',null, el('b',{text:sp.comments}), sp.comments === 1 ? ' comment' : ' comments'), el('span',null, el('b',{text:sp.shares}), sp.shares === 1 ? ' share' : ' shares')),
    el('p',{class:'excerpt',text:sp.text || '(No text: image-only post)'}),
    why ? el('p',{class:'why',text:why}) : null,
    el('a',{class:'more-link', href:sp.url, target:'_blank', rel:'noopener', text:'View on LinkedIn ⟶'}));
}

function renderPosts(S){
  const grid = document.getElementById('postGrid'), intro = document.getElementById('postIntro');
  intro.textContent = `The top two posts for each person ${periodWords()}, ranked by engagement, plus the most shared post if it isn't already here. Anyone who didn't post in this period is left out.`;
  const picked = [], ids = new Set();
  ORDER.forEach(k => {
    [...S.per[k].posts].sort((a,b) => b.total - a.total).slice(0,2).forEach((sp, i) => {
      picked.push({sp, tag: i === 0 ? `${first(k)}'s top post` : 'Second highest'}); ids.add(sp.id);
    });
  });
  const shared = [...S.posts].sort((a,b) => b.shares - a.shares)[0];
  if (shared && shared.shares > 0) {
    const hit = picked.find(x => x.sp.id === shared.id);
    if (hit) hit.tag += ' · most shared'; else picked.push({sp: shared, tag: 'Most shared post'});
  }
  const cards = picked.map(({sp, tag}) => {
    const avg = P[sp.person].avg, k = sp.person, ratio = avg ? sp.total / avg : 0;
    const why = !avg ? null : ratio >= 1.15 ? `${ratio.toFixed(1)} times ${first(k)}'s average for the past 12 months (${avg}).`
      : ratio <= 0.85 ? `Below ${first(k)}'s average for the past 12 months (${avg}).` : `About ${first(k)}'s average for the past 12 months (${avg}).`;
    return postCard(sp, tag, why);
  });
  grid.replaceChildren(...(cards.length ? cards : [el('div',{class:'empty',text:'No original posts in this period.'})]));
}

function renderPeople(S){
  document.getElementById('people').replaceChildren(...D.people.map(p => {
    const q = S.per[p.key];
    const head = [el('div',{class:'pname'}, el('a',{href:p.profile, target:'_blank', rel:'noopener', style:'text-decoration:none', text:p.name})), el('div',{class:'prole',text:p.role})];
    if (!q.n) return el('div',{class:'pcard none', style:'--c:' + p.color}, ...head,
      el('div',{class:'pavg'}, '0', el('small',{text:'no original posts in this period'})),
      el('div',{class:'pgrid'}, el('div',null, el('span',{text:'Followers'}), el('strong',{text:fmtN(q.followers)}))),
      el('div',{class:'pwell',text: q.reposts ? `${q.reposts} repost${q.reposts === 1 ? '' : 's'} in this period.` : 'No reposts either.'}));
    const well = q.otherAvg == null ? (q.n === 1 ? 'The one post mentions Wellcome.' : `All ${q.n} posts mention Wellcome.`) :
      q.wellcomeAvg == null ? (q.n === 1 ? "The one post doesn't mention Wellcome." : `None of the ${q.n} posts mention Wellcome.`) :
      `${q.wellcomePosts} of ${q.n} posts mention Wellcome. They average ${q.wellcomeAvg} vs ${q.otherAvg} for the rest.`;
    return el('div',{class:'pcard', style:'--c:' + p.color}, ...head,
      el('div',{class:'pavg'}, fmtN(q.avg), el('small',{text:'average engagement per post'})),
      el('div',{class:'pgrid'},
        ...[['Engagement rate',fmtRate(q.rate)],['Followers',fmtN(q.followers)],['Posts',q.n],['Total engagement',fmtN(q.total)],['Median per post',q.median],['Reposts',q.reposts],['Comments',fmtN(q.comments)],['Shares',fmtN(q.shares)]]
          .map(([l,v]) => el('div',null, el('span',{text:l}), el('strong',{text:String(v)})))),
      el('div',{class:'pwell',text:well}));
  }));
}

const avgTip = tipFor(document.getElementById('avgChart'));
function renderAvg(S){
  const box = document.getElementById('avgChart'), body = document.getElementById('avgBody');
  const rows = D.people.map(p => ({...p, q:S.per[p.key]})).sort((a,b) => b.q.avg - a.q.avg);
  const active = rows.filter(r => r.q.n);
  document.getElementById('avgTitle').textContent = !active.length ? 'No original posts in this period'
    : active.length === 1 ? `Only ${first(active[0].key)} posted original content ${periodWords()}`
    : `${first(active[0].key)} gets the most engagement per post ${periodWords()}`;
  document.getElementById('avgSub').textContent = 'Average engagement per original post (reactions, comments and shares)';
  const W = 560, rowH = 52, left = 150, right = 90, top = 4, H = top + rows.length * rowH;
  const max = Math.max(100, Math.ceil(Math.max(0, ...rows.map(r => r.q.avg)) / 100) * 100);
  const step = max > 600 ? 200 : 100;
  const svg = s('svg',{viewBox:`0 0 ${W} ${H + 24}`, width:'100%', role:'img', 'aria-label':'Bar chart of average engagement per post'});
  const x = v => left + (W - left - right) * v / max;
  for (let g = 0; g <= max; g += step) {
    svg.append(s('line',{x1:x(g), x2:x(g), y1:top, y2:H, stroke:'#d2d6d0', 'stroke-width':1}));
    const t = s('text',{x:x(g), y:H + 18, 'text-anchor':'middle', 'font-size':12, fill:'#445254'}); t.textContent = g; svg.append(t);
  }
  rows.forEach((r,i) => {
    const y = top + i * rowH + 12, h = 26;
    const lab = s('text',{x:left - 12, y:y + h/2 + 5, 'text-anchor':'end', 'font-size':14, fill:'#223438', 'font-weight':600}); lab.textContent = r.name.replace('John-Arne Røttingen','John-Arne R.'); svg.append(lab);
    const w = x(r.q.avg) - left;
    if (w > 4) svg.append(s('path',{d:`M${left},${y} h${w-4} a4,4 0 0 1 4,4 v${h-8} a4,4 0 0 1 -4,4 h${-(w-4)} z`, fill:r.color}));
    const v = s('text',{x:x(r.q.avg) + 8, y:y + h/2 + 5, 'font-size':14, fill: r.q.n ? '#223438' : '#657373', 'font-weight': r.q.n ? 600 : 400}); v.textContent = r.q.n ? r.q.avg : 'no posts'; svg.append(v);
    const hit = s('rect',{x:0, y:y - 10, width:W, height:h + 20, fill:'transparent'});
    hit.addEventListener('mousemove', e => { const b = box.getBoundingClientRect();
      avgTip.show([el('b',{text:r.name}), el('div',{text: r.q.n ? `Average ${r.q.avg} · median ${r.q.median}` : 'No original posts'}), el('div',{text:`${r.q.n} post${r.q.n === 1 ? '' : 's'} · ${fmtN(r.q.total)} total`})], e.clientX - b.left, e.clientY - b.top); });
    hit.addEventListener('mouseleave', () => avgTip.hide());
    svg.append(hit);
  });
  const note = active.length && active.every(r => r.q.median < r.q.avg) && active.some(r => r.q.n > 2)
    ? 'Medians are lower than averages: a few big posts pull the averages up.' : 'Hover a bar for the median and post count.';
  body.replaceChildren(svg, el('p',{class:'note',text:note}));
}

const rateTip = tipFor(document.getElementById('rateChart'));
function renderRate(S){
  const box = document.getElementById('rateChart'), body = document.getElementById('rateBody');
  const rows = D.people.map(p => ({...p, q:S.per[p.key]})).sort((a,b) => (b.q.rate ?? -1) - (a.q.rate ?? -1));
  const active = rows.filter(r => r.q.n);
  document.getElementById('rateTitle').textContent = !active.length ? 'No original posts in this period'
    : active.length === 1 ? `${first(active[0].key)}'s engagement rate ${periodWords()}: ${fmtRate(active[0].q.rate)}`
    : `${first(active[0].key)} has the highest engagement rate ${periodWords()}`;
  document.getElementById('rateSub').textContent = `Average engagement per post as a share of followers (follower counts as of ${fmtDate(D.asOf)})`;
  const W = 560, rowH = 52, left = 150, right = 90, top = 4, H = top + rows.length * rowH;
  const mxv = Math.max(0, ...active.map(r => r.q.rate));
  const step = mxv > 4 ? 1 : 0.5, max = Math.max(step, Math.ceil(mxv / step) * step);
  const svg = s('svg',{viewBox:`0 0 ${W} ${H + 24}`, width:'100%', role:'img', 'aria-label':'Bar chart of engagement rate per post'});
  const x = v => left + (W - left - right) * v / max;
  for (let g = 0; g <= max + 1e-9; g += step) {
    svg.append(s('line',{x1:x(g), x2:x(g), y1:top, y2:H, stroke:'#d2d6d0', 'stroke-width':1}));
    const t = s('text',{x:x(g), y:H + 18, 'text-anchor':'middle', 'font-size':12, fill:'#445254'}); t.textContent = (step < 1 ? g.toFixed(1) : g) + '%'; svg.append(t);
  }
  rows.forEach((r,i) => {
    const y = top + i * rowH + 12, h = 26, v = r.q.rate ?? 0;
    const lab = s('text',{x:left - 12, y:y + h/2 + 5, 'text-anchor':'end', 'font-size':14, fill:'#223438', 'font-weight':600}); lab.textContent = r.name.replace('John-Arne Røttingen','John-Arne R.'); svg.append(lab);
    const w = x(v) - left;
    if (w > 4) svg.append(s('path',{d:`M${left},${y} h${w-4} a4,4 0 0 1 4,4 v${h-8} a4,4 0 0 1 -4,4 h${-(w-4)} z`, fill:r.color}));
    const t = s('text',{x:x(v) + 8, y:y + h/2 + 5, 'font-size':14, fill: r.q.n ? '#223438' : '#657373', 'font-weight': r.q.n ? 600 : 400}); t.textContent = r.q.n ? fmtRate(r.q.rate) : 'no posts'; svg.append(t);
    const hit = s('rect',{x:0, y:y - 10, width:W, height:h + 20, fill:'transparent'});
    hit.addEventListener('mousemove', e => { const b = box.getBoundingClientRect();
      rateTip.show([el('b',{text:r.name}), el('div',{text:`${fmtN(r.q.followers)} followers`}), el('div',{text: r.q.n ? `Average ${r.q.avg} per post = ${fmtRate(r.q.rate)}` : 'No original posts'})], e.clientX - b.left, e.clientY - b.top); });
    hit.addEventListener('mouseleave', () => rateTip.hide());
    svg.append(hit);
  });
  body.replaceChildren(svg, el('p',{class:'note',text:'Smaller audiences often engage at higher rates, so read this alongside the totals.'}));
}

function renderFormats(S){
  const ramp = ['#e9f5f4','#c3d8d7','#8da8a7','#547876','#2a5250'];
  const cells = ORDER.flatMap(k => Object.values(S.per[k].byFormat).filter(v => v.n).map(v => v.avg));
  const mx = Math.max(1, ...cells);
  const both = ORDER.filter(k => S.per[k].byFormat.Image.n && S.per[k].byFormat.Link.n);
  const imgWins = both.filter(k => S.per[k].byFormat.Image.avg > S.per[k].byFormat.Link.avg);
  document.getElementById('fmtTitle').textContent = !cells.length ? 'No original posts in this period'
    : both.length >= 2 && imgWins.length === both.length ? (both.length === 4 ? 'Posts with images beat link posts for all four' : 'Posts with images beat link posts for everyone who used both')
    : 'How each format performed';
  document.getElementById('fmtSub').textContent = 'Average engagement per post by format (number of posts in brackets)';
  const t = el('table',{class:'fmt'});
  t.append(el('thead',null, el('tr',null, el('th',{text:'Format'}), ...ORDER.map(k => el('th',{class:'p'}, el('span',{class:'dot', style:`background:${P[k].color};margin-right:6px;vertical-align:middle`}), first(k))))));
  const tb = el('tbody');
  D.formats.forEach(f => {
    if (!ORDER.some(k => S.per[k].byFormat[f].n)) return;
    tb.append(el('tr',null, el('td',{class:'f',text:f}), ...ORDER.map(k => {
      const c = S.per[k].byFormat[f];
      if (!c.n) return el('td',{style:'background:#fafbf7;color:#657373',text:'none'});
      const i = Math.min(ramp.length - 1, Math.floor(c.avg / mx * ramp.length));
      return el('td',{style:`background:${ramp[i]};color:${i >= 3 ? '#f5f6ee' : '#223438'}`, title:`${P[k].name}: ${c.n} ${f.toLowerCase()} post${c.n === 1 ? '' : 's'} averaging ${c.avg}`}, String(c.avg), el('small',{text:`(${c.n})`}));
    })));
  });
  t.append(tb);
  document.getElementById('fmtBody').replaceChildren(cells.length ? t : el('p',{class:'note',text:'Nothing to show for this period.'}),
    el('p',{class:'note',text:'Image covers single and multi-image posts. Counts of 1 to 4 posts are indicative only.'}));
}

function renderTable(S){
  const t = el('table',{class:'data'});
  const cols = [['Exec', q => q.name],['Original posts', q => q.n],['Reposts', q => q.reposts],['Reactions', q => q.reactions],['Comments', q => q.comments],['Shares', q => q.shares],['Total engagement', q => q.total],['Average per post', q => q.avg],['Median per post', q => q.median],['Followers', q => q.followers],['Engagement rate', q => fmtRate(q.rate)],['Posts mentioning Wellcome', q => q.wellcomePosts]];
  t.append(el('caption',{style:'text-align:left;font-size:13px;color:#445254;padding-bottom:8px',text:'Figures for the selected period'}));
  t.append(el('thead',null, el('tr',null, ...cols.map(([h]) => el('th',{text:h})))));
  const tb = el('tbody'); D.people.forEach(p => { const q = {...S.per[p.key], name:p.name}; tb.append(el('tr',null, ...cols.map(([,f]) => { const v = f(q); return el('td',{text: typeof v === 'number' ? fmtN(v) : v}); }))); });
  t.append(tb); document.getElementById('dataTable').replaceChildren(t);
}

// ---------- Trend chart (full year, window shaded) ----------
let shadeRect, trendX;
(function(){
  const box = document.getElementById('trendChart');
  const active = D.people.map(p => ({p, m: p.monthlyPosts.filter(v => v > 0).length})).sort((a,b) => b.m - a.m);
  document.getElementById('trendTitle').textContent = active[0].m
    ? `${first(active[0].p.key)} posted in ${active[0].m} of the ${D.months.length} months shown, the most regular of the four`
    : 'No posts in the last 12 months';
  box.append(el('div',{class:'legend'}, ...D.people.map(p => el('span',null, el('i',{style:'background:'+p.color}), p.name))));
  const W = 1100, H = 300, L = 48, R = 16, Tp = 12, B = 32, n = D.months.length;
  const max = Math.ceil(Math.max(...D.people.flatMap(p => p.monthly)) / 500) * 500;
  const x = i => L + (W - L - R) * i / (n - 1), y = v => Tp + (H - Tp - B) * (1 - v / max);
  trendX = {x, L, R, W, Tp, B, H, n};
  const svg = s('svg',{viewBox:`0 0 ${W} ${H}`, width:'100%', role:'img', 'aria-label':'Line chart of monthly engagement for each executive'});
  shadeRect = s('rect',{y:Tp, height:H - Tp - B, fill:'#edebfa', opacity:0}); svg.append(shadeRect);
  for (let g = 0; g <= max; g += 500) {
    svg.append(s('line',{x1:L, x2:W - R, y1:y(g), y2:y(g), stroke:'#d2d6d0', 'stroke-width':1}));
    const t = s('text',{x:L - 8, y:y(g) + 4, 'text-anchor':'end', 'font-size':12, fill:'#445254'}); t.textContent = fmtN(g); svg.append(t);
  }
  D.months.forEach((m,i) => { const t = s('text',{x:x(i), y:H - 10, 'text-anchor':'middle', 'font-size':12, fill:'#445254'}); t.textContent = monthLbl(m); svg.append(t); });
  D.people.forEach(p => svg.append(s('path',{d:p.monthly.map((v,i) => (i ? 'L' : 'M') + x(i) + ',' + y(v)).join(''), fill:'none', stroke:p.color, 'stroke-width':2, 'stroke-linejoin':'round'})));
  const cross = s('line',{y1:Tp, y2:H - B, stroke:'#223438', 'stroke-width':1, opacity:0}); svg.append(cross);
  const dots = D.people.map(p => { const c = s('circle',{r:5, fill:p.color, stroke:'#fff', 'stroke-width':2, opacity:0}); svg.append(c); return c; });
  const tip = tipFor(box);
  const hit = s('rect',{x:L, y:Tp, width:W - L - R, height:H - Tp - B, fill:'transparent'}); svg.append(hit);
  hit.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round((sx - L) / (W - L - R) * (n - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('opacity', .4);
    D.people.forEach((p,k) => { dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(p.monthly[i])); dots[k].setAttribute('opacity', 1); });
    const lbl = new Date(D.months[i] + '-01T12:00:00Z').toLocaleDateString('en-GB',{month:'long', year:'numeric'});
    const b = box.getBoundingClientRect();
    tip.show([el('b',{text:lbl}), ...[...D.people].sort((a,b2) => b2.monthly[i] - a.monthly[i]).map(p =>
      el('div',{class:'row'}, el('span',null, el('i',{style:'background:'+p.color}), first(p.key)), el('span',{text:`${fmtN(p.monthly[i])} (${p.monthlyPosts[i]} post${p.monthlyPosts[i] === 1 ? '' : 's'})`})))], e.clientX - b.left, e.clientY - b.top);
  });
  hit.addEventListener('mouseleave', () => { tip.hide(); cross.setAttribute('opacity', 0); dots.forEach(d => d.setAttribute('opacity', 0)); });
  box.append(svg);
})();
function shadeTrend(){
  const c = cutoff();
  if (!c) { shadeRect.setAttribute('opacity', 0); return; }
  // month index as a fraction: months[0] is Dec 2025
  const y0 = +D.months[0].slice(0,4), m0 = +D.months[0].slice(5,7) - 1;
  const frac = d => (d.getUTCFullYear() - y0) * 12 + d.getUTCMonth() - m0 + (d.getUTCDate() - 1) / 31;
  const {x, n} = trendX;
  const {L, R, W} = trendX, step = x(1) - x(0);
  const a = Math.max(0, Math.floor(frac(c))), b = n - 1;
  const xa = Math.max(L, x(a) - step / 2), xb = Math.min(W - R, x(b) + step / 2);
  shadeRect.setAttribute('x', xa); shadeRect.setAttribute('width', Math.max(2, xb - xa)); shadeRect.setAttribute('opacity', 1);
}

// ---------- Comments (picked automatically, follow the filter) ----------
function renderComments(){
  const wrap = document.getElementById('commentGroups');
  const inWin = D.comments.filter(c => inWindow(c.postAt));
  const pick = (list, n) => { const out = [], names = new Set(), perPost = {};
    for (const c of list) { if (out.length >= n) break; if (names.has(c.name) || (perPost[c.postId] || 0) >= 2) continue;
      names.add(c.name); perPost[c.postId] = (perPost[c.postId] || 0) + 1; out.push(c); }
    return out; };
  const senior = pick(inWin.filter(c => c.senior), 4);
  const used = new Set(senior.map(c => c.url));
  const thoughtful = pick(inWin.filter(c => !used.has(c.url) && c.text.length >= 160), 4);
  document.getElementById('commentIntro').textContent = inWin.length
    ? `Picked automatically from comments on posts published ${periodWords()}: senior figures first, then the most substantial replies. One-word congratulations, links on their own and repeated promotional comments are left out.`
    : `No comments worth highlighting on posts published ${periodWords()}.`;
  const groups = [
    {title:'Senior voices', note:'Comments from people whose LinkedIn headline shows a senior role, such as a chief executive, director, minister or professor.', items:senior},
    {title:'Most substantial replies', note:'The longest, most considered responses not already shown above.', items:thoughtful},
  ].filter(g => g.items.length);
  wrap.replaceChildren(...groups.map(g => {
    const grid = el('div',{class:'comments'});
    g.items.forEach(c => {
      const p = P[c.person];
      grid.append(el('div',{class:'cmt'},
        el('blockquote',{text:'“' + c.text + '”'}),
        el('div',{class:'cwho',text:c.name}),
        el('div',{class:'chead',text:c.headline}),
        el('div',{class:'cctx'}, el('span',{class:'dot', style:'background:' + p.color}), el('span',{text:`On ${first(c.person)}'s ${c.onRepost ? 'repost' : 'post'} from ${fmtDate(c.postAt)}: “${c.postStart}”`})),
        el('a',{href:c.url, target:'_blank', rel:'noopener', text:'View comment ⟶'})));
    });
    return el('div',{class:'cgroup'}, el('h3',{text:g.title}), el('p',{text:g.note}), grid);
  }));
}

setPeriod(period);
})();
