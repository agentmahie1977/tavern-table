/* ===================================================================
   table.js — everything around the map: the journal, macros, cards and
   hands, roll tables, music, shops and treasure, the rules search, the
   art library, and moving things between campaigns.
   =================================================================== */
const Table = (() => {
  'use strict';
  const S = Store.S;
  const D = Store.Data;
  const LS = Store.LS;
  const A = Store.Act;
  const K = UI.kit;
  const { $, html, raw, esc, icon, toast, Sheet, plural, disc, safeColor, listOf, confirmSheet, titleCase } = K;
  const norm = Chat.norm;
  const byName = (k) => (a, b) => String(a[k] || '').localeCompare(String(b[k] || ''), undefined, { numeric: true });
  const cut = (s, n) => String(s == null ? '' : s).slice(0, n);
  const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
  const tagsOf = (s) => [...new Set(String(s || '').split(',').map((x) => x.trim().slice(0, 30)).filter(Boolean))].slice(0, 20);
  const pic = (ref) => {
    if (!ref || !ref.mapId) return null;
    if (Pics.is(ref.mapId)) return Pics.url(ref.mapId);
    const m = S.maps.get(ref.mapId);
    if (!m) Store.fetchMap(ref);
    return m && m.status === 'ready' ? m.url : null;
  };
  const picImg = (ref, cls) => {
    const u = pic(ref);
    return u ? raw(`<img class="${cls || ''}" alt="" src="${esc(u)}">`) : ref && ref.mapId ? html`<span class="small muted">Loading the picture…</span>` : '';
  };

  /* =============================================== files on the table */
  const fileList = (kind, q) => {
    const w = String(q || '').toLowerCase().trim();
    return [...S.files.values()].filter((f) => (!kind || (f.kind || 'img') === kind) && (!w || [f.name, f.folder].concat(listOf(f.tags)).join(' ').toLowerCase().includes(w))).sort(byName('name'));
  };
  const bare = (n) => cut(String(n || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim(), 60);
  async function addFile(file, kind, extra) {
    if (kind === 'snd') {
      if (!/^audio\//.test(file.type) && !/\.(mp3|ogg|oga|wav|m4a|aac|flac|opus|webm)$/i.test(file.name)) throw new Error('That isn’t a sound file.');
      if (file.size > 12 * 1048576) throw new Error('That sound is over 12 MB. Save it as a smaller MP3 or OGG first.');
      const ref = await Store.storeBlob(file, extra && extra.progress, file.type || 'audio/mpeg');
      return ref;
    }
    const p = await Store.preparePicture(file, 1600, 900000);
    const ref = await Store.storeBlob(p.blob, null, p.mime);
    const doc = Object.assign({ name: bare(file.name) || 'Picture', kind: kind || 'img', w: p.w, h: p.h }, ref, extra || {});
    const id = A.put('files', null, doc);
    return Object.assign({ id }, doc);
  }
  async function askPicture() {
    const f = await K.pickFile('image/*');
    return f ? addFile(f, 'img') : null;
  }
  // a picture for a page, card or token: ready-made, from this device, or one already in the library.
  // o: tab ('ic' creatures | 'art' things), group (the shelf to open at), ready (only the ready-made ones)
  function choosePicture(done, o) {
    const opt = o || {};
    const st = Pics.shelfState(opt.tab, opt.group);
    const lib = !opt.ready && S.files.size > 0;
    ['pictures', 'scenery'].forEach((f) => Pics.need(f, true));
    const cur = Sheet.open({
      title: 'Choose a picture',
      wide: true,
      live: ['files', 'maps'],
      render: () => {
        const q = st.q.trim();
        const files = lib && (q || st.tab === 'lib') ? fileList('img', st.q).slice(0, 80) : [];
        return html`${opt.ready ? '' : html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="up">${icon('upload')} From this device</button><button type="button" class="btn btn-ghost btn-sm" data-act="none">No picture</button></div>`}
          <input type="search" id="cpQ" value="${st.q}" placeholder="Search: wolf, wizard, chest…" aria-label="Search the pictures" autocomplete="off">
          ${q ? '' : html`<div class="seg full">${[['ic', 'Creatures'], ['art', 'Things'], ...(lib ? [['lib', 'Art library']] : [])].map(([k, l]) => html`<button type="button" data-act="tab" data-v="${k}" aria-pressed="${st.tab === k}">${l}</button>`)}</div>`}
          ${files.length ? html`<div class="pic-grid">${files.map((f) => html`<button type="button" class="pic" data-act="pick" data-id="${f.id}">${picImg(f)}<span>${f.name}</span></button>`)}</div>` : ''}
          ${q || st.tab !== 'lib' ? Pics.shelf(st) : ''}`;
      },
      act(a, b, e, draw) {
        const id = Pics.shelfAct(a, b, st, draw);
        if (typeof id === 'string') {
          Sheet.close(true);
          return done(Pics.ref(id));
        }
        if (id) return;
        if (a === 'tab') {
          st.tab = b.dataset.v;
          return draw();
        }
        if (a === 'none') {
          Sheet.close(true);
          return done(null);
        }
        const go = (f) => {
          if (!f) return;
          Sheet.close(true);
          done({ mapId: f.mapId, chunks: f.chunks, mime: f.mime, w: f.w, h: f.h });
        };
        if (a === 'pick') return go(S.files.get(b.dataset.id));
        if (a === 'up') askPicture().then(go).catch((er) => toast(er.message || 'That picture couldn’t be used.', 'warn'));
      },
      input(t, draw) {
        if (t.id === 'cpQ') {
          st.q = t.value;
          draw();
        }
      },
    });
    cur.unsubs.push(Store.on('pics', cur.draw)); // also while the search box has the cursor
  }
  // only a ready-made one, for a portrait or a monster: gives its name ("pic:wizard")
  const readyPicture = (o, done) => choosePicture((r) => r && done(r.mapId), Object.assign({ tab: 'ic', ready: 1 }, o));

  /* ========================================================== journal */
  const J = { q: '', arch: false, as: '', open: LS.get('tt.jopen', {}) };
  const mayRead = (j, as) => {
    const who = as || S.me.pk;
    if (!as && (S.dm || j.by === S.me.pk)) return true;
    return j.see === 'all' || (Array.isArray(j.see) && j.see.includes(who)) || (as && j.by === as);
  };
  const mayEdit = (j) => !S.readOnly && (S.dm || j.by === S.me.pk || ((j.edit === 'all' || (Array.isArray(j.edit) && j.edit.includes(S.me.pk))) && mayRead(j)));
  const seeText = (j) => (j.see === 'all' ? 'Everyone' : Array.isArray(j.see) && j.see.length ? j.see.map((x) => Chat.nameOf(x)).join(', ') : j.by && j.by !== S.me.pk && S.dm ? 'DM and ' + Chat.nameOf(j.by) : S.dm ? 'Only the DM' : 'You and the DM');
  function journal() {
    const q = J.q.toLowerCase().trim();
    const all = [...S.journal.values()].filter((j) => mayRead(j, S.dm ? J.as : '')).filter((j) => !!j.arch === J.arch);
    const list = all.filter((j) => !q || [j.title, j.folder, j.body].concat(listOf(j.tags)).join(' ').toLowerCase().includes(q)).sort(byName('title'));
    const folders = [...new Set(list.map((j) => j.folder || ''))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
    const row = (j) => html`<div class="row"><button type="button" class="main bare" data-act="j-open" data-id="${j.id}"><span class="title">${j.title || 'Untitled'}</span><span class="sub">${[S.dm && !J.as ? seeText(j) : '', listOf(j.tags).join(', ')].filter(Boolean).join(' · ') || (j.ref ? 'Picture' : 'Page')}</span></button>
      ${S.dm && !J.as ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="j-show" data-id="${j.id}" title="Show it to the players now" aria-label="Show ${j.title || 'this page'} to the players">${icon('eye')}</button>` : ''}</div>`;
    const heroes = [...S.chars.values()].filter((c) => !q || String(c.name || '').toLowerCase().includes(q)).filter((c) => !J.as || c.owner === J.as).sort(byName('name'));
    const ppl = [...Chat.people()].filter(([id]) => id !== S.me.pk);
    return html`<div class="panel-head"><h2>Journal</h2>${S.readOnly ? '' : html`<button type="button" class="btn btn-primary btn-sm" data-act="j-new">${icon('plus')} New page</button>`}</div>
      <input type="search" id="jQ" value="${J.q}" placeholder="Search titles, words and tags" aria-label="Search the journal" autocomplete="off">
      ${S.dm ? html`<div class="btn-row"><button type="button" class="chip" data-act="j-arch" aria-pressed="${J.arch}">Put away</button>${ppl.length ? html`<label class="minif"><span>Look as</span><select id="jAs"><option value="">The DM</option>${ppl.map(([id, n]) => html`<option value="${id}" ${J.as === id ? 'selected' : ''}>${n}</option>`)}</select></label>` : ''}</div>` : ''}
      ${list.length ? folders.map((f) => (f ? html`<details class="fold" data-fold="jf-${f}" ${q ? 'open' : ''}><summary>${f} <span class="small muted">${list.filter((j) => (j.folder || '') === f).length}</span></summary><div class="fold-in"><div class="list">${list.filter((j) => (j.folder || '') === f).map(row)}</div></div></details>` : html`<div class="list">${list.filter((j) => !j.folder).map(row)}</div>`))
        : html`<div class="empty"><h3>${q ? 'Nothing found' : J.arch ? 'Nothing put away' : 'No pages yet'}</h3><p class="hint">${S.dm ? 'Handouts, notes, places and people. Each page says who may see it, and only you see its DM notes.' : 'Notes you write here are for you and the DM until you share them.'}</p></div>`}
      ${heroes.length && !J.arch ? html`<details class="fold" data-fold="jf-heroes"><summary>Heroes <span class="small muted">${heroes.length}</span></summary><div class="fold-in"><div class="list">${heroes.map((c) => html`<div class="row">${disc(c.name, c.color, c.portrait, 'sm')}<button type="button" class="main bare" data-act="j-hero" data-id="${c.id}"><span class="title">${c.name || 'Hero'}</span></button></div>`)}</div></div></details>` : ''}`;
  }
  function journalAct(a, b) {
    const id = b.dataset.id;
    if (a === 'j-new') return editPage(null);
    if (a === 'j-open') return openPage(id);
    if (a === 'j-show') return showPage(id);
    if (a === 'j-arch') J.arch = !J.arch;
    if (a === 'j-hero') {
      K.H.view = 'sheet';
      K.H.id = id;
      return K.show('heroes');
    }
    K.renderPanel('journal', true);
  }
  function journalInput(t) {
    if (t.id === 'jQ') {
      J.q = t.value;
      K.refreshPick('journal');
    }
  }
  function journalChange(t) {
    if (t.id === 'jAs') {
      J.as = t.value;
      K.renderPanel('journal', true);
    }
  }
  function openPage(id) {
    if (!S.journal.has(id)) return toast('That page isn’t shared with you, or it’s gone.', 'warn');
    Sheet.open({
      title: S.journal.get(id).title || 'Untitled',
      wide: true,
      live: ['journal', 'dmdocs', 'maps'],
      render() {
        const j = S.journal.get(id);
        if (!j || !mayRead(j)) return html`<p class="hint">This page is gone.</p>`;
        const note = S.dm && (S.dmdocs.get('j-' + id) || {}).body;
        return html`${j.ref ? html`<button type="button" class="hand-pic" data-act="big" aria-label="See the picture larger">${picImg(j.ref)}</button>` : ''}
          ${j.body ? html`<div class="prose md">${Chat.rich(j.body)}</div>` : j.ref ? '' : html`<p class="hint">Nothing written yet.</p>`}
          ${note ? html`<div class="card dm-note"><div class="card-title"><h3>Only the DM sees this</h3></div><div class="prose md">${Chat.rich(note)}</div></div>` : ''}
          <p class="hint">${[listOf(j.tags).join(', '), 'Seen by: ' + seeText(j)].filter(Boolean).join(' · ')}</p>
          <div class="btn-row">${mayEdit(j) ? html`<button type="button" class="btn btn-sm" data-act="edit">${icon('edit')} Edit</button>` : ''}
            ${S.dm ? html`<button type="button" class="btn btn-sm" data-act="show">${icon('eye')} Show to players</button><button type="button" class="btn btn-sm" data-act="pin">${icon('pin')} Pin to the map</button>` : ''}
            ${S.readOnly ? '' : html`<button type="button" class="btn btn-sm btn-ghost" data-act="chat">Put in chat</button>`}
            ${mayEdit(j) && (S.dm || j.by === S.me.pk) ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="dup">${icon('copy')} Copy</button><button type="button" class="btn btn-sm btn-ghost" data-act="arch">${j.arch ? 'Bring back' : 'Put away'}</button><button type="button" class="btn btn-sm btn-danger" data-act="del">${icon('trash')} Delete</button>` : ''}</div>`;
      },
      act(a) {
        const j = S.journal.get(id);
        if (!j) return;
        if (a === 'edit') return editPage(id);
        if (a === 'show') return showPage(id);
        if (a === 'big') return bigPicture(j.ref, j.title);
        if (a === 'chat') {
          A.log({ kind: 'page', who: Chat.speaker().who, page: id, title: j.title || 'Untitled', label: 'Shares a page' });
          return toast('It’s in the chat. Only people the page is shared with can open it.');
        }
        if (a === 'pin') {
          Store.Act.ensureScene().then((scene) => {
            const [x, y] = Board.x.cellCenter(...Board.viewCenterCell());
            A.addObj({ scene, k: 'pin', x: Math.round(x), y: Math.round(y), label: '', title: j.title || '', text: '', page: id, ly: 'fore', color: '#d9a647', hid: j.see === 'all' ? 0 : 1 });
            Sheet.close(true);
            K.show('table');
            toast(j.see === 'all' ? 'Pinned in the middle of your view.' : 'Pinned in the middle of your view. Players see it once you reveal the pin.');
          });
          return;
        }
        if (a === 'dup') {
          const c = Object.assign({}, j, { title: cut((j.title || 'Untitled') + ' (copy)', 80), by: S.me.pk });
          delete c.id;
          const nid = A.put('journal', null, c);
          const n = S.dmdocs.get('j-' + id);
          if (n && n.body) A.dmNote('j-' + nid, { body: n.body });
          return toast('Copied.');
        }
        if (a === 'arch') return A.patch('journal', id, { arch: j.arch ? 0 : 1 });
        if (a === 'del') return confirmSheet(`Delete “${j.title || 'Untitled'}”?`, 'The page goes away for everyone. This can’t be undone.', 'Delete it', () => {
          A.remove('journal', id);
          if (S.dmdocs.has('j-' + id)) A.remove('dm', 'j-' + id);
        });
      },
    });
  }
  function bigPicture(ref, title) {
    Sheet.open({ title: title || 'Picture', wide: true, live: ['maps'], render: () => html`<div class="big-pic">${picImg(ref)}</div>` });
  }
  // the DM puts a page in front of everyone it's shared with (or shares it first)
  function showPage(id) {
    const j = S.journal.get(id);
    if (!j) return;
    const go = () => {
      A.log({ kind: 'page', pop: 1, who: S.me.nick || 'DM', page: id, title: j.title || 'Untitled', label: 'Shows the table' });
      toast('Shown to the players it’s shared with.');
    };
    if (j.see === 'all' || (Array.isArray(j.see) && j.see.length)) return go();
    confirmSheet('Share it with everyone first?', `Only you can see “${j.title || 'Untitled'}” now. Showing it lets every player open it from then on. Your DM notes stay hidden.`, 'Share and show', () => {
      Promise.resolve(A.patch('journal', id, { see: 'all' })).then(() => setTimeout(go, 500));
    }, false);
  }
  function shown(e) {
    const go = (n) => {
      if (S.journal.has(e.page)) {
        if (Sheet.cur) toast(`${e.who || 'The DM'} shows “${e.title || 'a page'}”. It’s in the journal.`);
        else openPage(e.page);
      } else if (n) setTimeout(() => go(n - 1), 700); // the page may arrive just after the message
    };
    go(4);
  }
  function editPage(id, seed) {
    const j = id ? S.journal.get(id) : null;
    if (id && !j) return;
    const own = !j || S.dm || j.by === S.me.pk;
    const st = Object.assign({ title: '', folder: '', tags: '', body: '', ref: null, see: S.dm ? 'dm' : 'me', edit: '', note: '' }, seed || {}, j ? { title: j.title || '', folder: j.folder || '', tags: listOf(j.tags).join(', '), body: j.body || '', ref: j.ref || null, see: j.see || 'dm', edit: j.edit || '', note: ((S.dm && S.dmdocs.get('j-' + id)) || {}).body || '' } : {});
    const ppl = [...Chat.people()].filter(([p]) => p !== S.me.pk);
    const pickRow = (k) => {
      const v = st[k];
      const some = Array.isArray(v);
      return html`<div class="chips"><button type="button" class="chip" data-act="to" data-k="${k}" data-v="none" aria-pressed="${!some && v !== 'all'}">${k === 'edit' ? 'Nobody else' : S.dm ? 'Only the DM' : 'You and the DM'}</button><button type="button" class="chip" data-act="to" data-k="${k}" data-v="all" aria-pressed="${v === 'all'}">Everyone</button>${ppl.map(([p, n]) => html`<button type="button" class="chip" data-act="to" data-k="${k}" data-v="${p}" aria-pressed="${some && v.includes(p)}">${n}</button>`)}</div>`;
    };
    const read = () => {
      ['title', 'folder', 'tags', 'body', 'note'].forEach((k) => {
        const el = document.getElementById('pg-' + k);
        if (el) st[k] = el.value;
      });
    };
    let saved = false;
    Sheet.open({
      title: j ? 'Edit page' : 'New page',
      wide: true,
      live: ['maps'],
      render: () => html`<label class="field"><span>Title</span><input type="text" id="pg-title" maxlength="80" value="${st.title}"></label>
        ${own ? html`<div class="grid2"><label class="field"><span>Folder</span><input type="text" id="pg-folder" maxlength="40" value="${st.folder}" list="pgFolders"><datalist id="pgFolders">${[...new Set([...S.journal.values()].map((x) => x.folder).filter(Boolean))].map((f) => html`<option value="${f}"></option>`)}</datalist></label><label class="field"><span>Tags, with commas</span><input type="text" id="pg-tags" maxlength="200" value="${st.tags}"></label></div>
          <div class="field"><span>Picture</span><div class="btn-row">${st.ref ? html`<span class="mini-pic">${picImg(st.ref)}</span>` : ''}${S.dm ? html`<button type="button" class="btn btn-sm" data-act="pic">${icon('image')} ${st.ref ? 'Change' : 'Add a picture'}</button>` : html`<span class="small muted">Only the DM can add pictures.</span>`}</div></div>` : ''}
        <label class="field"><span>What everyone it’s shared with reads</span><textarea id="pg-body" rows="10" maxlength="60000">${st.body}</textarea></label>
        <p class="hint"># Heading · **bold** · *italic* · - list · | tables | · [[1d6]] stays text here · [words](page:Title) links another page · [Roll](~Macro name) makes a button</p>
        ${S.dm ? html`<label class="field"><span>Notes only the DM sees</span><textarea id="pg-note" rows="4" maxlength="30000">${st.note}</textarea></label>` : ''}
        ${own ? html`<div class="field"><span>Who can read it</span>${pickRow('see')}</div><div class="field"><span>Who else can change it</span>${pickRow('edit')}</div>${S.accountsMode ? '' : html`<p class="hint">At this table everyone is trusted: pages are hidden on other people’s screens, not locked. With accounts (the shared hosting version) the server keeps them back.</p>`}` : ''}
        <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="save">${icon('check')} Save</button></div>`,
      act(a, b, e, draw) {
        read();
        if (a === 'to') {
          const { k, v } = b.dataset;
          if (v === 'none') st[k] = k === 'see' ? 'dm' : '';
          else if (v === 'all') st[k] = 'all';
          else {
            const cur = Array.isArray(st[k]) ? st[k] : [];
            st[k] = cur.includes(v) ? cur.filter((x) => x !== v) : cur.concat([v]);
            if (!st[k].length) st[k] = k === 'see' ? 'dm' : '';
          }
          return draw();
        }
        if (a === 'pic') {
          const keep = Object.assign({}, st);
          return choosePicture((ref) => editPage(id, Object.assign(keep, { ref })) || Object.assign(keep, { ref }));
        }
        if (a === 'save') {
          const title = cut(st.title.trim(), 80) || 'Untitled';
          const doc = own ? { title, folder: cut(st.folder.trim(), 40), tags: tagsOf(st.tags), body: cut(st.body, 60000), ref: st.ref || null, see: st.see === 'me' ? 'dm' : st.see, edit: st.edit } : { title, body: cut(st.body, 60000) };
          let nid = id;
          if (id) A.patch('journal', id, Object.assign(doc, { updated: Date.now() }));
          else nid = A.put('journal', null, doc);
          if (S.dm && (st.note || S.dmdocs.has('j-' + nid))) A.dmNote('j-' + nid, { body: cut(st.note, 30000) });
          saved = true;
          Sheet.close(true);
          toast('Saved.');
        }
      },
      onClose() {
        void saved;
      },
    });
    if (seed && j) {
      // back from choosing a picture: keep what was typed, not what was saved
      Object.assign(st, seed);
      Sheet.cur.draw();
    }
  }

  /* ============================================================ tools */
  const T = Object.assign({ tab: 'rules', q: '', kind: 'all', lvl: '', cls: '', sch: '', cr: '', n: 40, mq: '', fq: '' }, LS.get('tt.tools', {}), { q: '', n: 40 });
  const TOOL_TABS = [['rules', 'Rules', 'book'], ['macros', 'Macros', 'sparkle'], ['cards', 'Cards', 'cards'], ['tables', 'Tables', 'd20'], ['shops', 'Shops', 'chest'], ['music', 'Music', 'music'], ['files', 'Art', 'image', 1], ['move', 'Move', 'copy', 1]];
  function setTab(t) {
    T.tab = t;
    LS.set('tt.tools', { tab: t });
    K.renderPanel('tools', true);
  }
  function tools() {
    const tabs = TOOL_TABS.filter((x) => !x[3] || S.dm);
    if (!tabs.some((x) => x[0] === T.tab)) T.tab = 'rules';
    const body = { rules, macros, cards, tables, shops, music, files, move }[T.tab];
    return html`<div class="panel-head"><h2>Tools</h2>${S.dm ? html`<button type="button" class="btn btn-sm" data-act="scenes">${icon('map')} Scenes</button>` : ''}</div>
      <div class="tool-tabs" role="tablist">${tabs.map(([k, l, i]) => html`<button type="button" role="tab" class="tool-tab" data-act="tab" data-t="${k}" aria-selected="${T.tab === k}">${icon(i)}<span>${l}</span></button>`)}</div>${body()}`;
  }
  const vis = (d) => d.vis === 'all';
  const visChip = (col, d) => html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="vis" data-col="${col}" data-id="${d.id}" title="${vis(d) ? 'Players can use it. Tap to keep it to yourself.' : 'Only you. Tap to let everyone use it.'}" aria-label="${vis(d) ? 'Shared' : 'Private'}">${icon(vis(d) ? 'eye' : 'eye-off')}</button>`;

  /* ------------------------------------------------------ rules search */
  const KINDS = [['all', 'All'], ['rule', 'Rules'], ['spell', 'Spells'], ['mon', 'Monsters'], ['item', 'Items'], ['cond', 'Conditions'], ['class', 'Classes'], ['race', 'Races'], ['feat', 'Feats']];
  let index = null;
  let indexKey = null;
  function buildIndex() {
    const key = [D.rules, D.spells, D.monsters, D.gear, D.compendium, D.features, S.hb];
    if (index && key.every((x, i) => x === indexKey[i])) return index;
    indexKey = key;
    const out = [];
    const R = D.rules;
    const add = (k, n, sub, open, o) => n && out.push(Object.assign({ k, n: String(n), s: sub || '', open, l: String(n).toLowerCase() }, o || {}));
    const text = (title, body, sub) => () => showText(title, body, sub);
    if (D.compendium) {
      D.compendium.rules.forEach((c) => c.s.forEach((x) => add('rule', x.n, c.n, text(x.n, x.d, c.n), { d: x.d })));
      Object.entries(D.compendium.damage).forEach(([n, d]) => add('rule', n + ' damage', 'Damage type', text(n + ' damage', d)));
      Object.entries(D.compendium.schools).forEach(([n, d]) => add('rule', n, 'School of magic', text(n, d)));
      Object.entries(D.compendium.skills).forEach(([n, d]) => add('rule', n, 'Skill', text(n, d)));
      D.compendium.magic.forEach((m) => add('item', m.n, m.t, () => Hero.openItem(() => Hero.newItem({ magic: m }), {}), { cat: 'magic', d: m.d }));
    }
    if (D.gear) {
      D.gear.gear.forEach((g) => add('item', g.n, titleCase(g.k) + (g.cp ? ' · ' + Hero.priceText(g.cp) : ''), () => Hero.openItem(() => Hero.newItem({ gear: g }), {}), { cat: g.k }));
      Object.values(D.gear.props).forEach((p) => add('rule', p.n, 'Weapon property', text(p.n, p.d)));
      D.gear.langs.forEach((l) => add('rule', l.n, 'Language', text(l.n, `${l.k} language${l.who ? '. Spoken by ' + l.who : ''}${l.sc ? '. Script: ' + l.sc : ''}.`)));
      D.gear.aligns.forEach((l) => add('rule', l.n, 'Alignment', text(l.n, l.d)));
    }
    if (R) {
      Object.values(R.conditions).forEach((c) => add('cond', c.n, 'Condition', text(c.n, c.d)));
      Object.entries(R.classes).forEach(([id, c]) => add('class', c.n, `d${c.hd} hit die`, () => classText(id)));
      Object.entries(R.races).forEach(([id, r]) => add('race', r.n, 'Race', () => raceText(id)));
    }
    (D.spells || []).forEach((s) => add('spell', s.n, `${s.lvl ? K.ord(s.lvl) + ' level' : 'Cantrip'} · ${s.school || ''}`, () => K.openSpell(s.i), { sp: s }));
    (D.monsters || []).forEach((m) => add('mon', m.n, `CR ${Core.crLabel(m.cr)} ${m.type}`, () => K.openStatBlock(m.i), { mon: m }));
    Store.allFeats().forEach((f) => add('feat', f.name, f.id && String(f.id).startsWith('srd-') ? 'Feat' : 'Homebrew feat', () => K.openFeat(f)));
    index = out.sort((a, b) => a.l.localeCompare(b.l));
    return index;
  }
  function showText(title, body, sub) {
    Sheet.open({
      title,
      wide: true,
      render: () => html`${sub ? html`<p class="hint">${sub}</p>` : ''}<div class="prose md">${K.md(String(body || '').replace(new RegExp('^#+\\s*' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\n'), ''))}</div>${S.readOnly ? '' : html`<div class="btn-row"><button type="button" class="btn btn-sm btn-ghost" data-act="chat">Put in chat</button></div>`}`,
      act: () => {
        A.log({ kind: 'chat', who: S.me.nick || 'Someone', text: cut(`**${title}**\n${body}`, 3500) });
        toast('It’s in the chat.');
      },
    });
  }
  function classText(id) {
    const go = () => {
      const c = D.rules.classes[id];
      const lines = [`Hit die: d${c.hd}. Saving throws: ${listOf(c.saves).map((x) => Core.ABIL_NAME[x]).join(' and ')}.`];
      listOf(c.levels).forEach((l) => listOf(l.feats).forEach((f) => {
        const x = D.features[f];
        if (x) lines.push(`#### ${K.ord(l.lvl)} level: ${x.n}`, String(x.d || ''));
      }));
      showText(c.n, lines.join('\n\n'));
    };
    if (D.features) go();
    else Store.loadData('features').then(go).catch(() => toast('Couldn’t load the class. Check your connection.', 'warn'));
  }
  function raceText(id) {
    const r = D.rules.races[id];
    const g = (D.gear && D.gear.races[id]) || {};
    const lines = [];
    if (g.age) lines.push(g.age, '');
    if (g.align) lines.push(g.align, '');
    if (g.size) lines.push(g.size, '');
    if (r.speed) lines.push(`Speed: ${r.speed} ft`, '');
    listOf(r.traits).forEach((t) => {
      const x = typeof t === 'string' ? D.rules.traits[t] : t;
      if (x) lines.push(`#### ${x.n}`, Array.isArray(x.d) ? x.d.join('\n\n') : x.d || '');
    });
    showText(r.n, lines.join('\n'));
  }
  function rules() {
    ['spells', 'monsters', 'gear', 'compendium'].forEach((k) => !D[k] && Store.loadData(k).catch(() => {}));
    const all = buildIndex();
    const q = T.q.toLowerCase().trim();
    let list = all.filter((x) => T.kind === 'all' || x.k === T.kind);
    if (T.kind === 'spell') list = list.filter((x) => (T.lvl === '' || x.sp.lvl === Number(T.lvl)) && (!T.sch || x.sp.school === T.sch) && (!T.cls || listOf(x.sp.classes || x.sp.cls).some((c) => norm(c) === norm(T.cls))) && (!T.rit || x.sp.rit || x.sp.ritual) && (!T.conc || x.sp.conc));
    if (T.kind === 'mon') list = list.filter((x) => (T.cr === '' || x.mon.cr === Number(T.cr)) && (!T.mtype || x.mon.type === T.mtype));
    if (T.kind === 'item') list = list.filter((x) => !T.icat || x.cat === T.icat);
    if (q) {
      const name = list.filter((x) => x.l.includes(q)).sort((a, b) => (a.l.startsWith(q) ? 0 : 1) - (b.l.startsWith(q) ? 0 : 1));
      const inText = q.length > 3 ? list.filter((x) => !x.l.includes(q) && x.d && String(x.d).toLowerCase().includes(q)) : [];
      list = name.concat(inText);
    } else if (T.kind === 'all') list = [];
    const sel = (id, label, opts, cur) => html`<label class="field"><span>${label}</span><select id="${id}">${opts.map(([v, l]) => html`<option value="${v}" ${String(cur == null ? '' : cur) === String(v) ? 'selected' : ''}>${l}</option>`)}</select></label>`;
    const schools = D.compendium ? Object.keys(D.compendium.schools) : [];
    return html`<input type="search" id="ruQ" value="${T.q}" placeholder="Search rules, spells, monsters, items…" aria-label="Search the rules" autocomplete="off">
      <div class="chips">${KINDS.map(([k, l]) => html`<button type="button" class="chip" data-act="ru-k" data-k="${k}" aria-pressed="${T.kind === k}">${l}</button>`)}</div>
      ${T.kind === 'spell' ? html`<div class="grid3">${sel('ruLvl', 'Level', [['', 'Any'], [0, 'Cantrip']].concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, n])), T.lvl)}${sel('ruCls', 'Class', [['', 'Any']].concat(D.rules ? Object.values(D.rules.classes).map((c) => [c.n, c.n]) : []), T.cls)}${sel('ruSch', 'School', [['', 'Any']].concat(schools.map((x) => [x, x])), T.sch)}</div><div class="chips"><button type="button" class="chip" data-act="ru-f" data-k="rit" aria-pressed="${!!T.rit}">Rituals</button><button type="button" class="chip" data-act="ru-f" data-k="conc" aria-pressed="${!!T.conc}">Concentration</button></div>` : ''}
      ${T.kind === 'mon' && D.monsters ? html`<div class="grid2">${sel('ruCr', 'Challenge', [['', 'Any']].concat([...new Set(D.monsters.map((m) => m.cr))].sort((a, b) => a - b).map((c) => [c, Core.crLabel(c)])), T.cr)}${sel('ruMt', 'Type', [['', 'Any']].concat([...new Set(D.monsters.map((m) => m.type))].sort().map((x) => [x, titleCase(x)])), T.mtype)}</div>` : ''}
      ${T.kind === 'item' ? html`<div class="chips">${[['', 'All'], ['weapon', 'Weapons'], ['armor', 'Armor'], ['gear', 'Gear'], ['tool', 'Tools'], ['mount', 'Mounts'], ['magic', 'Magic']].map(([k, l]) => html`<button type="button" class="chip" data-act="ru-ic" data-k="${k}" aria-pressed="${(T.icat || '') === k}">${l}</button>`)}</div>` : ''}
      ${!q && T.kind === 'all' ? html`<p class="hint">Everything in the free 5e rules (SRD 5.1), plus this table’s homebrew: ${all.length.toLocaleString()} entries. Type a word or pick a kind.</p>` : html`<p class="hint">${plural(list.length, 'result')}</p>
      <div class="list">${list.slice(0, T.n).map((x) => html`<div class="row"><button type="button" class="main bare" data-act="ru-open" data-i="${all.indexOf(x)}"><span class="title">${x.n}</span><span class="sub">${x.s}</span></button>${x.k === 'mon' && S.dm ? html`<button type="button" class="btn btn-sm" data-act="ru-place" data-i="${all.indexOf(x)}">${icon('target')} Map</button>` : ''}</div>`)}</div>
      ${list.length > T.n ? html`<button type="button" class="btn btn-ghost" data-act="ru-more">Show more</button>` : ''}`}`;
  }

  /* ----------------------------------------------------------- macros */
  function macros() {
    const list = Chat.macroList();
    const off = LS.get('tt.barOff', []);
    return html`<div class="btn-row">${S.readOnly ? '' : html`<button type="button" class="btn btn-primary btn-sm" data-act="mc-new">${icon('plus')} New macro</button>`}<button type="button" class="btn btn-ghost btn-sm" data-act="mc-help">What macros can do</button></div>
      ${list.length ? html`<div class="list">${list.map((m, i) => html`<div class="row"><span class="disc sm" style="--c:${safeColor(m.color) || '#d9a647'}">${icon('sparkle')}</span><button type="button" class="main bare" data-act="mc-edit" data-id="${m.id}"><span class="title">${m.name || 'Macro'}</span><span class="sub">${m.by !== S.me.pk ? 'From ' + Chat.nameOf(m.by) + ' · ' : m.vis === 'all' ? 'Shared · ' : ''}${cut(m.text, 90)}</span></button>
        ${m.by === S.me.pk ? html`<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="mc-up" data-id="${m.id}" aria-label="Move ${m.name} up" ${i ? '' : 'disabled'}>↑</button>` : html`<button type="button" class="chip" data-act="mc-bar" data-id="${m.id}" aria-pressed="${m.bar && !off.includes(m.id)}">In bar</button>`}
        <button type="button" class="btn btn-sm" data-act="mc-run" data-id="${m.id}">Run</button></div>`)}</div>`
        : html`<div class="empty"><h3>No macros yet</h3><p class="hint">A macro saves something you often roll or say, like an attack with its damage, and puts it one tap away on the map.</p></div>`}`;
  }
  function editMacro(id) {
    const m = id ? S.macros.get(id) : null;
    const st = Object.assign({ name: '', text: '', bar: 1, tok: 0, vis: 'me', color: '#d9a647' }, m || {});
    const own = !m || m.by === S.me.pk;
    const read = () => {
      const n = $('#mcName');
      if (n) st.name = n.value;
      const t = $('#mcText');
      if (t) st.text = t.value;
    };
    Sheet.open({
      title: own ? (m ? 'Edit macro' : 'New macro') : m.name || 'Macro',
      wide: true,
      render: () => html`<label class="field"><span>Name</span><input type="text" id="mcName" maxlength="40" value="${st.name}" placeholder="Longsword" ${own ? '' : 'readonly'}></label>
        <label class="field"><span>What it does, one command a line</span><textarea id="mcText" rows="6" maxlength="6000" placeholder="/em swings a longsword&#10;1d20+@{str_mod}+@{pb} to hit&#10;1d8+@{str_mod} slashing" ${own ? '' : 'readonly'}>${st.text}</textarea></label>
        ${own ? html`<div class="chips"><button type="button" class="chip" data-act="t" data-k="bar" aria-pressed="${!!st.bar}">Show in the macro bar</button><button type="button" class="chip" data-act="t" data-k="tok" aria-pressed="${!!st.tok}">Show on selected tokens</button><button type="button" class="chip" data-act="v" aria-pressed="${st.vis === 'all'}">Everyone can use it</button></div>
        <div class="field"><span>Color</span><div class="swatches">${['#d9a647'].concat(Store.PALETTE).map((c) => html`<button type="button" class="swatch" style="--c:${c}" data-act="c" data-c="${c}" aria-pressed="${st.color === c}" aria-label="Color ${c}"></button>`)}</div></div>` : ''}
        <div class="btn-row"><button type="button" class="btn" data-act="try">Try it (only you see it)</button><button type="button" class="btn btn-ghost" data-act="help">Help</button>${m && own ? html`<button type="button" class="btn btn-danger" data-act="del">${icon('trash')} Delete</button>` : ''}${m && !own ? html`<button type="button" class="btn" data-act="copy">Make my own copy</button>` : ''}${own ? html`<button type="button" class="btn btn-primary" data-act="save">${icon('check')} Save</button>` : ''}</div>`,
      act(a, b, e, draw) {
        read();
        if (a === 't') st[b.dataset.k] = st[b.dataset.k] ? 0 : 1;
        if (a === 'v') st.vis = st.vis === 'all' ? 'me' : 'all';
        if (a === 'c') st.color = b.dataset.c;
        if (a === 'help') return Chat.helpSheet();
        if (a === 'try') {
          const was = Chat.C.self;
          Sheet.close(true);
          Chat.C.self = 1;
          Chat.send(st.text).then(() => {
            Chat.C.self = was;
            K.show('log');
          });
          return;
        }
        if (a === 'copy') {
          A.put('macros', null, { name: st.name, text: st.text, bar: 1, tok: 0, vis: 'me', color: st.color });
          Sheet.close(true);
          return toast('Copied to your own macros.');
        }
        if (a === 'del') return confirmSheet(`Delete “${m.name}”?`, 'It goes away for everyone who uses it.', 'Delete', () => A.remove('macros', m.id));
        if (a === 'save') {
          if (!st.name.trim()) return toast('Give the macro a name first.', 'warn');
          if (!st.text.trim()) return toast('Type what the macro does first.', 'warn');
          const doc = { name: cut(st.name.trim(), 40), text: cut(st.text, 6000), bar: st.bar ? 1 : 0, tok: st.tok ? 1 : 0, vis: st.vis === 'all' ? 'all' : 'me', color: safeColor(st.color) || '#d9a647', ord: m ? m.ord || 0 : Date.now() };
          if (m) A.patch('macros', m.id, doc);
          else A.put('macros', null, doc);
          Sheet.close(true);
          return toast('Macro saved.');
        }
        draw();
      },
    });
  }

  /* ------------------------------------------------------------ cards */
  const SUITS = [['♠', 'Spades'], ['♥', 'Hearts'], ['♦', 'Diamonds'], ['♣', 'Clubs']];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const stdDeck = (jokers) => SUITS.flatMap(([s]) => RANKS.map((r) => ({ id: r + s, n: r, s }))).concat(jokers ? [{ id: 'jk1', n: 'Joker', s: '★' }, { id: 'jk2', n: 'Joker', s: '☆' }] : []);
  // for a kinder table: anyone can play one of these without saying why
  const SAFETY = [['Stop', 'Stop this scene now. No reason needed.'], ['Skip ahead', 'Jump past this part and carry on after it.'], ['Slow down', 'This is moving too fast. Take a breath.'], ['Softer', 'Keep going, with less detail.'], ['More of this', 'This is great. Stay with it.'], ['Check in', 'Ask everyone how they are doing.'], ['Break', 'Take five minutes.'], ['Talk later', 'Let’s talk about this after the game.']];
  const cardOf = (deck, id) => listOf(deck && deck.cards).find((c) => c && c.id === id) || null;
  const leftOf = (d) => (Array.isArray(d.left) ? d.left.filter((x) => cardOf(d, x)) : listOf(d.cards).map((c) => c.id));
  const cardSnap = (c) => (c ? Object.assign({ n: c.n }, c.s ? { s: c.s } : {}, c.t ? { t: c.t } : {}, c.ref ? { ref: c.ref } : {}) : null);
  function cardHtml(c, big) {
    if (!isObj(c)) return html`<span class="pcard back" aria-label="Face-down card"></span>`;
    const red = c.s === '♥' || c.s === '♦' || c.s === '☆';
    if (c.s) return html`<span class="pcard std ${red ? 'red' : ''}" aria-label="${c.n} ${(SUITS.find((x) => x[0] === c.s) || [])[1] || ''}"><b>${c.n === 'Joker' ? 'J' : c.n}</b><i>${c.s}</i></span>`;
    return html`<span class="pcard own ${big ? 'big' : ''}">${c.ref ? picImg(c.ref) : ''}<b>${c.n || 'Card'}</b>${big && c.t ? html`<span class="ct">${c.t}</span>` : ''}</span>`;
  }
  const cardName = (c) => (c.s && c.n !== 'Joker' ? c.n + c.s : c.n || 'a card');
  const handOf = (pk) => {
    const h = S.hands.get(pk);
    return Object.entries((h && isObj(h.cards) && h.cards) || {}).filter(([, v]) => isObj(v)).map(([key, v]) => ({ key, k: v.k, c: v.c, card: cardOf(S.decks.get(v.k), v.c) }));
  };
  const handCount = (pk) => {
    const h = S.hands.get(pk);
    return h ? (h.n != null ? h.n : handOf(pk).length) : 0;
  };
  function giveTo(pk, list) {
    const cards = {};
    list.forEach((x) => (cards[Store.uid('k')] = { k: x.k, c: x.c }));
    if (S.hands.has(pk)) A.patch('hands', pk, { cards });
    else Store.W.set('hands/' + pk, { owner: pk, cards });
  }
  const dropFrom = (pk, key) => A.patch('hands', pk, { cards: { [key]: 0 } });
  // the pile isn't kept in an order anyone could peek at: each draw is made at random from what's left
  async function takeRandom(d, n) {
    let out = [];
    const pick = (now) => {
      let left = leftOf(now).slice();
      out = [];
      for (let i = 0; i < n; i++) {
        if (!left.length) break;
        const c = left[Core.rollDie(left.length) - 1];
        out.push(c);
        if (!d.inf) left = left.filter((x) => x !== c);
      }
      return out.length ? { left } : null;
    };
    if (d.inf) pick(d);
    else {
      const ok = await A.swap('decks', d.id, pick);
      if (!ok) return ok === null ? null : []; // null: no connection, and they know
    }
    return out;
  }
  const say = (label, extra) => A.log(Object.assign({ kind: 'sys', who: S.me.nick || 'Someone', label }, extra || {}));
  const meN = () => S.me.nick || 'Someone';
  async function draw(d, n) {
    if (!S.dm && !d.open) return toast('The DM deals from this deck.', 'warn'), false;
    const got = await takeRandom(d, n || 1);
    if (!got) return false;
    if (!got.length) return toast('That deck has run out. Shuffle the used cards back in.', 'warn'), false;
    giveTo(S.me.pk, got.map((c) => ({ k: d.id, c })));
    say(`${meN()} draws ${got.length === 1 ? 'a card' : plural(got.length, 'card')} from ${d.name}.`);
    if (window.Sound) Sound.blip('card');
    toast(`You drew ${got.map((c) => cardName(cardOf(d, c))).join(', ')}.`);
    return true;
  }
  async function turnUp(d) {
    const got = await takeRandom(d, 1);
    if (!got) return;
    const [c] = got;
    if (!c) return toast('That deck has run out. Shuffle the used cards back in.', 'warn');
    const card = cardOf(d, c);
    A.log({ kind: 'card', who: Chat.speaker().who, label: `${d.name}: ${cardName(card)}`, card: cardSnap(card) });
    used(d, [c]);
    if (window.Sound) Sound.blip('card');
    toast(`${cardName(card)}. It’s in the chat.`);
  }
  function drawByName(n) {
    const list = [...S.decks.values()].filter((d) => S.dm || d.vis !== 'dm');
    const d = n ? list.find((x) => norm(x.name) === norm(n)) : list[0];
    return d ? draw(d, 1) : (toast(n ? `There’s no deck called “${n}”.` : 'There are no decks yet.', 'warn'), false);
  }
  const used = (d, ids) => !d.inf && A.swap('decks', d.id, (now) => ({ disc: listOf(now.disc).concat(ids) }));
  function playCard(x, how) {
    const d = S.decks.get(x.k);
    if (!x.card) return dropFrom(S.me.pk, x.key);
    if (how === 'chat') {
      A.log({ kind: 'card', who: Chat.speaker().who, label: `Plays ${cardName(x.card)}`, card: cardSnap(x.card) });
      if (window.Sound) Sound.blip('card');
    }
    if (how === 'map') cardToMap(x.card);
    if (how !== 'keep') {
      dropFrom(S.me.pk, x.key);
      if (d && (S.dm || d.open)) used(d, [x.c]);
    }
  }
  // a card as a picture for the map
  async function cardPicture(c) {
    const W = 200;
    const H = 280;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    const r = 16;
    g.beginPath();
    g.moveTo(r, 0);
    g.arcTo(W, 0, W, H, r);
    g.arcTo(W, H, 0, H, r);
    g.arcTo(0, H, 0, 0, r);
    g.arcTo(0, 0, W, 0, r);
    g.closePath();
    g.clip();
    g.fillStyle = c ? '#f6f0df' : '#5b2333';
    g.fillRect(0, 0, W, H);
    g.lineWidth = 8;
    g.strokeStyle = c ? '#b99b5b' : '#d9a647';
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (!c) {
      g.lineWidth = 3;
      for (let i = 0; i < 5; i++) g.strokeRect(24 + i * 14, 24 + i * 20, W - 48 - i * 28, H - 48 - i * 40);
    } else if (c.s) {
      g.fillStyle = ['♥', '♦', '☆'].includes(c.s) ? '#b3202a' : '#1c1a17';
      g.font = '700 46px Georgia, serif';
      g.fillText(c.n === 'Joker' ? 'J' : c.n, 38, 40);
      g.font = '110px Georgia, serif';
      g.fillText(c.s, W / 2, H / 2 + 12);
      g.save();
      g.translate(W - 38, H - 40);
      g.rotate(Math.PI);
      g.font = '700 46px Georgia, serif';
      g.fillText(c.n === 'Joker' ? 'J' : c.n, 0, 0);
      g.restore();
    } else {
      let y = 40;
      if (c.ref) {
        const m = S.maps.get(c.ref.mapId) || (await Store.fetchMap(c.ref));
        if (m && m.url) {
          const img = new Image();
          await new Promise((res) => {
            img.onload = img.onerror = res;
            img.src = m.url;
          });
          if (img.naturalWidth) {
            const k = Math.min((W - 24) / img.naturalWidth, 170 / img.naturalHeight);
            g.drawImage(img, (W - img.naturalWidth * k) / 2, 14, img.naturalWidth * k, img.naturalHeight * k);
          }
        }
        y = 206;
      }
      g.fillStyle = '#1c1a17';
      const wrap = (t, size, max) => {
        g.font = size;
        const out = [];
        String(t || '').split(/\s+/).forEach((w) => {
          const cur = out[out.length - 1];
          if (cur != null && g.measureText(cur + ' ' + w).width < W - 28) out[out.length - 1] = cur + ' ' + w;
          else out.push(w);
        });
        return out.slice(0, max);
      };
      wrap(c.n, '700 22px Georgia, serif', 2).forEach((l) => {
        g.fillText(l, W / 2, y);
        y += 26;
      });
      if (!c.ref) wrap(c.t, '16px Georgia, serif', 9).forEach((l) => {
        g.fillText(l, W / 2, (y += 20));
      });
    }
    return cv.toDataURL('image/png').length < 90000 ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.8);
  }
  function cardToMap(c) {
    return Promise.all([Store.Act.ensureScene(), cardPicture(c)]).then(([scene, src]) => {
      const g = Board.x.grid.size;
      const [x, y] = Board.x.cellCenter(...Board.viewCenterCell());
      const w = g * 1.4;
      A.addObj({ scene, k: 'img', src, x: Math.round(x - w / 2 + (Math.random() - 0.5) * g), y: Math.round(y - w * 0.7 + (Math.random() - 0.5) * g), w: Math.round(w), h: Math.round(w * 1.4), ly: 'tok', name: c ? cut(cardName(c), 40) : 'Card' });
      K.show('table');
    });
  }
  function cards() {
    const decks = [...S.decks.values()].filter((d) => S.dm || d.vis !== 'dm').sort(byName('name'));
    const mine = handOf(S.me.pk);
    const others = [...Chat.people()].filter(([pk]) => pk !== S.me.pk && handCount(pk));
    return html`<div class="card"><div class="card-title"><h3>Your hand</h3><span class="small muted">${mine.length}</span></div>${mine.length ? html`<div class="hand">${mine.map((x) => html`<button type="button" class="bare" data-act="cd-mine" data-k="${x.key}">${cardHtml(x.card)}</button>`)}</div>` : html`<p class="hint">No cards. Draw one from a deck below.</p>`}
        ${others.length ? html`<p class="hint">${others.map(([pk, n]) => `${n}: ${plural(handCount(pk), 'card')}`).join(' · ')}</p>` : ''}</div>
      ${decks.map((d) => {
        const left = leftOf(d).length;
        return html`<div class="card"><div class="card-title"><h3>${d.name || 'Deck'}</h3><span class="small muted">${d.inf ? 'endless' : `${left} left · ${plural(listOf(d.disc).length, 'used card')}`}</span></div>
          <div class="btn-row">${S.dm || d.open ? html`<button type="button" class="btn btn-sm btn-primary" data-act="cd-draw" data-id="${d.id}">${icon('cards')} Draw</button><button type="button" class="btn btn-sm" data-act="cd-turn" data-id="${d.id}">Turn one over</button><button type="button" class="btn btn-sm btn-ghost" data-act="cd-shuf" data-id="${d.id}">Shuffle used in</button>` : html`<span class="small muted">The DM deals from this deck.</span>`}
          ${S.dm ? html`<button type="button" class="btn btn-sm" data-act="cd-deal" data-id="${d.id}">Deal…</button><button type="button" class="btn btn-sm btn-ghost" data-act="cd-back" data-id="${d.id}">Take all back</button><button type="button" class="btn btn-sm btn-ghost" data-act="cd-edit" data-id="${d.id}">${icon('edit')} Deck</button>` : ''}</div></div>`;
      })}
      ${S.dm ? html`<div class="btn-row"><button type="button" class="btn btn-sm" data-act="cd-new" data-v="std">${icon('plus')} Playing cards</button><button type="button" class="btn btn-sm" data-act="cd-new" data-v="safe">Safety cards</button><button type="button" class="btn btn-sm" data-act="cd-new" data-v="own">Your own deck</button></div>` : decks.length ? '' : html`<p class="hint">The DM hasn’t set out any decks yet.</p>`}`;
  }
  function mineSheet(key) {
    const x = handOf(S.me.pk).find((y) => y.key === key);
    if (!x) return;
    const ppl = [...Chat.people()].filter(([pk]) => pk !== S.me.pk);
    Sheet.open({
      title: x.card ? cardName(x.card) : 'Card',
      render: () => html`<div class="hand">${cardHtml(x.card, true)}</div>
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="chat">Play it</button><button type="button" class="btn" data-act="map">Put it on the map</button><button type="button" class="btn" data-act="down">Face down on the map</button><button type="button" class="btn btn-ghost" data-act="disc">Discard</button></div>
        ${ppl.length ? html`<div class="field"><span>Give it to</span><div class="chips">${ppl.map(([pk, n]) => html`<button type="button" class="chip" data-act="give" data-p="${pk}">${n}</button>`)}</div></div>` : ''}`,
      act(a, b) {
        Sheet.close(true);
        if (a === 'give') {
          giveTo(b.dataset.p, [x]);
          dropFrom(S.me.pk, x.key);
          return say(`${meN()} hands ${Chat.nameOf(b.dataset.p)} a card.`);
        }
        if (a === 'down') {
          cardToMap(null);
          toast('It lies face down. The card stays in your hand until you turn it up with “Put it on the map”.');
          return say(`${meN()} lays a card face down.`);
        }
        playCard(x, a);
      },
    });
  }
  function dealSheet(id) {
    const st = { n: 1, to: new Set([...Chat.people().keys()].filter((p) => p !== S.me.pk)) };
    Sheet.open({
      title: 'Deal cards',
      render: () => html`<div class="field"><span>Cards each</span><div class="stepper"><button type="button" data-act="n" data-d="-1">−</button><span class="val num">${st.n}</span><button type="button" data-act="n" data-d="1">+</button></div></div>
        <div class="field"><span>To</span><div class="chips">${[...Chat.people()].map(([p, n]) => html`<button type="button" class="chip" data-act="p" data-p="${p}" aria-pressed="${st.to.has(p)}">${n}</button>`)}</div></div>
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="go">Deal</button>${S.init.size ? html`<button type="button" class="btn" data-act="init">Deal the turn order</button>` : ''}</div>${S.init.size ? html`<p class="hint">“Deal the turn order” turns over a card for everyone in it and sorts them, highest first (playing cards: ace high, ties by suit).</p>` : ''}`,
      async act(a, b, e, redraw) {
        const d = S.decks.get(id);
        if (!d) return Sheet.close(true);
        if (st.busy) return;
        st.busy = a === 'go' || a === 'init';
        if (a === 'n') st.n = Math.max(1, Math.min(20, st.n + Number(b.dataset.d)));
        if (a === 'p') st.to.has(b.dataset.p) ? st.to.delete(b.dataset.p) : st.to.add(b.dataset.p);
        if (a === 'go') {
          const to = [...st.to];
          const got = await takeRandom(d, st.n * to.length);
          st.busy = false;
          if (!got) return;
          if (got.length < st.n * to.length) toast('The deck ran out before everyone had their cards.', 'warn');
          to.forEach((p, i) => {
            const mine = got.filter((_, k) => k % to.length === i);
            if (mine.length) giveTo(p, mine.map((c) => ({ k: d.id, c })));
          });
          if (got.length) say(`${meN()} deals ${st.n === 1 ? 'a card' : plural(st.n, 'card')} each from ${d.name}.`);
          if (window.Sound) Sound.blip('card');
          return Sheet.close(true);
        }
        if (a === 'init') {
          const list = [...S.init.values()];
          const got = await takeRandom(d, list.length);
          st.busy = false;
          if (!got) return;
          const worth = (cid, i) => {
            const c = cardOf(d, cid);
            const r = RANKS.indexOf(c && c.n);
            return c && c.s ? (c.n === 'Joker' ? 60 : (r === 0 ? 14 : r + 1) * 4 + 3 - SUITS.findIndex((x) => x[0] === c.s)) : got.length - i;
          };
          list.forEach((en, i) => got[i] && A.initPatch(en.id, { val: worth(got[i], i) }));
          used(S.decks.get(id), got);
          const shown = list.map((en, i) => got[i] && [worth(got[i], i), en.hidden ? '' : `${UI.initVisual(en).name}: ${cardName(cardOf(d, got[i]))}`]).filter(Boolean).sort((x, y) => y[0] - x[0]).map((x) => x[1]).filter(Boolean);
          say('Turn order by cards. ' + shown.join(', ') + '.');
          return Sheet.close(true);
        }
        redraw();
      },
    });
  }
  function deckSheet(id, seed) {
    const d = id ? S.decks.get(id) : null;
    const st = seed || { name: (d && d.name) || 'My deck', cards: d ? Store.clone(d.cards) : [], open: d ? d.open : 1, inf: d ? d.inf : 0, vis: (d && d.vis) || 'all', text: '' };
    const read = () => {
      const n = $('#dkName');
      if (n) st.name = n.value;
      document.querySelectorAll('[data-dk]').forEach((el) => {
        const [i, k] = el.dataset.dk.split('.');
        if (st.cards[i]) st.cards[i][k] = el.value;
      });
    };
    Sheet.open({
      title: d ? 'Deck' : 'New deck',
      wide: true,
      live: ['maps'],
      render: () => html`<label class="field"><span>Name</span><input type="text" id="dkName" maxlength="40" value="${st.name}"></label>
        <div class="chips"><button type="button" class="chip" data-act="t" data-k="open" aria-pressed="${!!st.open}">Players may draw</button><button type="button" class="chip" data-act="t" data-k="inf" aria-pressed="${!!st.inf}">Endless (cards never run out)</button><button type="button" class="chip" data-act="v" aria-pressed="${st.vis !== 'dm'}">Players see the deck</button></div>
        <label class="field"><span>Add many cards at once: one a line, “Name: text”</span><textarea id="dkMany" rows="3" placeholder="The Star: Hope returns.&#10;The Tower: Something falls."></textarea></label>
        <div class="btn-row"><button type="button" class="btn btn-sm" data-act="many">${icon('plus')} Add these</button><button type="button" class="btn btn-sm" data-act="one">${icon('plus')} One card</button><label class="btn btn-sm">${icon('upload')} From pictures<input type="file" id="dkPics" accept="image/*" multiple class="sr"></label></div>
        <p class="hint">${plural(st.cards.length, 'card')}</p>
        <div class="list">${st.cards.some((c) => c.s) ? html`<div class="hand">${st.cards.map((c) => cardHtml(c))}</div>` : st.cards.slice(0, 200).map((c, i) => html`<div class="row">${c.ref ? html`<span class="mini-pic">${picImg(c.ref)}</span>` : ''}<span class="main" style="display:grid;gap:6px"><input type="text" data-dk="${i}.n" id="dk${i}n" maxlength="60" value="${c.n || ''}" aria-label="Card name"><input type="text" data-dk="${i}.t" id="dk${i}t" maxlength="400" value="${c.t || ''}" placeholder="Text" aria-label="Card text"></span><button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="rm" data-i="${i}" aria-label="Remove ${c.n}">${icon('trash')}</button></div>`)}</div>
        <div class="btn-row end">${d ? html`<button type="button" class="btn btn-danger" data-act="del">${icon('trash')} Delete deck</button>` : ''}<button type="button" class="btn btn-primary" data-act="save">${icon('check')} Save deck</button></div>`,
      act(a, b, e, redraw) {
        read();
        if (a === 't') st[b.dataset.k] = st[b.dataset.k] ? 0 : 1;
        if (a === 'v') st.vis = st.vis === 'dm' ? 'all' : 'dm';
        if (a === 'one') st.cards.push({ id: Store.uid('c'), n: 'New card', t: '' });
        if (a === 'rm') st.cards.splice(Number(b.dataset.i), 1);
        if (a === 'many') {
          String($('#dkMany').value || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 300).forEach((l) => {
            const j = l.indexOf(':');
            st.cards.push({ id: Store.uid('c'), n: cut(j > 0 ? l.slice(0, j) : l, 60).trim(), t: j > 0 ? cut(l.slice(j + 1).trim(), 400) : '' });
          });
        }
        if (a === 'del') return confirmSheet(`Delete ${d.name}?`, 'Cards from it in people’s hands go too.', 'Delete deck', () => {
          takeBack(d);
          A.remove('decks', d.id);
        });
        if (a === 'save') {
          if (!st.cards.length) return toast('Add some cards first.', 'warn');
          const doc = { name: cut(st.name.trim(), 40) || 'Deck', cards: st.cards.slice(0, 500), open: st.open ? 1 : 0, inf: st.inf ? 1 : 0, vis: st.vis === 'dm' ? 'dm' : 'all' };
          const known = new Set(d ? listOf(d.cards).map((c) => c.id) : []);
          if (d) A.patch('decks', d.id, Object.assign(doc, { left: leftOf(d).concat(doc.cards.filter((c) => !known.has(c.id)).map((c) => c.id)) }));
          else A.put('decks', null, Object.assign(doc, { left: doc.cards.map((c) => c.id), disc: [] }));
          Sheet.close(true);
          return toast('Deck saved.');
        }
        redraw();
      },
      async change(t, redraw) {
        if (t.id !== 'dkPics' || !t.files.length) return;
        read();
        toast(`Adding ${plural(t.files.length, 'picture')}…`);
        for (const f of [...t.files].slice(0, 80)) {
          try {
            const p = await Store.preparePicture(f, 700, 150000);
            const ref = await Store.storeBlob(p.blob, null, p.mime);
            st.cards.push({ id: Store.uid('c'), n: bare(f.name) || 'Card', t: '', ref });
          } catch (er) {
            toast(er.message || 'That picture couldn’t be used.', 'warn');
          }
        }
        if (redraw) redraw();
      },
    });
  }
  function takeBack(d) {
    S.hands.forEach((h, pk) => {
      const off = {};
      Object.entries(isObj(h.cards) ? h.cards : {}).forEach(([k, v]) => isObj(v) && v.k === d.id && (off[k] = 0));
      if (Object.keys(off).length) A.patch('hands', pk, { cards: off });
    });
    A.patch('decks', d.id, { left: listOf(d.cards).map((c) => c.id), disc: [] });
  }
  function newDeck(kind) {
    if (kind === 'own') return deckSheet(null);
    const cardsL = kind === 'std' ? stdDeck(false) : SAFETY.map(([n, t], i) => ({ id: 's' + i, n, t }));
    A.put('decks', null, { name: kind === 'std' ? 'Playing cards' : 'Safety cards', cards: cardsL, left: cardsL.map((c) => c.id), disc: [], open: 1, inf: kind === 'safe' ? 1 : 0, vis: 'all' });
  }

  /* ------------------------------------------------------ roll tables */
  function rollTable(t) {
    const r = Dice5.pickRow(t.rows);
    if (!r) return toast('That table is empty.', 'warn');
    K.postRoll({ who: Chat.speaker().who, label: t.name || 'Table', rolls: [{ l: '', e: '1t[' + (t.name || '') + ']', t: 0, p: [], w: [cut(r.t, 1500)] }] });
  }
  function tables() {
    const list = [...S.rolltables.values()].filter((t) => S.dm || vis(t)).sort(byName('name'));
    return html`${S.dm ? html`<div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="rt-new">${icon('plus')} New table</button></div>` : ''}
      ${list.length ? html`<div class="list">${list.map((t) => html`<div class="row"><button type="button" class="main bare" data-act="${S.dm ? 'rt-edit' : 'rt-roll'}" data-id="${t.id}"><span class="title">${t.name || 'Table'}</span><span class="sub">${plural(listOf(t.rows).length, 'row')}</span></button>${S.dm ? visChip('rolltables', t) : ''}<button type="button" class="btn btn-sm" data-act="rt-roll" data-id="${t.id}">${icon('d20')} Roll</button></div>`)}</div>`
        : html`<div class="empty"><h3>No roll tables</h3><p class="hint">${S.dm ? 'Wandering monsters, weather, rumours: write the rows, give the likelier ones more weight, and roll.' : 'The DM hasn’t shared any tables.'}</p></div>`}`;
  }
  function tableSheet(id) {
    const t = id ? S.rolltables.get(id) : null;
    const st = { name: (t && t.name) || '', vis: (t && t.vis) || 'dm', text: t ? listOf(t.rows).map((r) => (Number(r.w) > 1 ? r.w + ': ' : '') + r.t).join('\n') : '' };
    Sheet.open({
      title: t ? 'Roll table' : 'New roll table',
      wide: true,
      render: () => html`<label class="field"><span>Name</span><input type="text" id="rtName" maxlength="60" value="${st.name}" placeholder="Forest encounters"></label>
        <label class="field"><span>One result a line. “3: Goblins” makes it three times as likely.</span><textarea id="rtText" rows="12" maxlength="60000" placeholder="3: Nothing but wind&#10;2: Goblins [[2d4]]&#10;A lost merchant">${st.text}</textarea></label>
        <button type="button" class="chip" data-act="v" aria-pressed="${st.vis === 'all'}">Players can roll on it</button>
        <p class="hint">Use it anywhere as 1t[${st.name || 'its name'}].</p>
        <div class="btn-row end">${t ? html`<button type="button" class="btn btn-danger" data-act="del">${icon('trash')} Delete</button>` : ''}<button type="button" class="btn btn-primary" data-act="save">${icon('check')} Save</button></div>`,
      act(a, b, e, redraw) {
        st.name = $('#rtName').value;
        st.text = $('#rtText').value;
        if (a === 'v') {
          st.vis = st.vis === 'all' ? 'dm' : 'all';
          return redraw();
        }
        if (a === 'del') return confirmSheet(`Delete “${t.name}”?`, 'The table goes away for everyone.', 'Delete', () => A.remove('rolltables', t.id));
        // "1-3 Goblins" and "1–3. Goblins" (as copied from a list) count as weight too
        const rows = st.text.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 1000).map((l) => {
          const m = /^(\d{1,4})\s*:\s*(.+)$/.exec(l);
          const r = /^(\d{1,3})\s*[-–]\s*(\d{1,3})[.):\s]\s*(.+)$/.exec(l);
          if (r && Number(r[2]) >= Number(r[1])) return { t: cut(r[3], 1500), w: Number(r[2]) - Number(r[1]) + 1 };
          return m ? { t: cut(m[2], 1500), w: Math.max(1, Number(m[1])) } : { t: cut(l, 1500), w: 1 };
        });
        if (!st.name.trim()) return toast('Give the table a name first.', 'warn');
        if (!rows.length) return toast('Write at least one result.', 'warn');
        const doc = { name: cut(st.name.trim(), 60).replace(/[[\]]/g, ''), rows, vis: st.vis };
        if (t) A.patch('rolltables', t.id, doc);
        else A.put('rolltables', null, doc);
        Sheet.close(true);
        toast('Table saved.');
      },
    });
  }

  /* ------------------------------------------------------------ shops */
  const cpOf = (coins) => Hero.COINS.reduce((a, [k, , v]) => a + Hero.cleanQty((coins || {})[k]) * v, 0);
  // pay from a purse: small coins first, change comes back in gold, silver and copper
  const purseText = (cp) => [[Math.floor(cp / 100).toLocaleString('en-US'), 'gp', cp >= 100], [Math.floor((cp % 100) / 10), 'sp', cp % 100 >= 10], [cp % 10, 'cp', cp % 10]].filter((x) => x[2]).map((x) => x[0] + ' ' + x[1]).join(' ') || 'no coins';
  function pay(coins, price) {
    const c = {};
    Hero.COINS.forEach(([k]) => (c[k] = Hero.cleanQty((coins || {})[k])));
    if (cpOf(c) < price) return null;
    let due = Math.max(0, Math.round(price));
    const up = Hero.COINS.slice().reverse();
    up.forEach(([k, , v]) => {
      const n = Math.min(c[k], Math.floor(due / v));
      c[k] -= n;
      due -= n * v;
    });
    if (due > 0) {
      const big = up.find(([k, , v]) => c[k] > 0 && v > due);
      if (big) {
        c[big[0]] -= 1;
        let back = big[2] - due;
        [['gp', 100], ['sp', 10], ['cp', 1]].forEach(([k, v]) => {
          c[k] += Math.floor(back / v);
          back %= v;
        });
      } else {
        // only many smaller coins are left over: count the purse out again
        let rest = cpOf(c) - due;
        Hero.COINS.forEach(([k]) => (c[k] = 0));
        [['gp', 100], ['sp', 10], ['cp', 1]].forEach(([k, v]) => {
          c[k] = Math.floor(rest / v);
          rest %= v;
        });
      }
    }
    return c;
  }
  // the price of one: what the shop says, else the rules' (arrows and the like are listed by the bundle)
  const itemCp = (it) => {
    if (it.cp != null) return Number(it.cp) || 0;
    const o = Hero.itemInfo(it);
    const cp = Number(o.cp) || 0;
    return o.g && o.g.per && !it.m && !o.f ? Math.round(cp / o.g.per) : cp;
  };
  // coins lying in a treasure: one entry, taken as a whole
  const coinList = (c) => Hero.COINS.filter(([k]) => Hero.cleanQty((c || {})[k]) > 0);
  const coinText = (c) => coinList(c).map(([k]) => Hero.cleanQty(c[k]).toLocaleString('en-US') + ' ' + k).join(' ') || 'no coins';
  const coinsItem = (c) => ({ id: Store.uid('v'), n: 'Coins', q: 1, note: '', coins: Object.fromEntries(coinList(c).map(([k]) => [k, Hero.cleanQty(c[k])])) });
  const addCoins = (a, b) => Object.fromEntries(Hero.COINS.map(([k]) => [k, Hero.cleanQty((a || {})[k]) + Hero.cleanQty((b || {})[k])]));
  // gems and art keep their full worth when sold (a shop that buys nothing still buys nothing)
  const rateFor = (it, rate) => (it.worth && rate ? 100 : rate);
  function shops() {
    const list = [...S.shops.values()].filter((x) => S.dm || vis(x)).sort(byName('name'));
    return html`${S.dm ? html`<div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="sh-rnd" data-v="chest">${icon('d20')} Random treasure</button><button type="button" class="btn btn-primary btn-sm" data-act="sh-rnd" data-v="shop">${icon('d20')} Random shop</button><button type="button" class="btn btn-sm" data-act="sh-new" data-v="shop">${icon('plus')} Empty shop</button><button type="button" class="btn btn-sm" data-act="sh-new" data-v="chest">${icon('chest')} Empty treasure</button></div>` : ''}
      ${list.length ? html`<div class="list">${list.map((x) => html`<div class="row"><button type="button" class="main bare" data-act="sh-open" data-id="${x.id}"><span class="title">${x.name || 'Shop'}</span><span class="sub">${x.chest ? 'Treasure' : 'Shop'} · ${plural(listOf(x.items).length, 'item')}${x.open ? '' : ' · closed'}</span></button>${S.dm ? visChip('shops', x) : ''}</div>`)}</div>`
        : html`<div class="empty"><h3>No shops yet</h3><p class="hint">${S.dm ? 'Tap Random treasure for a filled chest, or Random shop for a stocked store. Or start empty and add things yourself.' : 'When the DM opens a shop, you can buy from it here.'}</p></div>`}`;
  }
  function openShop(id) {
    const st = { sell: false, edit: false };
    Sheet.open({
      title: (S.shops.get(id) || {}).name || 'Shop',
      wide: true,
      live: ['shops', 'chars', 'me', 'data', 'homebrew'],
      render() {
        const x = S.shops.get(id);
        if (!x) return html`<p class="hint">This shop is gone.</p>`;
        const h = K.myHero();
        const purse = h ? cpOf(h.coins) : 0;
        const may = !S.readOnly && (S.dm || x.open) && h && K.canEditChar(h);
        const items = listOf(x.items);
        const rate = x.sell == null ? 50 : Number(x.sell) || 0;
        return html`${x.note ? html`<div class="prose md">${K.md(x.note)}</div>` : ''}
          ${h ? html`<p class="hint">${x.chest ? 'Taking for' : 'Buying for'} <b>${h.name}</b>${x.chest ? '' : ` · ${purseText(purse)} in their purse`}</p>` : html`<p class="hint">Make or choose your hero to take things from here.</p>`}
          <div class="list">${items.length ? items.map((it, i) => {
            const cp = it.coins ? 0 : itemCp(it);
            const n = it.q == null ? null : Hero.cleanQty(it.q);
            const per = Number(it.per) > 1 ? ' × ' + it.per : '';
            const worth = x.chest && it.worth ? 'worth ' + Hero.priceText(it.worth) + (n > 1 ? ' each' : '') : '';
            return html`<div class="row inv-row"><span class="main">${it.coins ? html`<span class="title coin-line">${icon('chest')} ${coinText(it.coins)}</span>` : html`<button type="button" class="linkish" data-act="look" data-i="${i}">${it.n}${per}</button>`}<span class="sub" style="display:block">${it.coins ? 'Coins' : [x.chest ? worth : cp ? Hero.priceText(cp) : 'no price', n == null ? '' : n ? n + ' left' : 'sold out', x.chest || it.worth ? it.note : ''].filter(Boolean).join(' · ')}</span></span>
              ${S.dm && st.edit ? html`${it.coins ? '' : html`<input type="number" data-pr="${i}" id="pr${i}" min="0" step="0.01" value="${cp / 100}" aria-label="Price in gold" style="width:90px"><input type="number" data-qn="${i}" id="qn${i}" min="0" value="${n == null ? '' : n}" placeholder="∞" aria-label="How many" style="width:70px">`}<button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="rm" data-i="${i}" aria-label="Remove ${it.n}">${icon('trash')}</button>`
                : html`<button type="button" class="btn btn-sm ${x.chest ? '' : 'btn-primary'}" data-act="buy" data-i="${i}" ${may && n !== 0 && (x.chest || cp <= purse) ? '' : 'disabled'}>${x.chest ? 'Take' : 'Buy'}</button>${x.chest && !S.readOnly && (S.dm || x.open) ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="party" data-i="${i}" ${n === 0 ? 'disabled' : ''}>To the party</button>` : ''}${x.chest && it.coins && S.dm ? html`<button type="button" class="btn btn-ghost btn-sm" data-act="split" data-i="${i}">Split</button>` : ''}`}</div>`;
          }) : html`<p class="hint">Nothing here yet.</p>`}</div>
          ${h && !x.chest && rate ? html`<details class="fold" data-fold="sh-sell"><summary>Sell something (${rate}% of its price)</summary><div class="fold-in"><div class="list">${listOf(h.inv).filter((it) => itemCp(it) && Hero.cleanQty(it.q) > 0).map((it) => html`<div class="row"><span class="main"><span class="title">${it.n}</span><span class="sub">${Hero.cleanQty(it.q)} · ${Hero.priceText(Math.floor((itemCp(it) * rateFor(it, rate)) / 100)) || 'nothing'} each</span></span><button type="button" class="btn btn-sm" data-act="sell" data-id="${it.id}" ${may ? '' : 'disabled'}>Sell one</button></div>`)}</div><p class="hint">Gems and art objects sell for their full worth.</p></div></details>` : ''}
          ${S.dm ? html`<div class="card"><div class="card-title"><h3>For the DM</h3></div><div class="btn-row"><button type="button" class="btn btn-sm btn-primary" data-act="add">${icon('plus')} Add items</button>${x.chest ? html`<button type="button" class="btn btn-sm" data-act="fill">${icon('d20')} Fill it for me</button><button type="button" class="btn btn-sm" data-act="coins">Add coins</button>` : html`<button type="button" class="btn btn-sm" data-act="stock">${icon('d20')} Stock it for me</button>`}<button type="button" class="btn btn-sm" data-act="edit" aria-pressed="${st.edit}">${st.edit ? 'Done' : 'Prices and numbers'}</button><button type="button" class="chip" data-act="open" aria-pressed="${!!x.open}">${x.open ? 'Open' : 'Closed'}</button><button type="button" class="chip" data-act="vis" aria-pressed="${vis(x)}">${vis(x) ? 'Players see it' : 'Hidden'}</button></div>
            <div class="grid2"><label class="field"><span>Name</span><input type="text" id="shName" maxlength="60" value="${x.name || ''}"></label>${x.chest ? '' : html`<label class="field"><span>Buys at (% of price)</span><input type="number" id="shSell" min="0" max="100" value="${rate}"></label>`}</div>
            <label class="field"><span>What players read</span><textarea id="shNote" rows="2" maxlength="2000">${x.note || ''}</textarea></label>
            <div class="btn-row"><button type="button" class="btn btn-sm btn-ghost" data-act="chat">Tell the table</button><button type="button" class="btn btn-sm btn-danger" data-act="del">${icon('trash')} Delete</button></div></div>` : ''}`;
      },
      act(a, b, e, redraw) {
        const x = S.shops.get(id);
        if (!x) return;
        const items = Store.clone(listOf(x.items));
        const i = Number(b.dataset.i);
        const it = items[i];
        const save = (l) => A.patch('shops', id, { items: l });
        // take one off the shelf; two people can reach for the last one, so the newest stock decides
        const less = async () => {
          if (it.q == null) return true;
          const ok = await A.swap('shops', id, (now) => {
            const l = Store.clone(listOf(now.items));
            const y = it.id ? l.find((z) => z.id === it.id) : l[i];
            if (!y || (y.q != null && Hero.cleanQty(y.q) < 1)) return null;
            if (y.q != null) y.q = Hero.cleanQty(y.q) - 1;
            return { items: x.chest && y.q === 0 ? l.filter((z) => z !== y) : l };
          });
          if (ok === false) toast(it.coins ? 'Those coins are gone already.' : `${it.n} is gone already.`, 'warn');
          return ok;
        };
        const forHero = () => {
          const n = Object.assign({}, it, { id: Store.uid('v'), q: Math.max(1, Hero.cleanQty(it.per) || 1), note: it.note || '' });
          delete n.cp;
          delete n.per;
          return n;
        };
        const h = K.myHero();
        if (a === 'look' && it) return Hero.openItem(() => it, {});
        if (a === 'split' && it && it.coins && S.dm) return splitCoins(it.coins, less, () => openShop(id));
        if (a === 'party' && it) {
          return less().then((ok) => {
            if (!ok) return;
            if (it.coins) {
              const c = it.coins;
              // the party's purse is everyone's: count on top of its newest state
              if (S.game.coins) A.swap('game', 'state', (now) => ({ coins: addCoins(now.coins, c) }));
              else A.setGame({ coins: addCoins(null, c) });
              if (window.Sound) Sound.blip('coin');
              return say(`${coinText(c)} go to the party.`);
            }
            A.partyAdd(Object.assign(forHero(), { by: S.me.pk }));
            toast(`${it.n} goes to the party.`);
          });
        }
        if (a === 'buy' && it && h) {
          if (it.coins) {
            return less().then((ok) => {
              const cur = ok && S.chars.get(h.id);
              if (!cur) return;
              A.patchChar(h.id, { coins: addCoins(cur.coins, it.coins) });
              if (window.Sound) Sound.blip('coin');
              say(`${h.name} takes ${coinText(it.coins)}.`);
            });
          }
          const cp = x.chest ? 0 : itemCp(it);
          if (!pay(h.coins, cp)) return toast('Not enough coins.', 'warn');
          return less().then((ok) => {
            const c = ok && pay((S.chars.get(h.id) || h).coins, cp);
            if (!c) return;
            Hero.addToHero(h.id, [forHero()], cp ? { coins: c } : null);
            if (window.Sound) Sound.blip('coin');
            say(`${h.name} ${x.chest ? 'takes' : 'buys'} ${it.n}${Number(it.per) > 1 ? ' × ' + it.per : ''}${cp ? ' for ' + Hero.priceText(cp) : ''}.`);
          });
        }
        if (a === 'sell' && h) {
          const inv = Store.clone(listOf(h.inv));
          const s = inv.find((y) => y.id === b.dataset.id);
          if (!s) return;
          const cp = Math.floor((itemCp(s) * rateFor(s, x.sell == null ? 50 : Number(x.sell) || 0)) / 100);
          const coins = Object.assign({}, h.coins);
          let rest = cp;
          [['gp', 100], ['sp', 10], ['cp', 1]].forEach(([k, v]) => {
            coins[k] = Hero.cleanQty(coins[k]) + Math.floor(rest / v);
            rest %= v;
          });
          s.q = Hero.cleanQty(s.q) - 1;
          A.patchChar(h.id, { inv: s.q > 0 ? inv : inv.filter((y) => y !== s), coins });
          const back = Object.assign({}, s, { id: Store.uid('v'), q: 1, cp: itemCp(s) });
          ['eq', 'at', 'in', 'ch'].forEach((k) => delete back[k]);
          A.swap('shops', id, (now) => ({ items: listOf(now.items).concat([back]) }));
          if (window.Sound) Sound.blip('coin');
          return say(`${h.name} sells ${s.n} for ${Hero.priceText(cp) || 'nothing'}.`);
        }
        if (!S.dm) return;
        if (a === 'add') return Hero.browseItems((n) => {
          const cur = S.shops.get(id);
          if (!cur) return;
          const add = Object.assign({}, n);
          add.cp = itemCp(n);
          add.q = x.chest ? Hero.cleanQty(n.q) || 1 : null;
          A.patch('shops', id, { items: listOf(cur.items).concat([add]) });
          toast(`${n.n} added.`);
        });
        if (a === 'fill') return treasureSheet(id);
        if (a === 'coins') return coinsSheet((c) => {
          const cur = S.shops.get(id);
          if (cur) A.patch('shops', id, { items: [coinsItem(c)].concat(listOf(cur.items)) });
          openShop(id);
        });
        if (a === 'stock') return stockSheet(id);
        if (a === 'edit') {
          st.edit = !st.edit;
          return redraw();
        }
        if (a === 'rm') return save(items.filter((_, k) => k !== i));
        if (a === 'open') return A.patch('shops', id, { open: x.open ? 0 : 1 });
        if (a === 'vis') return A.patch('shops', id, { vis: vis(x) ? 'dm' : 'all' });
        if (a === 'chat') return say(x.chest ? `Treasure! Look at “${x.name}” under Tools → Shops.` : `${x.name} is open. Find it under Tools → Shops.`);
        if (a === 'del') return confirmSheet(`Delete “${x.name}”?`, 'What’s still inside goes too. What heroes took stays theirs.', 'Delete', () => A.remove('shops', id));
      },
      change(t) {
        const x = S.shops.get(id);
        if (!x || !S.dm) return;
        if (t.id === 'shName') A.patch('shops', id, { name: cut(t.value.trim(), 60) || x.name });
        if (t.id === 'shNote') A.patch('shops', id, { note: cut(t.value, 2000) });
        if (t.id === 'shSell') A.patch('shops', id, { sell: Math.max(0, Math.min(100, Math.floor(Number(t.value) || 0))) });
        const items = Store.clone(listOf(x.items));
        if (t.dataset.pr != null && items[t.dataset.pr]) {
          items[t.dataset.pr].cp = Math.max(0, Math.round((Number(t.value) || 0) * 100));
          A.patch('shops', id, { items });
        }
        if (t.dataset.qn != null && items[t.dataset.qn]) {
          items[t.dataset.qn].q = t.value === '' ? null : Hero.cleanQty(t.value);
          A.patch('shops', id, { items });
        }
      },
    });
  }
  function coinsSheet(done) {
    const st = {};
    Sheet.open({
      title: 'Add coins',
      render: () => html`<div class="coins">${Hero.COINS.map(([k, n]) => html`<label class="coin"><span>${k}</span><input type="number" id="ac-${k}" data-k="${k}" min="0" max="9999" inputmode="numeric" value="${st[k] || ''}" placeholder="0" aria-label="${n} pieces"></label>`)}</div><div class="btn-row end"><button type="button" class="btn btn-primary" data-act="go">Put them in</button></div>`,
      input: (t) => t.dataset.k && (st[t.dataset.k] = Hero.cleanQty(t.value)),
      act() {
        if (!coinList(st).length) return toast('Type how many coins first.', 'warn');
        Sheet.close(true);
        done(st);
      },
    });
  }
  // the same number of coins for everyone; what can't be divided goes to the party's purse
  function splitCoins(c, less, after) {
    const heroes = [...S.chars.values()].sort(byName('name'));
    const on = new Set(heroes.filter((h) => h.owner && K.tokenForChar(h.id)).map((h) => h.id));
    if (!on.size) heroes.forEach((h) => h.owner && on.add(h.id));
    const share = () => Object.fromEntries(coinList(c).map(([k]) => [k, Math.floor(Hero.cleanQty(c[k]) / Math.max(1, on.size))]));
    Sheet.open({
      title: 'Split the coins',
      live: ['chars'],
      render: () => html`<p class="prose" style="margin:0"><b>${coinText(c)}</b></p><div class="chips">${heroes.map((h) => html`<button type="button" class="chip" data-act="who" data-id="${h.id}" aria-pressed="${on.has(h.id)}">${h.name || 'Hero'}</button>`)}</div>
        <p class="hint">${on.size ? `${coinText(share())} each. What’s left over goes to the party.` : 'Choose who gets a share.'}</p><div class="btn-row end"><button type="button" class="btn btn-primary" data-act="go" ${on.size ? '' : 'disabled'}>Share them out</button></div>`,
      act(a, b, e, draw) {
        if (a === 'who') {
          on.has(b.dataset.id) ? on.delete(b.dataset.id) : on.add(b.dataset.id);
          return draw();
        }
        const each = share();
        const who = [...on].filter((id) => S.chars.has(id));
        after();
        less().then((ok) => {
          if (!ok || !who.length) return;
          const left = {};
          coinList(c).forEach(([k]) => (left[k] = Hero.cleanQty(c[k]) - each[k] * who.length));
          who.forEach((id) => A.patchChar(id, { coins: addCoins(S.chars.get(id).coins, each) }));
          if (coinList(left).length) A.setGame({ coins: addCoins(S.game.coins, left) });
          if (window.Sound) Sound.blip('coin');
          say(`${who.map((id) => S.chars.get(id).name || 'Hero').join(', ')} get ${coinText(each)} each.${coinList(left).length ? ` The party keeps ${coinText(left)}.` : ''}`);
        });
      },
    });
  }

  /* ---- random treasure and stock: loot.js picks, this turns the picks into things */
  const lootReady = () => Promise.all(['rules', 'gear', 'compendium', 'spells'].map((n) => Store.loadData(n)));
  const lootHb = () => [...S.hb.values()].filter((f) => f.kind === 'item' && !f.vis && Store.hbIn(f, S.camp)); // a private book's items stay out: players couldn't read them
  const lootSrc = (hb) => ({ gear: D.gear.gear, magic: D.compendium.magic, spells: D.spells, hb: hb ? lootHb() : [] });
  const partyLevel = () => {
    const all = [...S.chars.values()];
    const l = (all.some((c) => c.owner) ? all.filter((c) => c.owner) : all).map((c) => Math.max(1, Math.min(20, Number(c.level) || 1)));
    return l.length ? Math.round(l.reduce((a, x) => a + x, 0) / l.length) : 1;
  };
  function lootItems(picks) {
    return picks.map((p) => {
      if (p.coins) return coinsItem(p.coins);
      let it;
      if (p.val) it = Object.assign(Hero.newItem({ name: p.val.n }, p.val.q, p.val.d || p.val.t), { worth: Math.round(p.val.gp * 100) });
      else if (p.own) it = Hero.newItem({ name: p.own });
      else if (p.hb) it = Hero.newItem({ hb: p.hb });
      else if (p.magic) {
        const bases = Hero.basesFor(p.magic);
        it = Hero.newItem({ magic: p.magic, base: bases.length ? bases[Core.rollDie(bases.length) - 1] : '' });
        if (p.spell) Object.assign(it, { n: cut(`Scroll of ${p.spell.n}`, 60), note: `${Number(p.spell.lvl) ? K.ord(Number(p.spell.lvl)) + '-level spell' : 'Cantrip'}: ${p.spell.n}` });
      } else it = Hero.newItem({ gear: p.gear }, p.q);
      if (p.cp != null) {
        it.cp = p.cp;
        it.q = p.q == null ? null : p.q;
        if (p.gear && p.gear.per) it.per = p.gear.per;
      }
      return it;
    });
  }
  const LOOT = { size: 'chest', coins: 1, gems: 1, gear: 1, potions: 1, magic: 1, hb: 1 };
  const lootOpts = () => Object.assign({}, LOOT, LS.get('tt.loot', {}));
  const loadFail = () => toast('The item lists didn’t load. Check your connection and try again.', 'warn');
  // a filled chest in one tap; the same choices as last time
  function randomTreasure() {
    return lootReady().then(() => {
      const o = Object.assign(lootOpts(), { level: partyLevel() });
      const id = A.put('shops', null, { name: Loot.chestName(o.size), items: lootItems(Loot.treasure(o, lootSrc(o.hb))), chest: 1, rnd: 1, vis: 'dm', open: 1, note: '' });
      openShopSoon(id);
    }).catch(loadFail);
  }
  function treasureSheet(id) {
    const x0 = S.shops.get(id) || {};
    const st = Object.assign(lootOpts(), { level: partyLevel(), clear: x0.rnd || !listOf(x0.items).length ? 1 : 0 });
    lootReady().catch(loadFail);
    Sheet.open({
      title: 'Fill it for me',
      live: ['data'],
      render: () => html`<div class="field"><span>How much</span><div class="chips">${Loot.SIZES.map(([k, l]) => html`<button type="button" class="chip" data-act="size" data-k="${k}" aria-pressed="${st.size === k}">${l}</button>`)}</div></div>
        <label class="field"><span>Heroes’ level</span><input type="number" id="ltLvl" min="1" max="20" value="${st.level}"></label>
        <div class="field"><span>What’s in it</span><div class="chips">${[['coins', 'Coins'], ['gems', 'Gems and art'], ['gear', 'Useful things'], ['potions', 'Potions and scrolls'], ['hb', 'Our homebrew items']].map(([k, l]) => html`<button type="button" class="chip" data-act="on" data-k="${k}" aria-pressed="${!!st[k]}">${l}</button>`)}</div></div>
        <div class="field"><span>Magic items</span><div class="seg">${[[0, 'None'], [1, 'Sometimes'], [2, 'Plenty']].map(([k, l]) => html`<button type="button" data-act="mg" data-k="${k}" aria-pressed="${Number(st.magic) === k}">${l}</button>`)}</div></div>
        <button type="button" class="chip" data-act="on" data-k="clear" aria-pressed="${!!st.clear}">Empty it first</button>
        <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="go" ${D.gear && D.compendium && D.spells && D.rules ? '' : 'disabled'}>${icon('d20')} Fill it</button></div>`,
      act(a, b, e, redraw) {
        if (a === 'size') st.size = b.dataset.k;
        if (a === 'on') st[b.dataset.k] = st[b.dataset.k] ? 0 : 1;
        if (a === 'mg') st.magic = Number(b.dataset.k);
        if (a !== 'go') return redraw();
        const x = S.shops.get(id);
        if (!x) return;
        const { size, coins, gems, gear, potions, magic, hb } = st;
        LS.set('tt.loot', { size, coins, gems, gear, potions, magic, hb });
        const add = lootItems(Loot.treasure(st, lootSrc(hb)));
        A.patch('shops', id, { items: (st.clear ? [] : listOf(x.items)).concat(add), rnd: st.clear ? 1 : x.rnd || 0 });
        openShop(id);
      },
      input: (t) => t.id === 'ltLvl' && (st.level = Math.max(1, Math.min(20, Math.round(Number(t.value) || 1)))),
    });
  }
  // stock for a shop: a random choice for its trade, or the rules' whole price lists. No id: a new shop.
  function stockSheet(id) {
    const sets = [['weapon', 'Weapons'], ['armor', 'Armor and shields'], ['gear', 'Adventuring gear'], ['tool', 'Tools'], ['mount', 'Mounts and vehicles']];
    const lvl = partyLevel();
    const st = { all: false, kind: 'general', how: 'some', top: lvl < 5 ? 1 : lvl < 11 ? 2 : 3, hb: 1, clear: 0, on: new Set(['gear']), max: '' };
    lootReady().catch(loadFail);
    Sheet.open({
      title: id ? 'Stock the shop' : 'Random shop',
      live: ['data'],
      render: () => html`${id ? html`<div class="seg full"><button type="button" data-act="mode" data-k="" aria-pressed="${!st.all}">Random</button><button type="button" data-act="mode" data-k="1" aria-pressed="${st.all}">Whole price list</button></div>` : ''}
        ${st.all ? html`<div class="chips">${sets.map(([k, l]) => html`<button type="button" class="chip" data-act="k" data-k="${k}" aria-pressed="${st.on.has(k)}">${l}</button>`)}</div><label class="field"><span>Nothing dearer than (gold, empty for no limit)</span><input type="number" id="stMax" min="0" value="${st.max}"></label><p class="hint">Everything from the free rules’ price lists, at the listed price.</p>`
          : html`<div class="field"><span>What it sells</span><div class="chips">${Loot.SHOPS.map(([k, l]) => html`<button type="button" class="chip" data-act="kind" data-k="${k}" aria-pressed="${st.kind === k}">${l}</button>`)}</div></div>
          <div class="field"><span>How full</span><div class="seg">${Loot.HOW.map(([k, l]) => html`<button type="button" data-act="how" data-k="${k}" aria-pressed="${st.how === k}">${l}</button>`)}</div></div>
          ${['jewels', 'stable', 'tavern'].includes(st.kind) ? '' : html`<label class="field"><span>Best magic for sale</span><select id="stTop"><option value="-1">No magic at all</option>${Loot.RAR.map((r, i) => html`<option value="${i}" ${st.top === i ? 'selected' : ''}>${titleCase(r)}</option>`)}</select></label><div class="chips"><button type="button" class="chip" data-act="on" data-k="hb" aria-pressed="${!!st.hb}">Our homebrew items too</button></div>`}
          ${id ? html`<div class="chips"><button type="button" class="chip" data-act="on" data-k="clear" aria-pressed="${!!st.clear}">Empty it first</button></div>` : ''}<p class="hint">Ordinary things cost what the rules say. Magic items get a price by how rare they are; you can change every price.</p>`}
        <div class="btn-row end"><button type="button" class="btn btn-primary" data-act="go" ${D.gear && D.compendium && D.spells && D.rules ? '' : 'disabled'}>${st.all ? 'Add them' : html`${icon('d20')} ${id ? 'Stock it' : 'Open the shop'}`}</button></div>`,
      act(a, b, e, redraw) {
        const k = b.dataset.k;
        if (a === 'mode') st.all = !!k;
        if (a === 'kind' || a === 'how') st[a] = k;
        if (a === 'on') st[k] = st[k] ? 0 : 1;
        if (a === 'k') st.on.has(k) ? st.on.delete(k) : st.on.add(k);
        if (a !== 'go') return redraw();
        const x = id ? S.shops.get(id) : {};
        if (!x) return;
        const have = new Set(listOf(x.items).map((y) => y.n));
        let add;
        if (st.all) add = D.gear.gear.filter((g) => st.on.has(g.k) && g.cp && (st.max === '' || g.cp <= Number(st.max) * 100)).map((g) => Object.assign(Hero.newItem({ gear: g }), { cp: g.cp, q: null }, g.per ? { per: g.per } : null)).filter((y) => !have.has(y.n));
        else {
          add = lootItems(Loot.stock(st, lootSrc(st.hb)));
          if (!st.clear) add = add.filter((y) => !have.has(y.n));
        }
        const items = (st.clear && !st.all ? [] : listOf(x.items)).concat(add);
        if (!id) return openShopSoon(A.put('shops', null, { name: Loot.shopName(st.kind), items, chest: 0, vis: 'dm', open: 1, note: '' }));
        A.patch('shops', id, { items });
        toast(`${plural(add.length, 'item')} added.`);
        openShop(id);
      },
      change: (t) => t.id === 'stTop' && (st.top = Number(t.value)),
      input: (t) => t.id === 'stMax' && (st.max = t.value),
    });
  }

  /* ------------------------------------------------------------ music */
  const LISTS = [['', 'One track at a time'], ['order', 'One after another'], ['shuffle', 'Shuffled'], ['all', 'All together']];
  const playing = () => [...S.music.values()].filter((m) => m.play && m.play.on);
  const startTrack = (id) => A.patch('music', id, { play: { on: 1, at: Date.now(), pos: 0 } });
  const stopTrack = (id) => {
    const p = Sound.posOf(id);
    return A.patch('music', id, { play: { on: 0, at: 0, pos: p ? Math.round(p.t) : 0 } });
  };
  function stopList(name) {
    [...S.music.values()].forEach((m) => m.play && m.play.on && (name == null || (m.list || '') === name) && stopTrack(m.id));
    const pl = Object.assign({}, S.game.pl);
    if (name == null) Object.keys(pl).forEach((k) => (pl[k] = 0));
    else pl[keyOf(name)] = 0;
    A.setGame({ pl });
  }
  const keyOf = (name) => 'l' + Core.slug(name || 'x');
  const inList = (name) => [...S.music.values()].filter((m) => (m.list || '') === name).sort(byName('name'));
  function playList(name, mode) {
    stopList(name);
    const l = inList(name);
    if (!l.length) return;
    if (mode === 'all') l.forEach((m) => startTrack(m.id));
    else {
      startTrack(mode === 'shuffle' ? l[Core.rollDie(l.length) - 1].id : l[0].id);
      A.setGame({ pl: Object.assign({}, S.game.pl, { [keyOf(name)]: { n: name, mode } }) });
    }
  }
  // the DM's page moves the playlist on when a track ends
  Store.on('trackend', (id) => {
    if (!S.dm || S.readOnly) return;
    const m = S.music.get(id);
    if (!m || m.loop) return;
    stopTrack(id);
    const pl = S.game.pl && S.game.pl[keyOf(m.list || '')];
    if (!pl || !pl.mode || !m.list) return;
    const l = inList(m.list);
    const i = l.findIndex((x) => x.id === id);
    const others = l.filter((x) => x.id !== id);
    const nx = pl.mode === 'shuffle' && others.length ? others[Core.rollDie(others.length) - 1] : l[(i + 1) % l.length];
    if (nx) startTrack(nx.id);
  });
  function music() {
    const X = Sound.set;
    const list = [...S.music.values()];
    const names = [...new Set(list.map((m) => m.list || ''))].sort();
    const row = (m) => html`<div class="row"><button type="button" class="btn btn-icon btn-sm ${m.play && m.play.on ? 'btn-primary' : ''}" data-act="mu-play" data-id="${m.id}" aria-label="${m.play && m.play.on ? 'Stop' : 'Play'} ${m.name}">${icon(m.play && m.play.on ? 'pause' : 'play')}</button><button type="button" class="main bare" data-act="mu-edit" data-id="${m.id}"><span class="title">${m.name || 'Track'}</span><span class="sub">${m.syn ? 'Background sound' : m.url ? 'From the web' : 'Uploaded'}${m.loop && !m.syn ? ' · repeats' : ''}</span></button><input type="range" class="vol" data-mv="${m.id}" id="mv-${m.id}" min="0" max="1" step="0.05" value="${m.vol == null ? 0.7 : m.vol}" aria-label="Volume of ${m.name}"></div>`;
    return html`<label class="field"><span>Music volume on this device</span><input type="range" id="muVol" min="0" max="1" step="0.05" value="${X.music}"></label>
      ${S.dm ? html`<div class="btn-row"><label class="btn btn-primary btn-sm">${icon('upload')} Add sound files<input type="file" id="muFile" accept="audio/*,.mp3,.ogg,.wav,.m4a,.flac,.opus" multiple class="sr"></label>${K.inClaude() ? '' : html`<button type="button" class="btn btn-sm" data-act="mu-url">From a web address</button>`}${playing().length ? html`<button type="button" class="btn btn-sm btn-ghost" data-act="mu-stop">Stop everything</button>` : ''}</div>
        <div class="field"><span>Background sounds, made by the app</span><div class="chips">${Object.entries(Sound.AMB).map(([k, l]) => {
          const m = list.find((x) => x.syn === k);
          return html`<button type="button" class="chip" data-act="mu-amb" data-k="${k}" aria-pressed="${!!(m && m.play && m.play.on)}">${l}</button>`;
        })}</div></div>
        ${names.map((n) => {
          const l = inList(n).filter((m) => !m.syn || !n);
          const shown = l.filter((m) => !m.syn || (m.play && m.play.on));
          if (!shown.length) return '';
          return n ? html`<div class="card"><div class="card-title"><h3>${n}</h3></div><div class="btn-row">${LISTS.slice(1).map(([k, lb]) => html`<button type="button" class="btn btn-sm" data-act="mu-list" data-n="${n}" data-m="${k}">${lb}</button>`)}<button type="button" class="btn btn-sm btn-ghost" data-act="mu-lstop" data-n="${n}">Stop</button></div><div class="list">${shown.map(row)}</div></div>` : html`<div class="list">${shown.map(row)}</div>`;
        })}
        <p class="hint">Everyone at the table hears what you play, each at their own volume. Uploads can be up to 12 MB. Only use music you’re allowed to.</p>`
        : playing().length ? html`<div class="list">${playing().map((m) => html`<div class="row">${icon('music')}<span class="main"><span class="title">${m.name}</span></span></div>`)}</div>` : html`<p class="hint">Nothing is playing. The DM chooses the music.</p>`}`;
  }
  function trackSheet(id) {
    const m = id ? S.music.get(id) : null;
    const st = Object.assign({ name: '', url: '', loop: 0, list: '' }, m || {});
    Sheet.open({
      title: m ? 'Track' : 'Sound from a web address',
      render: () => html`<label class="field"><span>Name</span><input type="text" id="tkN" maxlength="60" value="${st.name}"></label>
        ${m && !m.url ? '' : html`<label class="field"><span>Address of a sound file (https, ending in .mp3 or .ogg)</span><input type="url" id="tkU" maxlength="600" value="${st.url || ''}" placeholder="https://"></label><p class="hint">It has to be a direct link to a file. Each player’s browser gets it from that website, and pages from YouTube or Spotify won’t play here.</p>`}
        <label class="field"><span>Playlist</span><input type="text" id="tkL" maxlength="40" value="${st.list || ''}" list="tkLs" placeholder="Battle"><datalist id="tkLs">${[...new Set([...S.music.values()].map((x) => x.list).filter(Boolean))].map((x) => html`<option value="${x}"></option>`)}</datalist></label>
        <button type="button" class="chip" data-act="loop" aria-pressed="${!!st.loop}">Repeats</button>
        <div class="btn-row end">${m ? html`<button type="button" class="btn btn-danger" data-act="del">${icon('trash')} Delete</button>` : ''}<button type="button" class="btn btn-primary" data-act="save">${icon('check')} Save</button></div>`,
      act(a, b, e, redraw) {
        st.name = $('#tkN').value;
        st.list = $('#tkL').value;
        if ($('#tkU')) st.url = $('#tkU').value.trim();
        if (a === 'loop') {
          st.loop = st.loop ? 0 : 1;
          return redraw();
        }
        if (a === 'del') return confirmSheet(`Delete “${m.name}”?`, 'The track goes away for everyone.', 'Delete', () => {
          if (m.ref) Store.dropBlob(m.ref);
          A.remove('music', m.id);
        });
        if (!(m && !m.url) && !/^https:\/\/[^\s]+$/.test(st.url)) return toast('That needs to be a full https address.', 'warn');
        const doc = { name: cut(st.name.trim(), 60) || 'Track', list: cut(st.list.trim(), 40), loop: st.loop ? 1 : 0 };
        if (st.url) doc.url = cut(st.url, 600);
        if (m) A.patch('music', m.id, doc);
        else A.put('music', null, Object.assign(doc, { vol: 0.7, play: { on: 0, at: 0, pos: 0 } }));
        Sheet.close(true);
      },
    });
  }

  /* ------------------------------------------------------ art library */
  function files() {
    const list = fileList('img', T.fq);
    const folders = [...new Set(list.map((f) => f.folder || ''))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
    const grid = (l) => html`<div class="pic-grid">${l.slice(0, 200).map((f) => html`<button type="button" class="pic" data-act="fl-open" data-id="${f.id}">${picImg(f)}<span>${f.name}</span></button>`)}</div>`;
    return html`<div class="btn-row"><label class="btn btn-primary btn-sm">${icon('upload')} Add pictures<input type="file" id="flAdd" accept="image/*" multiple class="sr"></label></div>
      <input type="search" id="flQ" value="${T.fq}" placeholder="Search names, folders and tags" aria-label="Search the art library">
      ${list.length ? folders.map((f) => (f ? html`<details class="fold" data-fold="fl-${f}"><summary>${f} <span class="small muted">${list.filter((x) => (x.folder || '') === f).length}</span></summary><div class="fold-in">${grid(list.filter((x) => x.folder === f))}</div></details>` : grid(list.filter((x) => !x.folder))))
        : html`<div class="empty"><h3>No pictures yet</h3><p class="hint">Tokens, furniture, handouts: add them once and use them on any map, page or card. Players don’t see this list.</p></div>`}`;
  }
  function fileSheet(id) {
    Sheet.open({
      title: (S.files.get(id) || {}).name || 'Picture',
      live: ['files', 'maps'],
      render() {
        const f = S.files.get(id);
        if (!f) return html`<p class="hint">This picture is gone.</p>`;
        return html`<div class="big-pic">${picImg(f)}</div><div class="grid2"><label class="field"><span>Name</span><input type="text" id="flN" maxlength="60" value="${f.name || ''}"></label><label class="field"><span>Folder</span><input type="text" id="flF" maxlength="40" value="${f.folder || ''}" list="flFs"><datalist id="flFs">${[...new Set([...S.files.values()].map((x) => x.folder).filter(Boolean))].map((x) => html`<option value="${x}"></option>`)}</datalist></label></div>
          <label class="field"><span>Tags, with commas</span><input type="text" id="flT" maxlength="200" value="${listOf(f.tags).join(', ')}"></label>
          <div class="btn-row"><button type="button" class="btn btn-sm btn-primary" data-act="map">Put on the map</button><button type="button" class="btn btn-sm" data-act="tok">Make a token</button><button type="button" class="btn btn-sm" data-act="scene">Use as a map</button><button type="button" class="btn btn-sm" data-act="page">New journal page</button><button type="button" class="btn btn-sm btn-danger" data-act="del">${icon('trash')} Delete</button></div>`;
      },
      act(a) {
        const f = S.files.get(id);
        if (!f) return;
        const ref = { mapId: f.mapId, chunks: f.chunks, mime: f.mime };
        if (a === 'del') return confirmSheet(`Delete “${f.name}”?`, 'It disappears from every map, page and card that uses it.', 'Delete', () => {
          Store.dropBlob(ref);
          A.remove('files', id);
        });
        Sheet.close(true);
        if (a === 'page') return editPage(null, { title: f.name, ref: Object.assign({ w: f.w, h: f.h }, ref) });
        if (a === 'scene') {
          A.put('scenes', null, Object.assign({ name: f.name, w: f.w, h: f.h, grid: { size: Math.max(20, Math.round(f.w / 25)), ox: 0, oy: 0, show: true, color: '#000000', alpha: 0.3 }, created: Date.now(), shared: 1 }, ref));
          toast('A new scene uses this picture.');
          return Scenes.open();
        }
        A.ensureScene().then((scene) => {
          if (a === 'tok') {
            const s = Board.freeSpot(1);
            const tid = A.addToken({ scene, kind: 'npc', name: f.name, size: 1, c: s.c, r: s.r, ref, color: '#c9b48a', conds: [], hidden: 0, owner: S.me.pk, ts: Date.now() });
            K.show('table');
            return setTimeout(() => Board.focusToken(tid), 60);
          }
          const g = Board.x.grid.size * 2;
          const [x, y] = Board.x.cellCenter(...Board.viewCenterCell());
          A.addObj({ scene, k: 'img', ref, x: Math.round(x - g / 2), y: Math.round(y - (g * f.h) / f.w / 2), w: Math.round(g), h: Math.round((g * f.h) / f.w), ly: 'map', name: f.name });
          K.show('table');
        });
      },
      change(t) {
        const v = t.value.trim();
        if (t.id === 'flN') A.patch('files', id, { name: cut(v, 60) || 'Picture' });
        if (t.id === 'flF') A.patch('files', id, { folder: cut(v, 40) });
        if (t.id === 'flT') A.patch('files', id, { tags: tagsOf(v) });
      },
    });
  }

  /* ------------------------------------- moving things between games */
  const PACK = [['scenes', 'Scenes', 'scenes'], ['journal', 'Journal pages', 'journal'], ['encounters', 'Encounters', 'encs'], ['macros', 'Macros', 'macros'], ['rolltables', 'Roll tables', 'rolltables'], ['decks', 'Card decks', 'decks'], ['shops', 'Shops', 'shops'], ['music', 'Music', 'music'], ['files', 'Art library', 'files']];
  const MV = { on: new Set(), busy: '' };
  function move() {
    return html`<div class="card"><div class="card-title"><h3>Take things to another campaign</h3></div><p class="hint">Pick what to save in one file, then open the other campaign (or another table) and add the file there. Pictures and maps inside go along. Heroes have their own Save as file.</p>
        <div class="chips">${PACK.map(([k, l, m]) => html`<button type="button" class="chip" data-act="mv-k" data-k="${k}" aria-pressed="${MV.on.has(k)}" ${S[m].size ? '' : 'disabled'}>${l} · ${S[m].size}</button>`)}</div>
        <div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="mv-out" ${MV.on.size && !MV.busy ? '' : 'disabled'}>Save as a file</button><button type="button" class="btn btn-sm" data-act="mv-in" ${MV.busy ? 'disabled' : ''}>${icon('upload')} Add from a file</button></div>${MV.busy ? html`<p class="hint">${MV.busy}</p>` : ''}</div>`;
  }
  const refsIn = (o, out) => {
    if (Array.isArray(o)) o.forEach((x) => refsIn(x, out));
    else if (isObj(o)) {
      if (typeof o.mapId === 'string' && o.chunks) out.set(o.mapId, o.chunks);
      Object.values(o).forEach((x) => refsIn(x, out));
    }
    return out;
  };
  async function packOut() {
    const out = { type: 'tavern-table-pack', v: 1, cols: {}, files: {} };
    MV.busy = 'Gathering…';
    K.renderPanel('tools', true);
    try {
      for (const k of MV.on) {
        const list = (await Store.allDocs(k)).filter((d) => k !== 'macros' || d.by === S.me.pk);
        out.cols[k] = list.map((d) => {
          const c = Store.clone(d);
          if (c.play) c.play = { on: 0, at: 0, pos: 0 };
          return c;
        });
        if (k === 'scenes') {
          const ids = new Set(list.map((s) => s.id));
          out.cols.objs = (await Store.allDocs('objs')).filter((o) => ids.has(o.scene));
          out.cols.tokens = (await Store.allDocs('tokens')).filter((t) => ids.has(t.scene) && t.kind !== 'pc');
        }
        if (k === 'scenes' || k === 'journal') out.cols.dm = (out.cols.dm || []).concat((await Store.allDocs('dm')).filter((n) => list.some((d) => n.id === (k === 'scenes' ? 's-' : 'j-') + d.id)));
      }
      const refs = refsIn(out.cols, new Map());
      let i = 0;
      for (const [id, n] of refs) {
        MV.busy = `Packing pictures: ${++i} of ${refs.size}`;
        K.renderPanel('tools', true);
        const parts = [];
        for (let c = 0; c < n; c++) {
          const d = await S.backend.get('mapchunks/' + id + '_' + c);
          if (!d) break;
          parts.push(d.d);
        }
        if (parts.length === n) out.files[id] = parts;
      }
      await K.saveFile(`tavern-table-${Core.slug(Store.campaignName()) || 'pack'}-${K.stamp()}.json`, JSON.stringify(out));
    } catch (er) {
      toast(er.message || 'The file couldn’t be made.', 'warn');
    }
    MV.busy = '';
    K.renderPanel('tools', true);
  }
  async function packIn() {
    const f = await K.pickFile('.json,application/json');
    if (!f) return;
    let p;
    try {
      p = JSON.parse(await f.text());
    } catch (er) {
      p = null;
    }
    if (!p || p.type !== 'tavern-table-pack' || !isObj(p.cols)) return toast('That isn’t a file saved from Move.', 'warn');
    MV.busy = 'Adding…';
    K.renderPanel('tools', true);
    try {
      // everything gets a new id, so nothing already here is overwritten
      const ids = new Map();
      const okId = (x) => typeof x === 'string' && /^[A-Za-z0-9_~:@+-][A-Za-z0-9_.~:@+-]{0,100}$/.test(x);
      const allowed = PACK.map((x) => x[0]).concat(['objs', 'tokens', 'dm']);
      Object.keys(p.cols).forEach((c) => c !== 'dm' && listOf(p.cols[c]).forEach((d) => isObj(d) && okId(d.id) && ids.set(d.id, Store.uid(c[0]))));
      Object.keys(p.files || {}).forEach((m) => okId(m) && ids.set(m, Store.uid('m')));
      const re = (o) => (Array.isArray(o) ? o.map(re) : isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, re(v)])) : typeof o === 'string' && ids.has(o) ? ids.get(o) : o);
      let i = 0;
      const nf = Object.keys(p.files || {}).length;
      for (const [m, parts] of Object.entries(p.files || {})) {
        if (!okId(m) || !Array.isArray(parts)) continue;
        MV.busy = `Adding pictures: ${++i} of ${nf}`;
        K.renderPanel('tools', true);
        for (let c = 0; c < parts.length; c++) if (typeof parts[c] === 'string') await Store.W.set('mapchunks/' + ids.get(m) + '_' + c, { m: ids.get(m), i: c, n: parts.length, d: parts[c] });
      }
      let n = 0;
      for (const c of allowed) {
        for (const d of listOf(p.cols[c])) {
          if (!isObj(d) || !okId(d.id)) continue;
          const doc = re(d);
          delete doc.id;
          if (c !== 'dm') doc.by = S.me.pk;
          const id = c === 'dm' ? d.id.slice(0, 2) + (ids.get(d.id.slice(2)) || '') : ids.get(d.id);
          if (c === 'dm' && !ids.has(d.id.slice(2))) continue;
          await Store.W.set(c + '/' + id, doc);
          if (!['objs', 'tokens', 'dm'].includes(c)) n++;
        }
      }
      toast(`Added ${plural(n, 'thing')} to this campaign.`);
    } catch (er) {
      toast(er.message || 'Adding the file didn’t finish.', 'warn');
    }
    MV.busy = '';
    K.renderPanel('tools', true);
  }

  /* ---------------------------------------------------- what's pressed */
  function toolsAct(a, b) {
    const id = b.dataset.id;
    const redraw = () => K.renderPanel('tools', true);
    switch (a) {
      case 'tab': return setTab(b.dataset.t);
      case 'scenes': return Scenes.open();
      case 'vis': {
        const col = b.dataset.col;
        const d = S[col].get(id);
        return d && A.patch(col, id, { vis: vis(d) ? 'dm' : 'all' });
      }
      case 'ru-k':
        T.kind = b.dataset.k;
        T.n = 40;
        return redraw();
      case 'ru-f':
        T[b.dataset.k] = !T[b.dataset.k];
        return redraw();
      case 'ru-ic':
        T.icat = b.dataset.k;
        return redraw();
      case 'ru-more':
        T.n += 80;
        return redraw();
      case 'ru-open': {
        const x = buildIndex()[Number(b.dataset.i)];
        return x && x.open();
      }
      case 'ru-place': {
        const x = buildIndex()[Number(b.dataset.i)];
        if (x && x.mon) K.deployMonsters([{ i: x.mon.i, n: 1 }], { hidden: true, hpMode: 'avg' }).then(() => K.show('table'));
        return;
      }
      case 'mc-new': return editMacro(null);
      case 'mc-help': return Chat.helpSheet();
      case 'mc-edit': return editMacro(id);
      case 'mc-run': return Chat.send((S.macros.get(id) || {}).text);
      case 'mc-bar': {
        const off = LS.get('tt.barOff', []);
        LS.set('tt.barOff', off.includes(id) ? off.filter((x) => x !== id) : off.concat([id]));
        Chat.renderBar();
        return redraw();
      }
      case 'mc-up': {
        const l = Chat.macroList();
        const i = l.findIndex((m) => m.id === id);
        const up = l.slice(0, i).reverse().find((m) => m.by === S.me.pk);
        if (!up) return;
        const o = Number(up.ord) || 0;
        A.patch('macros', id, { ord: o - 1 });
        return;
      }
      case 'cd-mine': return mineSheet(b.dataset.k);
      case 'cd-draw': return draw(S.decks.get(id), 1);
      case 'cd-turn': return turnUp(S.decks.get(id));
      case 'cd-shuf': {
        const d = S.decks.get(id);
        A.swap('decks', id, (now) => ({ left: leftOf(now).concat(listOf(now.disc)), disc: [] }));
        return say(`${meN()} shuffles ${d.name}.`);
      }
      case 'cd-deal': return dealSheet(id);
      case 'cd-back': {
        const d = S.decks.get(id);
        takeBack(d);
        return say(`${meN()} takes back every card of ${d.name}.`);
      }
      case 'cd-edit': return deckSheet(id);
      case 'cd-new': return newDeck(b.dataset.v);
      case 'rt-new': return tableSheet(null);
      case 'rt-edit': return tableSheet(id);
      case 'rt-roll': return rollTable(S.rolltables.get(id));
      case 'sh-new': return openShopSoon(A.put('shops', null, { name: b.dataset.v === 'chest' ? 'Treasure' : 'New shop', items: [], chest: b.dataset.v === 'chest' ? 1 : 0, vis: 'dm', open: 1, note: '' }));
      case 'sh-rnd': return b.dataset.v === 'chest' ? randomTreasure() : stockSheet(null);
      case 'sh-open': return openShop(id);
      case 'mu-url': return trackSheet(null);
      case 'mu-edit': return trackSheet(id);
      case 'mu-play': {
        const m = S.music.get(id);
        return m.play && m.play.on ? stopTrack(id) : startTrack(id);
      }
      case 'mu-stop': return stopList(null);
      case 'mu-list': return playList(b.dataset.n, b.dataset.m);
      case 'mu-lstop': return stopList(b.dataset.n);
      case 'mu-amb': {
        const k = b.dataset.k;
        const m = [...S.music.values()].find((x) => x.syn === k);
        if (!m) return A.put('music', null, { name: Sound.AMB[k], syn: k, vol: 0.6, loop: 1, play: { on: 1, at: Date.now(), pos: 0 } });
        return m.play && m.play.on ? stopTrack(m.id) : startTrack(m.id);
      }
      case 'fl-open': return fileSheet(id);
      case 'mv-k':
        MV.on.has(b.dataset.k) ? MV.on.delete(b.dataset.k) : MV.on.add(b.dataset.k);
        return redraw();
      case 'mv-out': return packOut();
      case 'mv-in': return packIn();
    }
  }
  const openShopSoon = (id) => setTimeout(() => openShop(id), 60);
  function toolsInput(t) {
    if (t.id === 'ruQ') {
      T.q = t.value;
      T.n = 40;
      K.refreshPick('tools');
    }
    if (t.id === 'flQ') {
      T.fq = t.value;
      K.refreshPick('tools');
    }
    if (t.id === 'muVol') Sound.save({ music: Number(t.value) });
  }
  async function toolsChange(t) {
    const set = { ruLvl: 'lvl', ruCls: 'cls', ruSch: 'sch', ruCr: 'cr', ruMt: 'mtype' }[t.id];
    if (set) {
      T[set] = t.value;
      return K.renderPanel('tools', true);
    }
    if (t.dataset.mv) return A.patch('music', t.dataset.mv, { vol: Number(t.value) });
    const many = async (list, what, one) => {
      const l = [...list].slice(0, 60);
      toast(l.length === 1 ? `Adding the ${what}…` : `Adding ${l.length} ${what}s…`);
      let n = 0;
      for (const f of l) {
        try {
          await one(f);
          n++;
        } catch (er) {
          toast(`${f.name}: ${er.message || 'that didn’t work.'}`, 'warn');
        }
      }
      if (n) toast(`${plural(n, what)} added.`);
    };
    if (t.id === 'flAdd' && t.files.length) return many(t.files, 'picture', (f) => addFile(f, 'img'));
    if (t.id === 'muFile' && t.files.length) return many(t.files, 'track', async (f) => {
      const ref = await addFile(f, 'snd');
      A.put('music', null, { name: bare(f.name) || 'Track', ref, vol: 0.7, loop: 0, list: '', play: { on: 0, at: 0, pos: 0 } });
    });
  }

  return {
    journal, journalAct, journalInput, journalChange, tools, toolsAct, toolsInput, toolsChange, openPage, editPage, shown, fileList, addFile, choosePicture, readyPicture, picImg, pic, cardHtml, rollTable, drawByName, editMacro, openShop, setTab, pay, cpOf,
    startTrack, stopTrack, showText, randomTreasure, partyLevel, addCoins, sceneSettings: (id) => Scenes.sceneSettings(id),
  };
})();
window.Table = Table;
