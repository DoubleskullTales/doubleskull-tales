// Doubleskull Tales: Season 6 prediction game (/predictions/).
// Fixtures, results and season questions live in /polls/s6.json. Calls live in the Cloudflare Worker (worker.js, version 3).
// To enter a result, add to the match: "score": "2-1", "played": "2027-01-12T18:30" (or only the date, Vienna time).
// Decided without a game: "forfeit": true. Season questions: "result": ["team-id"] (several ids if teams are tied).
(function () {
  const API = 'https://tippspiel.spring-violet-cdfb.workers.dev';
  const DATA = '/polls/s6.json';

  /* ---------- scoring (also used by the tests) ---------- */
  // "2027-01-12T18:30" or "2027-01-12" in Vienna time -> ms. A bare date means the start of that day.
  function viennaMs(s) {
    const utc = Date.parse((s.length === 10 ? s + 'T00:00' : s.slice(0, 16)) + ':00Z');
    const offset = (ms) => {
      const p = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; });
      return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - ms;
    };
    return utc - offset(utc - offset(utc));
  }
  const isDone = (m) => !!(m.score || m.forfeit);
  function outcome(m) {
    if (m.forfeit || !m.score) return null;
    const [h, a] = m.score.split('-').map(Number);
    return h > a ? 'h' : h < a ? 'a' : 'd';
  }
  // Season calls count if they are in before the first game of matchday 2.
  function seasonCutoff(d) {
    const md2 = d.matchdays.find((x) => x.n === 2);
    const t = (md2 ? md2.matches : []).filter((m) => m.played).map((m) => viennaMs(m.played));
    return t.length ? Math.min(...t) : Infinity;
  }
  function standings(d, votes) {
    const rows = {};
    const row = (v) => (rows[v.key] = rows[v.key] || { key: v.key, name: v.name, points: 0, right: 0, counted: 0, late: 0, season: 0, md: {} });
    d.matchdays.forEach((md) => (votes['md' + md.n] || []).forEach((v) => {
      const r = row(v); const at = Date.parse(v.at);
      r.md[md.n] = 0;
      md.matches.forEach((m) => {
        const res = outcome(m); const pick = v.answers[m.id];
        if (!res || !pick) return;
        if (m.played && at >= viennaMs(m.played)) { r.late++; return; }
        r.counted++;
        if (pick === res) { r.right++; r.points++; r.md[md.n]++; }
      });
    }));
    const cut = seasonCutoff(d);
    (votes.season || []).forEach((v) => {
      const r = row(v);
      if (Date.parse(v.at) >= cut) return;
      d.season.forEach((q) => { if (q.result && q.result.includes(v.answers[q.id])) { r.points += q.points; r.season += q.points; } });
    });
    const list = Object.values(rows).sort((a, b) => b.points - a.points || b.right - a.right || a.name.localeCompare(b.name));
    list.forEach((r, i) => { const p = list[i - 1]; r.rank = p && p.points === r.points && p.right === r.right ? p.rank : i + 1; });
    return list;
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { viennaMs, outcome, seasonCutoff, standings }; return; }

  /* ---------- page ---------- */
  const root = document.getElementById('predictions');
  if (!root) return;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
  const GUEST = '__guest';
  let d, live, team, state = { who: '', guest: '', tab: '' }, drafts = {}, sent = {};

  const coachName = () => (state.who === GUEST ? state.guest.replace(/\s+/g, ' ').trim() : state.who);
  const myKey = () => coachName().normalize('NFKC').toLowerCase();
  const votesOf = (poll) => live.votes[poll] || [];
  const mine = (poll) => coachName() && votesOf(poll).find((v) => v.key === myKey());
  // Picks stay hidden on the server until the game is played. Right after sending we can still show our own.
  const pickOf = (poll, vote, id) => vote.answers[id] || (sent[poll] === vote.key && drafts[poll] ? drafts[poll][id] : undefined);
  const hasFixtures = (md) => md.matches.length > 0;
  const hasOpen = (md) => md.matches.some((m) => !isDone(m));

  function tabs() {
    return [{ id: 'season', label: 'Season calls' }]
      .concat(d.matchdays.map((m) => ({ id: 'md' + m.n, label: 'Matchday ' + m.n, off: !hasFixtures(m) })))
      .concat([{ id: 'table', label: 'The table' }]);
  }
  function defaultTab() {
    const h = location.hash.slice(1);
    if (tabs().some((t) => t.id === h && !t.off)) return h;
    const open = d.matchdays.filter((m) => hasFixtures(m) && hasOpen(m));
    const now = open.find((m) => m.matches.filter(isDone).length * 2 < m.matches.length) || open[0];
    return now ? 'md' + now.n : 'table';
  }
  function go(id) { state.tab = id; history.replaceState(null, '', '#' + id); draw(); const n = document.getElementById('pg-tabs'); if (n) n.scrollIntoView({ block: 'start' }); }

  function drawWho() {
    const box = el('div', 'pg-who');
    const lab = el('label', 'pg-who-label', 'Who is calling?'); lab.htmlFor = 'pg-coach';
    const sel = el('select'); sel.id = 'pg-coach';
    sel.append(new Option('Pick your coach name', ''));
    d.divisions.forEach((dv) => {
      const g = el('optgroup'); g.label = dv.name;
      d.teams.filter((t) => t.div === dv.id).sort((a, b) => a.coach.localeCompare(b.coach)).forEach((t) => g.append(new Option(t.coach, t.coach)));
      sel.append(g);
    });
    sel.append(new Option("I'm not in the league", GUEST));
    sel.value = state.who;
    sel.addEventListener('change', () => { state.who = sel.value; draw(); const g = document.getElementById('pg-guest'); if (g) g.focus(); });
    box.append(lab, sel);
    if (state.who === GUEST) {
      const inp = el('input'); inp.type = 'text'; inp.id = 'pg-guest'; inp.maxLength = 30; inp.placeholder = 'Your coach name'; inp.value = state.guest;
      inp.setAttribute('aria-label', 'Your coach name');
      inp.addEventListener('input', () => { state.guest = inp.value; });
      inp.addEventListener('change', () => { if (votesOf(state.tab).some((v) => v.key === myKey())) draw(); });
      box.append(inp);
    }
    return box;
  }

  function divHead(dv) {
    const h = el('h2', 'pg-div'); h.style.background = dv ? dv.color : 'var(--ink)';
    if (dv) { const i = el('img'); i.src = `/images/emblem-${dv.id}.webp`; i.alt = ''; i.width = 44; i.height = 44; h.append(i); }
    h.append(el('span', null, dv ? dv.name : 'The whole league'));
    return h;
  }

  function matchRow(md, m, vote, showShare) {
    const poll = 'md' + md.n, res = outcome(m), done = isDone(m);
    const h = team[m.home], a = team[m.away];
    const fs = el('fieldset', 'pg-match'); fs.append(el('legend', 'pg-sr', `${h.team} against ${a.team}`));
    const draft = drafts[poll] = drafts[poll] || {};
    const counts = (live.counts[poll] || {})[m.id] || {};
    const total = Object.values(counts).reduce((x, y) => x + y, 0);
    [['h', h], ['d', null], ['a', a]].forEach(([id, t]) => {
      const lab = el('label', 'pg-pick' + (id === 'd' ? ' pg-draw' : ''));
      const inp = el('input'); inp.type = 'radio'; inp.name = m.id; inp.value = id;
      const picked = vote ? pickOf(poll, vote, m.id) : draft[m.id];
      inp.checked = picked === id; inp.disabled = !!vote || done;
      inp.addEventListener('change', () => { draft[m.id] = id; progress(); });
      if (res === id) lab.classList.add('pg-right');
      lab.append(inp, el('span', 'pg-name', t ? t.team : 'Draw'));
      if (t) lab.append(el('span', 'pg-coach', `${t.coach} · ${t.race}`));
      if (showShare && total) lab.append(el('span', 'pg-share', pct(counts[id] || 0, total) + '%'));
      fs.append(lab);
    });
    if (done) fs.append(el('p', 'pg-res', m.forfeit ? 'Forfeit. This one does not count for anybody.' : `Final score ${m.score.replace('-', ':')}`));
    return fs;
  }

  function progress() {
    const p = document.getElementById('pg-progress'); if (!p) return;
    const ids = openIds(state.tab); const dr = drafts[state.tab] || {};
    p.textContent = `${ids.filter((i) => dr[i]).length} of ${ids.length} picked`;
  }
  function openIds(poll) {
    if (poll === 'season') return d.season.map((q) => q.id);
    return d.matchdays.find((m) => 'md' + m.n === poll).matches.filter((m) => !isDone(m)).map((m) => m.id);
  }

  function submitBar(poll, form) {
    const bar = el('div', 'pg-submit');
    const hp = el('input', 'tp-hp'); hp.type = 'text'; hp.name = 'website'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.setAttribute('aria-hidden', 'true');
    const p = el('span', 'pg-progress'); p.id = 'pg-progress';
    const btn = el('button', 'btn', 'Lock it in'); btn.type = 'submit';
    bar.append(p, hp, btn);
    const msg = el('p', 'pg-msg'); msg.setAttribute('role', 'alert');
    form.append(bar, msg);
    form.append(el('p', 'pg-fine', 'One call per coach, no changes afterwards. By sending it you agree that your coach name is shown here, and your picks once the games are played. Details in the '));
    const a = el('a', null, 'privacy policy'); a.href = '/privacy/'; form.lastChild.append(a, '.');
    form.noValidate = true;
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fail = (t, target) => { msg.textContent = t; if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
      if (coachName().length < 2) return fail('Please pick your coach name first. It is at the top of the page.', document.querySelector('.pg-who'));
      const dr = drafts[poll] || {}; const missing = openIds(poll).filter((i) => !dr[i]);
      if (missing.length) {
        const f = form.querySelector(`[name="${missing[0]}"]`);
        return fail(`${missing.length} still open. We took you to the first one.`, f && (f.closest('.pg-match') || f));
      }
      btn.disabled = true; btn.textContent = 'Sending...'; msg.textContent = '';
      try {
        const r = await fetch(`${API}/league/s6/vote`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ poll, name: coachName(), guest: state.who === GUEST, website: hp.value, answers: dr }) });
        const out = await r.json();
        if (!r.ok) { btn.disabled = false; btn.textContent = 'Lock it in'; return fail(out.error || 'Something went wrong. Please try again.'); }
        live = out; sent[poll] = myKey(); go(poll);
      } catch { btn.disabled = false; btn.textContent = 'Lock it in'; fail('No connection. Your picks are still here, please try again.'); }
    });
  }

  function lockedNote(poll) {
    const box = el('div', 'pg-locked');
    box.append(el('p', null, `Locked in, Coach ${coachName()}. ${poll === 'season' ? 'See you at the end of the group stage.' : 'The percentages show what everybody thinks. Picks appear once a game is played.'}`));
    const next = tabs().find((t) => !t.off && t.id !== 'table' && t.id !== poll && !mine(t.id) && (t.id === 'season' ? Date.now() < seasonCutoff(d) : hasOpen(d.matchdays.find((m) => 'md' + m.n === t.id))));
    const b = el('button', 'btn dark', next ? 'Next: ' + next.label : 'To the table'); b.type = 'button';
    b.addEventListener('click', () => go(next ? next.id : 'table'));
    box.append(b); return box;
  }

  function drawMatchday(md) {
    const poll = 'md' + md.n, vote = mine(poll), open = hasOpen(md);
    const form = el('form', 'pg-form');
    if (vote) form.append(lockedNote(poll));
    else if (open) form.append(el('p', 'pg-lead', 'Home win, draw or away win. One point for every right call, as long as it was in before the game was played.'));
    else form.append(el('p', 'pg-lead', 'All games are played.'));
    d.divisions.forEach((dv) => {
      const ms = md.matches.filter((m) => team[m.home].div === dv.id);
      if (!ms.length) return;
      form.append(divHead(dv)); ms.forEach((m) => form.append(matchRow(md, m, vote, !!vote || isDone(m))));
    });
    if (!vote && open) submitBar(poll, form);
    form.append(el('p', 'pg-fine', `${votesOf(poll).length} ${votesOf(poll).length === 1 ? 'coach has' : 'coaches have'} called this matchday.`));
    return form;
  }

  function drawSeason() {
    const vote = mine('season'), over = Date.now() >= seasonCutoff(d), dr = drafts.season = drafts.season || {};
    const form = el('form', 'pg-form');
    if (vote) form.append(lockedNote('season'));
    else form.append(el('p', 'pg-lead', over ? 'The season calls are closed. Matchday calls are still open.' : 'Who wins, who scores, who fouls? Group stage only. Three points for each right call in a division, five for the whole league. Your calls have to be in before the first game of matchday 2.'));
    [...d.divisions, null].forEach((dv) => {
      form.append(divHead(dv));
      d.season.filter((q) => q.scope === (dv ? dv.id : 'all')).forEach((q) => {
        const row = el('label', 'pg-sq'); row.append(el('span', 'pg-sq-t', q.text));
        const sel = el('select'); sel.name = q.id; sel.append(new Option('Pick a team', ''));
        const add = (to, list) => list.slice().sort((a, b) => a.team.localeCompare(b.team)).forEach((t) => to.append(new Option(`${t.team} (${t.coach})`, t.id)));
        if (dv) add(sel, d.teams.filter((t) => t.div === dv.id));
        else d.divisions.forEach((x) => { const g = el('optgroup'); g.label = x.name; add(g, d.teams.filter((t) => t.div === x.id)); sel.append(g); });
        const val = vote ? pickOf('season', vote, q.id) : dr[q.id]; sel.value = val || '';
        if (vote && !val) sel.options[0].text = 'Locked in, shown from matchday 2';
        sel.disabled = !!vote || over;
        sel.addEventListener('change', () => { dr[q.id] = sel.value; progress(); });
        row.append(sel);
        if (q.result) row.append(el('span', 'pg-res', 'Result: ' + q.result.map((i) => team[i].team).join(', ')));
        form.append(row);
      });
    });
    if (!vote && !over) submitBar('season', form);
    form.append(el('p', 'pg-fine', `${votesOf('season').length} ${votesOf('season').length === 1 ? 'coach has' : 'coaches have'} made their season calls.`));
    return form;
  }

  function drawTable() {
    const box = el('div', 'pg-form'); const list = standings(d, live.votes);
    if (!list.length) { box.append(el('p', 'pg-lead', 'Nobody has called anything yet. First place is still free.')); return box; }
    const played = d.matchdays.filter((m) => m.matches.some(isDone));
    const wrap = el('div', 'pg-scroll'), t = el('table', 'pg-table'), hr = el('tr');
    ['#', 'Coach', 'Points', 'Right'].concat(played.map((m) => 'MD' + m.n), ['Season']).forEach((x) => hr.append(el('th', null, x)));
    const thead = el('thead'); thead.append(hr); const tb = el('tbody'); t.append(thead, tb);
    list.forEach((r) => {
      const tr = el('tr'); if (r.key === myKey()) tr.className = 'pg-me';
      tr.append(el('td', null, r.rank), el('td', 'pg-tn', r.name), el('td', 'pg-tp', r.points), el('td', null, r.counted ? `${r.right}/${r.counted}` : '-'));
      played.forEach((m) => tr.append(el('td', null, m.n in r.md ? r.md[m.n] : '-')));
      tr.append(el('td', null, r.season)); tb.append(tr);
    });
    wrap.append(t); box.append(wrap);
    box.append(el('p', 'pg-fine', 'Level on points? The coach with more right match calls is ahead. Calls made after the game started and forfeits don\'t count. If we only know the date of a game, the call has to be in by the day before.'));
    return box;
  }

  function draw() {
    root.textContent = '';
    root.append(drawWho());
    const nav = el('div', 'pg-tabs'); nav.id = 'pg-tabs';
    tabs().forEach((t) => {
      const b = el('button', null, t.label + (coachName() && t.id !== 'table' && mine(t.id) ? ' \u2713' : '')); b.type = 'button'; b.disabled = !!t.off;
      if (t.off) b.title = 'Opens when the fixtures are in';
      if (t.id === state.tab) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => go(t.id)); nav.append(b);
    });
    root.append(nav);
    root.append(state.tab === 'season' ? drawSeason() : state.tab === 'table' ? drawTable() : drawMatchday(d.matchdays.find((m) => 'md' + m.n === state.tab)));
    progress();
  }

  (async () => {
    try {
      d = await (await fetch(DATA, { cache: 'no-cache' })).json();
      const r = await fetch(`${API}/league/s6`); if (!r.ok) throw new Error('api'); live = await r.json();
    } catch { root.textContent = ''; root.append(el('p', 'pg-lead', 'The prediction game is taking a time-out. Please try again in a few minutes.')); return; }
    team = Object.fromEntries(d.teams.map((t) => [t.id, t]));
    state.tab = defaultTab(); draw();
    window.addEventListener('hashchange', () => { const t = defaultTab(); if (t !== state.tab) { state.tab = t; draw(); } });
  })();
})();
