/* ===================================================================
   dates.js — when do we play next: the date in the top bar, who can
   come, and adding it to a calendar. The DM sets the dates (dates/*);
   everyone answers for themselves (ans.<person>). An answer counts for
   one evening only: it carries that evening's time, so a repeating or
   moved date asks again.
   =================================================================== */
const Dates = (() => {
  'use strict';
  const S = Store.S;
  const LS = Store.LS;
  const A = Store.Act;
  const K = UI.kit;
  const { html, icon, toast, Sheet, confirmSheet, setHTML } = K;
  const ANS = [['y', 'I can come', 'Coming'], ['m', 'Maybe', 'Maybe'], ['n', 'I can’t', 'Can’t come']];
  const REP = { week: 'every week', '2week': 'every two weeks' };

  // days in English like the rest of the app, the clock the way this device shows it
  const h12 = () => {
    try {
      return !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
    } catch (e) {
      return false;
    }
  };
  // made when the first date is shown: the browser needs a good while for its first one, and the page is still opening
  const fmt = (o) => {
    let f = null;
    return (t) => (f || (f = new Intl.DateTimeFormat('en-GB', typeof o === 'function' ? o() : o))).format(t).replace(/(\d) /g, '$1\u00a0'); // "26 December" and "7:00 pm" stay on one line
  };
  const longDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
  const shortDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
  const clock = fmt(() => ({ hour: 'numeric', minute: '2-digit', hour12: h12() }));
  const midnight = (t) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const daysTo = (t) => Math.round((midnight(t) - midnight(Date.now())) / 864e5);
  const away = (t) => (t <= Date.now() ? 'now' : ['today', 'tomorrow'][daysTo(t)] || `in ${daysTo(t)} days`);
  const myZone = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) {
      return '';
    }
  };

  const list = () => [...S.dates.values()].map((d) => ({ d, at: Core.nextGame(d, Date.now()) })).filter((x) => x.at).sort((a, b) => a.at - b.at);
  // whoever set the date is coming, unless they say otherwise
  function answer(d, pk, at) {
    const a = d.ans && d.ans[pk];
    return a && a.at === at && ANS.some((x) => x[0] === a.v) ? a.v : pk === d.by ? 'y' : '';
  }
  const asked = (x) => !S.readOnly && !answer(x.d, S.me.pk, x.at);
  const heroOf = (pk) => [...S.chars.values()].filter((c) => c.owner === pk).map((c) => c.name).filter(Boolean).join(', ');
  const myName = () => S.me.nick || heroOf(S.me.pk) || 'Someone';
  // everyone with a hero in this campaign, and whoever answered
  function people(d) {
    const ids = new Set([...S.chars.values()].map((c) => c.owner).filter(Boolean));
    Object.keys(d.ans || {}).forEach((k) => d.ans[k] && ids.add(k));
    if (d.by) ids.add(d.by);
    return [...ids].map((pk) => {
      const a = (d.ans && d.ans[pk]) || {};
      return { pk, name: (S.accounts.get(pk) || {}).name || a.n || (pk === S.me.pk ? myName() : heroOf(pk)) || (pk === d.by ? 'The DM' : 'Someone') };
    });
  }

  // how many said what about an evening
  function count({ d, at }) {
    const n = { y: 0, m: 0, n: 0, open: 0 };
    people(d).forEach((p) => n[answer(d, p.pk, at) || 'open']++);
    return n;
  }
  const say = (id, v, at) => A.patch('dates', id, { ans: { [S.me.pk]: { v, n: myName().slice(0, 40), at } } });

  /* ------------------------------------------------------- the top bar */
  function render() {
    const el = document.getElementById('datePill');
    if (!el) return;
    const l = list();
    const x = l[0];
    const hide = !x && !S.dm;
    if (el.hidden !== hide) el.hidden = hide;
    if (hide) return;
    const n = x ? daysTo(x.at) : 0;
    const text = !x ? 'Next game' : x.at <= Date.now() ? 'Playing now' : (n < 1 ? 'Today' : n < 2 ? 'Tomorrow' : shortDay(x.at)) + ' ' + clock(x.at);
    const span = el.querySelector('span');
    if (span.textContent !== text) span.textContent = text;
    el.classList.toggle('ask', l.some(asked));
    el.title = x ? `Next game: ${longDay(x.at)}, ${clock(x.at)}${l.some(asked) ? '. Can you come?' : ''}` : 'Set the date of your next game';
    el.setAttribute('aria-label', el.title);
  }
  // a new or moved date says so once on each device
  let nudgeT = 0;
  function nudge() {
    clearTimeout(nudgeT);
    nudgeT = setTimeout(() => {
      if (!S.loaded || Sheet.cur || document.hidden || Camps.isOpen()) return;
      const seen = LS.get('tt.dateSeen', {});
      const x = list().find((y) => asked(y) && seen[y.d.id] !== y.at);
      if (!x) return;
      const keep = {};
      list().forEach((y) => seen[y.d.id] && (keep[y.d.id] = seen[y.d.id]));
      keep[x.d.id] = x.at;
      LS.set('tt.dateSeen', keep);
      const node = document.createElement('div');
      node.style.display = 'contents';
      node.className = 'date-ask';
      setHTML(node, html`<div class="t-main"><div class="t-who">Next game</div><div>${longDay(x.at)}, ${clock(x.at)}</div></div><button type="button" class="btn btn-sm btn-primary">Can you come?</button>`);
      node.querySelector('button').addEventListener('click', open);
      toast('', null, { node, ms: 12000 });
    }, 1500);
  }

  /* ---------------------------------------------------------- calendars */
  const title = () => `D&D: ${Store.campaignName()}`;
  const address = () => (K.inClaude() || (S.mode === 'local' && !S.p2p) ? '' : S.p2p ? Store.inviteLink() : location.origin + location.pathname + '?c=' + S.camp); // never the invite code: calendars get shared
  const details = (d) => [d.note, address()].filter(Boolean).join('\n');
  function googleLink(d, at) {
    const z = (t) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
    const q = { action: 'TEMPLATE', text: title(), dates: `${z(at)}/${z(at + 4 * 36e5)}`, details: details(d) };
    if (d.tz) q.ctz = d.tz;
    if (Core.gameStep(d)) q.recur = `RRULE:FREQ=WEEKLY;INTERVAL=${Core.gameStep(d) / 7}`;
    return 'https://calendar.google.com/calendar/render?' + new URLSearchParams(q);
  }

  /* ----------------------------------------------------------- the sheet */
  const pad = (n) => String(n).padStart(2, '0');
  const dayField = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const clockField = (t) => `${pad(new Date(t).getHours())}:${pad(new Date(t).getMinutes())}`;
  // a new date starts at the next Saturday evening, or a week after the last one
  function freshForm() {
    const l = list();
    const last = l.length ? l[l.length - 1].at : Math.max(0, ...[...S.dates.values()].map((d) => Number(d.at) || 0));
    let t = last ? Core.daysOn(last, 7) : 0;
    if (!last) {
      const d = new Date();
      d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
      d.setHours(19, 0, 0, 0);
      t = d.getTime();
    }
    while (t < Date.now()) t = Core.daysOn(t, 7);
    return { id: '', day: dayField(t), time: clockField(t), note: '', rep: '' };
  }
  function open() {
    const st = { form: S.dm && !list().length ? freshForm() : null };
    document.querySelectorAll('.toast .date-ask').forEach((x) => x.closest('.toast').remove());
    const card = ({ d, at }) => {
      const mine = answer(d, S.me.pk, at);
      const all = people(d).map((p) => Object.assign(p, { v: answer(d, p.pk, at) }));
      const names = (v) => all.filter((p) => p.v === v).map((p) => p.name).join(', ');
      const quiet = names('');
      const zone = d.tz && Core.zoneShift(at, d.tz) !== Core.zoneShift(at) ? new Intl.DateTimeFormat('en-GB', { weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: h12(), timeZone: d.tz }).format(at) : '';
      return html`<div class="card date-card"><div class="card-title"><h3>${longDay(at)}</h3><span class="badge brass">${away(at)}</span></div>
        <p class="date-time"><b>${clock(at)}</b>${REP[d.rep] ? html` <span class="muted">· ${REP[d.rep]}</span>` : ''}</p>
        ${zone ? html`<p class="hint">Your own time. For the DM it’s ${zone}.</p>` : ''}
        ${d.note ? html`<p class="prose" style="margin:0;white-space:pre-line">${d.note}</p>` : ''}
        ${S.readOnly ? '' : html`<div class="seg full" role="group" aria-label="Can you come?">${ANS.map(([v, l]) => html`<button type="button" data-act="ans" data-id="${d.id}" data-at="${at}" data-v="${v}" aria-pressed="${mine === v}">${l}</button>`)}</div>`}
        <dl class="kv">${ANS.map(([v, , l]) => (names(v) ? html`<dt>${l}</dt><dd>${names(v)}</dd>` : ''))}${quiet ? html`<dt>No answer yet</dt><dd class="muted">${quiet}</dd>` : ''}</dl>
        <div class="btn-row"><button type="button" class="btn btn-sm" data-act="ics" data-id="${d.id}" data-at="${at}">${icon('calendar')} Add to my calendar</button>${K.inClaude() ? '' : html`<a class="btn btn-sm" href="${googleLink(d, at)}" target="_blank" rel="noopener">Google Calendar</a>`}</div>
        ${S.dm ? html`<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="edit" data-id="${d.id}" data-at="${at}">${icon('edit')} Change</button>${REP[d.rep] ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="skip" data-id="${d.id}" data-at="${at}">Skip this one</button>` : ''}<button type="button" class="btn btn-ghost btn-sm" data-act="del" data-id="${d.id}">${icon('trash')} Delete</button></div>` : ''}</div>`;
    };
    const form = (f) => html`<form class="card"><div class="card-title"><h3>${f.id ? 'Change the date' : 'New date'}</h3></div>
      <div class="grid2"><label class="field"><span>Day</span><input type="date" id="dtDay" value="${f.day}" required></label><label class="field"><span>Time</span><input type="time" id="dtTime" value="${f.time}" required></label></div>
      <label class="field"><span>Note (where, what to bring)</span><input type="text" id="dtNote" maxlength="300" value="${f.note}"></label>
      <div class="field"><span>Again</span><div class="seg full">${[['', 'Just once'], ['week', 'Every week'], ['2week', 'Every 2 weeks']].map(([v, l]) => html`<button type="button" data-act="rep" data-v="${v}" aria-pressed="${f.rep === v}">${l}</button>`)}</div></div>
      <p class="hint">Friends in other countries see it in their own time.${f.id ? ' If you move it, everyone is asked again.' : ''}</p>
      <div class="btn-row end">${list().length ? html`<button type="button" class="btn btn-ghost" data-act="no">Cancel</button>` : ''}<button type="submit" class="btn btn-primary">${f.id ? 'Save' : 'Set the date'}</button></div></form>`;
    Sheet.open({
      title: 'Next game',
      live: ['dates', 'me', 'chars', 'accounts'],
      render() {
        const l = list();
        return html`${st.form && st.form.id ? '' : l.map(card)}
          ${!l.length && !S.dm ? html`<p class="hint">No date yet. The DM sets it here.</p>` : ''}
          ${S.dm ? (st.form ? form(st.form) : html`<button type="button" class="btn" data-act="new">${icon('plus')} Add another date</button><p class="hint">Not sure which day? Add two dates and see who can come to which.</p>`) : ''}`;
      },
      act(a, b, e, draw) {
        const d = b.dataset.id && S.dates.get(b.dataset.id);
        const at = Number(b.dataset.at) || 0;
        if (a === 'new' || a === 'no') {
          st.form = a === 'new' ? freshForm() : null;
          return draw();
        }
        if (a === 'rep') {
          st.form.rep = b.dataset.v;
          return draw();
        }
        if (!d) return;
        if (a === 'ans') return say(d.id, b.dataset.v, at);
        if (a === 'ics') return K.saveFile('next-game.ics', Core.icsEvent({ id: d.id, at, tz: d.tz, rep: d.rep, title: title(), note: details(d), now: Date.now() }), 'text/calendar');
        if (!S.dm) return;
        if (a === 'edit') {
          st.form = { id: d.id, was: at, day: dayField(at), time: clockField(at), note: d.note || '', rep: d.rep || '' };
          return draw();
        }
        if (a === 'skip') return A.patch('dates', d.id, { at: Core.daysOn(at, Core.gameStep(d), d.tz) });
        if (a === 'del') return confirmSheet('Delete this date?', 'It goes away for everyone, with the answers.', 'Delete', () => A.remove('dates', d.id));
      },
      input(t) {
        const k = { dtDay: 'day', dtTime: 'time', dtNote: 'note' }[t.id];
        if (k && st.form) st.form[k] = t.value;
      },
      submit(f, draw) {
        const o = st.form;
        const at = o && new Date(`${o.day}T${o.time}`).getTime();
        if (!at || !S.dm) return toast('Choose a day and a time.', 'warn');
        if (at + Core.GAME_STAYS < Date.now()) return toast('That day is over already.', 'warn');
        const doc = { at, tz: myZone(), rep: o.rep, note: o.note.trim().slice(0, 300) };
        if (o.id && S.dates.has(o.id)) A.patch('dates', o.id, doc);
        else {
          // dates that are over go when a new one comes
          [...S.dates.values()].forEach((d) => !Core.nextGame(d, Date.now()) && A.remove('dates', d.id));
          A.put('dates', null, Object.assign(doc, { by: S.me.pk, ans: {} }));
        }
        st.form = null;
        draw();
        toast('Saved. Everyone sees it at the top of the table.');
      },
    });
  }

  function init() {
    const el = document.getElementById('datePill');
    if (!el) return;
    el.addEventListener('click', open);
    ['dates', 'me', 'loaded', 'accounts'].forEach((k) => Store.on(k, render));
    if (!Store.WATCH) ['dates', 'loaded'].forEach((k) => Store.on(k, nudge));
    setInterval(render, 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      render();
      nudge();
    });
    render();
  }
  return { init, open, list, render, longDay, clock, away, answer, count, say, ANS };
})();
