/* The Crimson visit pipeline: fetches /api/data and draws the page. */
(() => {
  const REFRESH_MS = 2 * 60 * 1000;
  const state = { rows: null, params: { period: 'all', manager: '', source: '' }, updatedAt: null };
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const fmtInt = d3.format(',');
  const pct = (v) => (v == null || isNaN(v)) ? '–' : (v > 0 && v < 0.01 ? '<1%' : d3.format('.0%')(v));
  const pct1 = (v) => (v == null || isNaN(v)) ? '–' : d3.format('.1%')(v);
  const STATUS_COLOR = { Booked: 'var(--cx-accent)', Warm: 'var(--cx-a2)', Cold: 'var(--cx-a3)', Lost: 'var(--cx-lost)', 'No status': 'var(--cx-none)' };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let played = false;

  // ---------- dates and filtering ----------
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const filter = (rows, p) => {
    const t = today();
    let from = null, to = null;
    if (p.period === '7') from = addDays(t, -6);
    else if (p.period === '30') from = addDays(t, -29);
    else if (p.period === 'month') from = t.slice(0, 8) + '01';
    else if (p.period === 'lastmonth') { to = addDays(t.slice(0, 8) + '01', -1); from = to.slice(0, 8) + '01'; }
    return rows.filter((r) =>
      (!from || (r.date && r.date >= from)) && (!to || (r.date && r.date <= to)) &&
      (!p.manager || r.closingMgr === p.manager) && (!p.source || r.source === p.source));
  };
  const countBy = (rows, key, keep, skip) => {
    const m = new Map();
    rows.forEach((r) => { const k = r[key]; if (skip && skip.includes(k)) return; m.set(k, (m.get(k) || 0) + 1); });
    const total = rows.length || 1;
    let out = [...m].map(([label, n]) => ({ label, n, share: n / total })).sort((a, b) => b.n - a.n || String(a.label).localeCompare(b.label));
    if (keep && out.length > keep + 1) {
      const n = d3.sum(out.slice(keep), (r) => r.n);
      out = [...out.slice(0, keep), { label: 'Other', n, share: n / total }];
    }
    return out;
  };

  // ---------- calculations ----------
  const compute = (all, p) => {
    const rows = filter(all, p);
    const t = today(), week = addDays(t, 7);
    const n = (f) => rows.filter(f).length;
    const open = (r) => r.status === 'Warm' || r.status === 'Cold';
    const fresh = n((r) => r.visitGroup === 'Fresh');
    const booked = n((r) => r.status === 'Booked');
    const kpi = {
      visits: rows.length, fresh, revisits: n((r) => r.visitGroup === 'Revisit' || r.visitGroup === 'Revisit 2+'),
      booked, bookedPct: fresh ? booked / fresh : null,
      warm: n((r) => r.status === 'Warm'), nostatus: n((r) => r.status === 'No status'),
      overdue: n((r) => open(r) && r.nextAction && r.nextAction < t),
      dueWeek: n((r) => open(r) && r.nextAction && r.nextAction >= t && r.nextAction <= week)
    };

    const total = rows.length || 1;
    const sm = new Map(['Booked', 'Warm', 'Cold', 'Lost', 'No status'].map((s) => [s, 0]));
    rows.forEach((r) => sm.set(r.status, (sm.get(r.status) || 0) + 1));
    const byStatus = [...sm].map(([label, c]) => ({ label, n: c, share: c / total }));

    const wk = new Map();
    rows.filter((r) => r.date).forEach((r) => {
      const d = new Date(r.date + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      const k = d.toISOString().slice(0, 10);
      const o = wk.get(k) || { week: k, fresh: 0, revisit: 0, total: 0 };
      if (r.visitGroup === 'Fresh') o.fresh++; else o.revisit++;
      o.total++; wk.set(k, o);
    });
    const weekly = [...wk.values()].sort((a, b) => a.week.localeCompare(b.week));

    const lost = rows.filter((r) => r.status === 'Lost');
    const lm = new Map();
    lost.forEach((r) => {
      const parts = r.classification ? r.classification.split(/[,\/]| and /i).map((s) => s.trim()).filter(Boolean) : ['No reason given'];
      const seen = new Set();
      parts.forEach((part) => {
        const k = part.toLowerCase().replace(/\s+/g, ' ');
        if (seen.has(k)) return; seen.add(k);
        const o = lm.get(k) || { label: part.charAt(0).toUpperCase() + part.slice(1), n: 0 };
        o.n++; lm.set(k, o);
      });
    });
    let lostReasons = [...lm.values()].map((o) => ({ ...o, share: o.n / (lost.length || 1) })).sort((a, b) => b.n - a.n);
    if (lostReasons.length > 9) {
      const c = d3.sum(lostReasons.slice(8), (r) => r.n);
      lostReasons = [...lostReasons.slice(0, 8), { label: 'Other', n: c, share: c / (lost.length || 1) }];
    }

    const cpRows = rows.filter((r) => r.source === 'CP' && r.cpFirm);
    const cm = new Map();
    cpRows.forEach((r) => {
      const k = r.cpFirm.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const o = cm.get(k) || { n: 0, names: new Map() };
      o.n++; o.names.set(r.cpFirm, (o.names.get(r.cpFirm) || 0) + 1); cm.set(k, o);
    });
    const byCp = [...cm.values()].map((o) => ({ label: [...o.names].sort((a, b) => b[1] - a[1])[0][0], n: o.n, share: o.n / (cpRows.length || 1) }))
      .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, 10);

    const blank = (name) => ({ manager: name, visits: 0, fresh: 0, booked: 0, warm: 0, cold: 0, lost: 0, nostatus: 0, other: 0, overdue: 0 });
    const mm = new Map();
    rows.forEach((r) => {
      const o = mm.get(r.closingMgr) || blank(r.closingMgr);
      o.visits++;
      if (r.visitGroup === 'Fresh') o.fresh++;
      if (r.status === 'Booked') o.booked++; else if (r.status === 'Warm') o.warm++; else if (r.status === 'Cold') o.cold++;
      else if (r.status === 'Lost') o.lost++; else if (r.status === 'No status') o.nostatus++; else o.other++;
      if (open(r) && r.nextAction && r.nextAction < t) o.overdue++;
      mm.set(r.closingMgr, o);
    });
    const big = [...mm.values()].filter((o) => o.visits >= 5).sort((a, b) => b.visits - a.visits);
    const small = [...mm.values()].filter((o) => o.visits < 5);
    if (small.length) {
      const o = blank(`Others (${small.length})`);
      small.forEach((s) => Object.keys(o).forEach((k) => { if (k !== 'manager') o[k] += s[k]; }));
      big.push(o);
    }
    const byManager = big.map((o) => ({ ...o, bookedPct: o.fresh ? o.booked / o.fresh : null }));

    return {
      kpi, byStatus, weekly, byManager,
      rank: {
        by_cp: byCp,
        lost_reasons: lostReasons,
        by_source: countBy(rows, 'source', 3),
        by_type: countBy(rows, 'ibmObm', 3),
        by_config: countBy(rows, 'config', 4),
        by_budget: countBy(rows, 'budget', 4),
        by_sourcing: countBy(rows, 'sourcingMgr', 6, ['Not set'])
      }
    };
  };

  // ---------- tooltip ----------
  const makeTip = (host) => {
    const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; host.append(tip);
    return {
      show(ev, lines) {
        tip.replaceChildren(...lines.map((t, i) => { const d = document.createElement('div'); if (i) d.className = 'm'; d.textContent = t; return d; }));
        tip.hidden = false;
        const box = host.getBoundingClientRect();
        tip.style.left = `${Math.min(Math.max(0, ev.clientX - box.left + 12), host.clientWidth - tip.offsetWidth)}px`;
        tip.style.top = `${Math.max(0, ev.clientY - box.top - tip.offsetHeight - 10)}px`;
      },
      hide() { tip.hidden = true; }
    };
  };

  // ---------- drawing ----------
  const drawKpis = (k) => {
    $$('[data-kpi]').forEach((el) => {
      const f = el.dataset.kpi;
      el.textContent = /Pct$/.test(f) ? pct1(k[f]) : (k[f] == null ? '—' : fmtInt(k[f]));
    });
    const words = { all: 'logged so far', month: 'this month', lastmonth: 'last month', '30': 'in the last 30 days', '7': 'in the last 7 days' };
    let s = words[state.params.period];
    if (state.params.manager) s += ` for ${state.params.manager}`;
    if (state.params.source) s += ` from ${state.params.source}`;
    $('#period-words').textContent = s;
  };

  const drawStatus = (rows) => {
    const el = $('#stack');
    el.replaceChildren();
    const tip = makeTip(el);
    rows.filter((r) => r.n > 0).forEach((r) => {
      const i = document.createElement('i');
      i.style.flex = `${r.n} 1 0`;
      i.style.background = STATUS_COLOR[r.label] || 'var(--cx-lost)';
      i.addEventListener('pointermove', (ev) => tip.show(ev, [r.label, `${fmtInt(r.n)} visits · ${pct(r.share)}`]));
      i.addEventListener('pointerleave', () => tip.hide());
      el.append(i);
    });
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Status of all visits: ' + rows.map((r) => `${r.label} ${r.n}`).join(', '));
    $$('[data-status]').forEach((s) => {
      const row = rows.find((r) => r.label === s.dataset.status);
      s.textContent = !row ? '—' : s.dataset.f === 'share' ? pct(row.share) : fmtInt(row.n);
    });
  };

  const drawManagers = (rows) => {
    const tb = $('#mgr-rows');
    const td = (text, cls) => { const c = document.createElement('td'); c.textContent = text; if (cls) c.className = cls; return c; };
    if (!rows.length) {
      const tr = document.createElement('tr'); const c = td('No visits for these filters.', 'empty'); c.colSpan = 9; tr.append(c);
      tb.replaceChildren(tr); return;
    }
    tb.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      if (/^Others/.test(r.manager)) tr.className = 'others';
      const mix = document.createElement('td'); mix.className = 'mix';
      const bar = document.createElement('div'); bar.className = 'mbar';
      [['Booked', r.booked], ['Warm', r.warm], ['Cold', r.cold], ['Lost', r.lost], ['No status', r.nostatus], ['Other', r.other]].forEach(([k, n]) => {
        if (!n) return;
        const i = document.createElement('i'); i.style.flex = `${n} 1 0`; i.style.background = STATUS_COLOR[k] || 'var(--cx-lost)'; i.title = `${k}: ${n}`;
        bar.append(i);
      });
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', `Booked ${r.booked}, warm ${r.warm}, cold ${r.cold}, lost ${r.lost}, no status ${r.nostatus}`);
      mix.append(bar);
      tr.append(td(r.manager), td(fmtInt(r.visits)), mix,
        td(fmtInt(r.booked), r.booked ? '' : 'dim'), td(pct(r.bookedPct), r.booked ? '' : 'dim'),
        td(fmtInt(r.warm), r.warm ? '' : 'dim'), td(fmtInt(r.lost), r.lost ? '' : 'dim'),
        td(fmtInt(r.nostatus), r.nostatus ? '' : 'dim'), td(fmtInt(r.overdue), r.overdue ? 'hot' : 'dim'));
      return tr;
    }));
  };

  const drawRanks = (ranks) => {
    $$('[data-rank]').forEach((ol) => {
      const data = ranks[ol.dataset.rank] || [];
      if (!data.length) {
        const li = document.createElement('li'); li.className = 'empty'; li.textContent = ol.dataset.empty || 'Nothing for these filters.';
        ol.replaceChildren(li); return;
      }
      const max = d3.max(data, (r) => r.n) || 1;
      ol.replaceChildren(...data.map((r, i) => {
        const li = document.createElement('li');
        if (r.label === 'Other') li.className = 'other';
        const rk = document.createElement('span'); rk.className = 'r'; rk.textContent = r.label === 'Other' ? '' : String(i + 1).padStart(2, '0');
        const t = document.createElement('span'); t.className = 't'; t.textContent = r.label; t.title = r.label;
        const v = document.createElement('span'); v.className = 'v'; v.textContent = fmtInt(r.n);
        const small = document.createElement('small'); small.textContent = pct(r.share); v.append(small);
        const b = document.createElement('div'); b.className = 'b';
        const bi = document.createElement('i'); bi.style.width = `${(r.n / max) * 100}%`; b.append(bi);
        li.append(rk, t, v, b);
        return li;
      }));
    });
  };

  const drawWeekly = (rows) => {
    const el = $('#weekly-chart');
    el.replaceChildren();
    if (!rows.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'No visits for these filters.'; el.append(p); return; }
    const W = Math.max(280, el.clientWidth), H = 260;
    const m = { top: 22, right: 8, bottom: 24, left: 30 };
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', `Visits per week over ${rows.length} weeks, peaking at ${d3.max(rows, (r) => r.total)}`);
    const x = d3.scaleBand().domain(rows.map((r) => r.week)).range([m.left, W - m.right]).paddingInner(rows.length > 30 ? 0.18 : 0.3);
    const y = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.total) || 1]).nice().range([H - m.bottom, m.top]);
    svg.append('g').attr('transform', `translate(${m.left},0)`)
      .call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.left - m.right)).tickFormat(d3.format('d')))
      .call((g) => { g.select('.domain').remove(); g.selectAll('line').style('stroke', 'var(--grid)'); g.selectAll('text').attr('x', -6); });
    const fmtM = d3.utcFormat('%b'), fmtD = d3.utcFormat('%-d %b');
    const months = rows.map((r) => r.week).filter((w, i, a) => i === 0 || w.slice(0, 7) !== a[i - 1].slice(0, 7));
    const every = Math.max(1, Math.ceil(months.length / Math.max(1, Math.floor((W - m.left) / 46))));
    svg.append('g').attr('transform', `translate(0,${H - m.bottom})`)
      .call(d3.axisBottom(x).tickValues(months.filter((w, i) => i % every === 0)).tickFormat((w) => fmtM(new Date(w + 'T00:00:00Z'))).tickSize(0).tickPadding(8))
      .call((g) => g.select('.domain').style('stroke', 'var(--axis)'));
    const put = (sel, y0, y1) => sel.attr('x', (r) => x(r.week)).attr('width', x.bandwidth())
      .attr('y', (r) => y(y1(r))).attr('height', (r) => Math.max(0, y(y0(r)) - y(y1(r))));
    const g = svg.append('g');
    const fresh = g.selectAll('rect.f').data(rows).join('rect').attr('class', 'f').style('fill', 'var(--cx-accent)');
    const rev = g.selectAll('rect.r').data(rows).join('rect').attr('class', 'r').style('fill', 'var(--cx-a3)');
    if (!played && !reduced) {
      put(fresh, () => 0, () => 0); put(rev, () => 0, () => 0);
      put(fresh.transition().duration(600).ease(d3.easeCubicOut), () => 0, (r) => r.fresh);
      put(rev.transition().duration(600).ease(d3.easeCubicOut), (r) => r.fresh, (r) => r.total);
    } else {
      put(fresh, () => 0, (r) => r.fresh); put(rev, (r) => r.fresh, (r) => r.total);
    }
    played = true;
    if (rows.length >= 4) {
      const avg = rows.map((r, i) => ({ week: r.week, v: d3.mean(rows.slice(Math.max(0, i - 3), i + 1), (q) => q.total) })).slice(3);
      svg.append('path').datum(avg).attr('fill', 'none').style('stroke', 'var(--ink)').attr('stroke-width', 1.5)
        .attr('d', d3.line().x((p) => x(p.week) + x.bandwidth() / 2).y((p) => y(p.v)));
    }
    const peak = rows.reduce((a, b) => (b.total > a.total ? b : a), rows[0]);
    const ann = svg.append('text').attr('class', 'ann').attr('y', y(peak.total) - 8).text(`Peak · ${peak.total} in week of ${fmtD(new Date(peak.week + 'T00:00:00Z'))}`);
    const aw = ann.node().getComputedTextLength();
    ann.attr('x', Math.min(Math.max(m.left, x(peak.week) + x.bandwidth() / 2 - aw / 2), W - m.right - aw));
    const tip = makeTip(el);
    svg.append('g').selectAll('rect').data(rows).join('rect')
      .attr('x', (r) => x(r.week) - (x.step() - x.bandwidth()) / 2).attr('width', x.step())
      .attr('y', m.top).attr('height', H - m.top - m.bottom).style('fill', 'transparent')
      .on('pointermove', (ev, r) => tip.show(ev, [`Week of ${fmtD(new Date(r.week + 'T00:00:00Z'))}`, `${r.total} visits · ${r.fresh} fresh · ${r.revisit} revisits`]))
      .on('pointerleave', () => tip.hide());
  };

  const fillSelect = (sel, key, allLabel, param) => {
    const counts = new Map();
    state.rows.forEach((r) => counts.set(r[key], (counts.get(r[key]) || 0) + 1));
    const vals = [...counts].filter(([, n]) => n >= 3).map(([v]) => v).sort((a, b) => a.localeCompare(b));
    sel.replaceChildren(new Option(allLabel, ''), ...vals.map((v) => new Option(v, v)));
    sel.value = state.params[param] || '';
  };

  const render = () => {
    if (!state.rows) return;
    const c = compute(state.rows, state.params);
    drawKpis(c.kpi);
    drawStatus(c.byStatus);
    drawWeekly(c.weekly);
    drawManagers(c.byManager);
    drawRanks(c.rank);
    $$('[data-period]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === state.params.period)));
  };

  // ---------- data ----------
  const load = async () => {
    document.body.classList.add('loading');
    try {
      const res = await fetch('/api/data', { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      state.rows = body.rows;
      state.updatedAt = new Date(body.updatedAt);
      fillSelect($('#f-manager'), 'closingMgr', 'All managers', 'manager');
      fillSelect($('#f-source'), 'source', 'All sources', 'source');
      $('#banner').hidden = true;
      $('#stamp').textContent = `Updated ${d3.timeFormat('%-d %b, %H:%M')(state.updatedAt)}`;
      render();
    } catch (err) {
      const b = $('#banner');
      b.textContent = `Couldn’t load the sheet: ${err.message}`;
      b.hidden = false;
    } finally {
      document.body.classList.remove('loading');
    }
  };

  // ---------- controls ----------
  $$('[data-period]').forEach((b) => b.addEventListener('click', () => { state.params.period = b.dataset.period; render(); }));
  $('#f-manager').addEventListener('change', (e) => { state.params.manager = e.target.value; render(); });
  $('#f-source').addEventListener('change', (e) => { state.params.source = e.target.value; render(); });
  $('#f-reset').addEventListener('click', () => {
    state.params = { period: 'all', manager: '', source: '' };
    $('#f-manager').value = ''; $('#f-source').value = '';
    render();
  });
  $('#f-refresh').addEventListener('click', load);
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => drawWeekly(compute(state.rows || [], state.params).weekly), 150); });
  setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.updatedAt && Date.now() - state.updatedAt > REFRESH_MS) load(); });
  load();
})();
