/* Persistance : progression dans localStorage, enregistrements audio dans IndexedDB. */
window.Store = (() => {
  const KEY = 'darija-daba.v1';
  const DEFAULTS = {
    settings: {
      script: 'both',        // 'latin' | 'arabic' | 'both'
      harakat: true,         // voyelles sur l'écriture arabe
      voice: '',             // nom de la voix arabe choisie ('' = auto)
      rate: 0.85,
      autoplay: true,
      newPerDay: 8,
      goalXp: 40,
      retention: 0.9,
      theme: 'auto',
      apiKey: '',
      aiModel: 'claude-opus-5-5',
      silent: false,         // mode silencieux (pas de micro/voix)
      gender: 'm',
      flash: null,           // derniers réglages du mode Flashcards
      geminiKey: '',         // clé API du prof vocal (reste dans ce navigateur)
      tutor: null,           // réglages du prof vocal
    },
    cards: {},        // id carte -> état FSRS
    introduced: {},   // id item -> jour d'introduction
    lessonsRead: {},  // id unité -> jour
    drills: {},       // clé drill -> { ok, n, last }
    log: {},          // 'YYYY-MM-DD' -> { rev, ok, neu, xp, speak, min }
    missions: {},     // 'YYYY-MM-DD' -> { text, done }
    custom: [],       // cartes perso « J'ai entendu… »
    customDel: [],    // ids de cartes perso supprimées (pour la synchro)
    variants: {},     // id item -> façon de dire de la famille
    focusUnit: null,
    streak: { count: 0, lastDay: null, freezes: 1, best: 0 },
    xp: 0,
    onboarded: false,
    aiChats: {},
    podcasts: { eps: {}, custom: {}, del: [] }, // épisodes (infos seulement ; texte et audio dans IndexedDB)
  };
  // champs techniques ignorés pour savoir si la progression a changé
  const TECH = { savedAt: 0, syncRev: 0, syncSavedAt: 0 };

  let state;
  let lastBody = '';
  const bodyOf = st => JSON.stringify({ ...st, ...TECH });

  function deepMerge(base, extra) {
    const out = Array.isArray(base) ? base.slice() : { ...base };
    for (const k in extra) {
      if (extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
        out[k] = deepMerge(base[k], extra[k]);
      } else {
        out[k] = extra[k];
      }
    }
    return out;
  }

  /* Cartes renommées par une correction de contenu : la progression suit (DZ.aliases). */
  function migrate(st) {
    const al = (window.DZ && DZ.aliases) || {};
    for (const [oldId, newId] of Object.entries(al)) {
      for (const suf of ['|r', '|p']) {
        const o = st.cards[oldId + suf];
        if (!o) continue;
        const n = st.cards[newId + suf];
        if (!n || (o.last || 0) > (n.last || 0)) st.cards[newId + suf] = o;
        delete st.cards[oldId + suf];
      }
      if (st.introduced[oldId] !== undefined) {
        if (st.introduced[newId] === undefined) st.introduced[newId] = st.introduced[oldId];
        delete st.introduced[oldId];
      }
      if (st.variants && st.variants[oldId] && !st.variants[newId]) { st.variants[newId] = st.variants[oldId]; delete st.variants[oldId]; }
    }
    return st;
  }

  function fromSaved(saved) {
    return migrate(deepMerge(structuredClone(DEFAULTS), structuredClone(saved || {})));
  }

  function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    state = fromSaved(saved);
    lastBody = bodyOf(state);
    return state;
  }

  let saveTimer = null;
  function save(now = false, { silent = false } = {}) {
    clearTimeout(saveTimer);
    const write = () => {
      // l'horodatage n'avance que si la progression a vraiment changé
      const body = bodyOf(state);
      const changed = body !== lastBody;
      if (!changed && !silent) return;
      if (changed) { lastBody = body; state.savedAt = Date.now(); }
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* stockage indisponible : la synchro en ligne prend le relais */ }
      if (changed && !silent && window.Cloud) Cloud.schedule();
    };
    if (now) write(); else saveTimer = setTimeout(write, 300);
  }

  /* ---------- Fusion de deux progressions (autre appareil, autre onglet) ---------- */
  function merge(a, b) {
    const out = structuredClone(a);
    const del = new Set([...(a.customDel || []), ...(b.customDel || [])]);
    out.customDel = [...del];
    // cartes : la révision la plus récente gagne
    for (const [cid, c] of Object.entries(b.cards || {})) {
      const mine = out.cards[cid];
      if (!mine || (c.last || 0) > (mine.last || 0) || ((c.last || 0) === (mine.last || 0) && (c.reps || 0) > (mine.reps || 0))) out.cards[cid] = c;
    }
    for (const [id, d] of Object.entries(b.introduced || {})) {
      out.introduced[id] = out.introduced[id] === undefined ? d : Math.min(out.introduced[id], d);
    }
    out.lessonsRead = { ...(b.lessonsRead || {}), ...out.lessonsRead };
    out.variants = { ...(b.variants || {}), ...(out.variants || {}) };
    for (const [k, d] of Object.entries(b.drills || {})) {
      const m = out.drills[k];
      if (!m || (d.last || 0) > (m.last || 0) || ((d.last || 0) === (m.last || 0) && (d.n || 0) > (m.n || 0))) out.drills[k] = d;
    }
    for (const [day, l] of Object.entries(b.log || {})) {
      const m = out.log[day] || {};
      const r = {};
      for (const f of new Set([...Object.keys(m), ...Object.keys(l)])) r[f] = Math.max(m[f] || 0, l[f] || 0);
      out.log[day] = r;
    }
    for (const [day, ms] of Object.entries(b.missions || {})) {
      const m = out.missions[day];
      if (!m) out.missions[day] = ms;
      else if (ms.done && !m.done) out.missions[day] = ms;
    }
    const ids = new Set(out.custom.map(c => c.id));
    for (const c of b.custom || []) if (!ids.has(c.id)) out.custom.push(c);
    out.custom = out.custom.filter(c => !del.has(c.id));
    for (const id of del) { delete out.cards[id + '|r']; delete out.cards[id + '|p']; delete out.introduced[id]; }
    out.xp = Math.max(a.xp || 0, b.xp || 0);
    const sa = a.streak || {}, sb = b.streak || {};
    out.streak = (sb.lastDay || -1) > (sa.lastDay || -1) ? { ...sb } : { ...sa };
    out.streak.best = Math.max(sa.best || 0, sb.best || 0);
    out.onboarded = !!(a.onboarded || b.onboarded);
    // podcasts : union des épisodes (écouté = écouté quelque part), suppressions propagées
    const pa = a.podcasts || {}, pb = b.podcasts || {};
    const pdel = new Set([...(pa.del || []), ...(pb.del || [])]);
    const eps = { ...(pb.eps || {}) };
    for (const [id, e] of Object.entries(pa.eps || {})) {
      const o = eps[id];
      eps[id] = o ? { ...o, ...e, done: !!(e.done || o.done), audio: !!(e.audio || o.audio), dur: e.dur || o.dur, pos: Math.max(e.pos || 0, o.pos || 0) } : e;
    }
    for (const id of pdel) delete eps[id];
    out.podcasts = { eps, custom: { ...(pb.custom || {}), ...(pa.custom || {}) }, del: [...pdel].slice(-500) };
    if (!a.onboarded && b.onboarded) out.settings = { ...b.settings, apiKey: a.settings.apiKey, geminiKey: a.settings.geminiKey };
    return out;
  }

  /* Intègre une progression venue d'ailleurs sans rien perdre de la nôtre. */
  function mergeIn(other) {
    state = migrate(merge(state, fromSaved(other)));
    save(true);
  }

  // un autre onglet a sauvegardé : on fusionne au lieu de l'écraser plus tard
  window.addEventListener('storage', e => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const other = JSON.parse(e.newValue);
      if (bodyOf(fromSaved(other)) === bodyOf(state)) return;
      mergeIn(other);
      if (window.C) C.build();
      if (window.Session && !Session.active && window.App) App.refresh();
    } catch (err) { /* sauvegarde illisible : ignorée */ }
  });

  function today() {
    const k = U.dayKey();
    if (!state.log[k]) state.log[k] = { rev: 0, ok: 0, neu: 0, xp: 0, speak: 0 };
    return state.log[k];
  }

  /* Ajoute de l'XP et met à jour la série (streak). Une série tient dès qu'on fait
     quelque chose dans la journée — même 2 minutes. */
  function addXp(n) {
    const t = today();
    t.xp += n;
    state.xp += n;
    touchStreak();
    save();
  }

  function touchStreak() {
    const s = state.streak;
    const d = U.dayIndex();
    if (s.lastDay === d) return;
    if (s.lastDay === null) s.count = 1;
    else {
      const gap = d - s.lastDay;
      if (gap === 1) s.count++;
      else if (gap > 1) {
        const missed = gap - 1;
        if (s.freezes >= missed) { s.freezes -= missed; s.count++; U.toast(`🧊 ${missed} jour(s) sauvé(s) par un gel de série`); }
        else s.count = 1;
      }
    }
    if (s.count > 0 && s.count % 7 === 0) s.freezes = Math.min(3, s.freezes + 1);
    s.best = Math.max(s.best, s.count);
    s.lastDay = d;
  }

  /* Série affichée : 0 si on a raté plus de jours que de gels disponibles. */
  function currentStreak() {
    const s = state.streak;
    if (s.lastDay === null) return 0;
    const gap = U.dayIndex() - s.lastDay;
    if (gap <= 1) return s.count;
    return s.freezes >= gap - 1 ? s.count : 0;
  }

  /* ---------- Audio (IndexedDB) ---------- */
  let dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise((res, rej) => {
        const r = indexedDB.open('darija-daba-audio', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('audio');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return dbp;
  }
  async function audioTx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const tx = d.transaction('audio', mode);
      const req = fn(tx.objectStore('audio'));
      tx.oncomplete = () => res(req && req.result);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new DOMException('Transaction annulée', 'AbortError'));
    });
  }
  const audioCache = new Map();
  let audioKeys = null;
  async function loadAudioKeys() {
    try { audioKeys = new Set(await audioTx('readonly', s => s.getAllKeys())); } catch (e) { audioKeys = new Set(); }
    return audioKeys;
  }
  function hasAudio(id) { return !!(audioKeys && audioKeys.has(id)); }
  async function getAudio(id) {
    if (!hasAudio(id)) return null;
    if (audioCache.has(id)) return audioCache.get(id);
    const blob = await audioTx('readonly', s => s.get(id));
    if (blob) audioCache.set(id, blob);
    return blob || null;
  }
  async function putAudio(id, blob, { local = false } = {}) {
    await audioTx('readwrite', s => s.put(blob, id));
    audioCache.set(id, blob);
    audioKeys && audioKeys.add(id);
    // copie dans le compte en ligne (voix de la famille sur tous les appareils)
    if (!local && window.Account && Account.ready) Account.uploadVoice(id, blob).catch(() => {});
  }
  async function delAudio(id) {
    await audioTx('readwrite', s => s.delete(id));
    audioCache.delete(id);
    audioKeys && audioKeys.delete(id);
    if (window.Account && Account.ready) Account.deleteVoice(id).catch(() => {});
  }
  const audioIds = () => [...(audioKeys || [])];

  /* ---------- Sauvegarde / restauration ---------- */
  const blobToDataUrl = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
  // décode une data: URL sans réseau (fetch est bloqué dans l'artefact)
  function dataUrlToBlob(url) {
    const i = url.indexOf(',');
    const bin = atob(url.slice(i + 1));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new Blob([bytes], { type: url.slice(5, i).split(';')[0] || 'audio/webm' });
  }

  async function exportAll() {
    const audio = {};
    for (const id of audioKeys || []) {
      const b = await getAudio(id);
      if (b) audio[id] = await blobToDataUrl(b);
    }
    const data = { app: 'darija-daba', version: 1, exported: new Date().toISOString(), state: { ...state, settings: { ...state.settings, apiKey: '', geminiKey: '' } }, audio };
    const json = JSON.stringify(data);
    const filename = `darija-daba-sauvegarde-${U.dayKey()}.json`;
    const dl = await Platform.cap('downloads');
    if (dl) {
      try { await dl.save({ filename, data: json }); U.toast('Sauvegarde exportée'); }
      catch (e) { U.toast(e && e.code === 'declined' ? 'Export annulé' : 'Export indisponible ici'); }
      return;
    }
    if (Platform.artifact) { U.toast('Export indisponible dans cette vue'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  const str = v => (typeof v === 'string' ? v : '');
  /* Import atomique : rien ne change tant que le fichier n'est pas entièrement validé. */
  async function importAll(file) {
    const data = JSON.parse(await file.text());
    if (data.app !== 'darija-daba' || !data.state || typeof data.state !== 'object') throw new Error('Fichier non reconnu');
    const next = fromSaved(data.state);
    next.settings.apiKey = state.settings.apiKey;
    next.settings.geminiKey = state.settings.geminiKey;
    next.custom = (Array.isArray(next.custom) ? next.custom : [])
      .filter(c => c && typeof c.id === 'string' && c.dz && c.fr)
      .map(c => ({ id: c.id, dz: str(c.dz), fr: str(c.fr), ar: str(c.ar), note: str(c.note), emoji: str(c.emoji).slice(0, 8) }));
    let failedAudio = 0;
    for (const [id, url] of Object.entries(data.audio || {})) {
      try { await putAudio(id, dataUrlToBlob(String(url))); } catch (e) { failedAudio++; }
    }
    state = next;
    lastBody = '';
    save(true, { silent: true });
    if (window.Cloud) await Cloud.forcePush();
    return { failedAudio };
  }

  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignoré */ }
    load();
    lastBody = '';
    save(true, { silent: true });
    if (window.Cloud) Cloud.forcePush();
  }

  return {
    load, save, mergeIn, today, addXp, currentStreak, reset,
    get s() { return state; },
    loadAudioKeys, hasAudio, getAudio, putAudio, delAudio, audioIds,
    exportAll, importAll,
  };
})();
