/* Synchronisation de la progression entre appareils. Deux « backends » possibles :
   - artefact claude.ai : base privée de l'artefact (data/users/<toi>/darija-…, découpée en documents de < 256 Kio) ;
   - compte en ligne (GitHub Pages / version PC) : table Supabase « progress » (voir js/account.js).

   Principe : on ne remplace jamais une progression par une autre, on les FUSIONNE (Store.merge) :
   chaque carte garde sa révision la plus récente, les journaux se cumulent. Chaque envoi complet
   pose un numéro de révision « rev » ; si le rev en ligne diffère de celui qu'on a vu en dernier
   (syncBase), un autre appareil a écrit entre-temps : on fusionne avant d'envoyer. */
window.Cloud = (() => {
  const BASE_KEY = 'darija-daba.syncBase';
  let backend = null, ready = false, timer = null, busy = false, again = false, failed = '';

  const baseKey = () => BASE_KEY + ':' + backend.id();
  function getBase() { try { return localStorage.getItem(baseKey()) || ''; } catch (e) { return ''; } }
  function setBase(v) { try { localStorage.setItem(baseKey(), v); } catch (e) { /* ignoré */ } }

  // ce qui ne doit jamais quitter l'appareil
  function shareable(st) {
    const { aiChats, ...rest } = st;
    return { ...rest, missions: pruneMissions(rest.missions || {}), settings: { ...rest.settings, apiKey: '', geminiKey: '' } };
  }
  // les missions anciennes ne servent qu'à éviter les répétitions : on garde 120 jours
  function pruneMissions(m) {
    const keys = Object.keys(m).sort().slice(-120);
    const out = {};
    for (const k of keys) out[k] = m[k];
    return out;
  }

  /* ---------- backend artefact claude.ai (capacité db) ---------- */
  function artifactBackend(db, uid) {
    const SHARDS = 12;
    const lastPushed = {};
    const ref = part => db.collection(`data/users/${uid}`).doc('darija-' + part);
    const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
    function parts(st) {
      const { cards, introduced, custom, log, missions, ...meta } = st;
      const out = { intro: { introduced: introduced || {} }, custom: { custom: custom || [] }, log: { log: log || {}, missions: missions || {} } };
      for (let k = 0; k < SHARDS; k++) out['cards' + k] = { cards: {} };
      for (const [cid, c] of Object.entries(cards || {})) out['cards' + (hash(cid) % SHARDS)].cards[cid] = c;
      out.meta = meta; // meta (qui porte rev) en dernier
      return out;
    }
    const get = async part => { const s = await ref(part).get(); return s.exists ? structuredClone(s.data()) : null; };
    return {
      id: () => 'art:' + uid,
      async getRev() { const m = await get('meta'); return m ? m.rev || 'sans-rev' : null; },
      async read() {
        const st = (await get('meta')) || {};
        const intro = await get('intro'), custom = await get('custom'), log = await get('log');
        st.introduced = (intro && intro.introduced) || {};
        st.custom = (custom && custom.custom) || [];
        st.log = (log && log.log) || {};
        st.missions = (log && log.missions) || {};
        st.cards = {};
        for (let k = 0; k < SHARDS; k++) { const s = await get('cards' + k); if (s) Object.assign(st.cards, s.cards || {}); }
        return st;
      },
      async write(state, rev) {
        const p = parts({ ...state, rev });
        for (const k of Object.keys(p)) {
          const json = JSON.stringify(p[k]);
          if (json.length > 250000) throw { code: 'too_big', message: k };
          if (k !== 'meta' && json === lastPushed[k]) continue;
          await ref(k).set(JSON.parse(json)); // une écriture à la fois
          lastPushed[k] = json;
        }
      },
      forget() { for (const k in lastPushed) delete lastPushed[k]; },
    };
  }

  /* Un cycle complet : lire le rev en ligne, fusionner si besoin, envoyer. */
  async function sync() {
    if (!ready) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const remoteRev = await backend.getRev();
      if (remoteRev && remoteRev !== getBase()) {
        // un autre appareil a écrit depuis notre dernière synchro : on fusionne
        const rs = await backend.read();
        if (rs) {
          Store.mergeIn(structuredClone(rs));
          backend.forget && backend.forget();
          C.build();
          if (!Session.active) App.refresh();
          U.toast('☁️ Progression synchronisée');
        }
      }
      const changed = !remoteRev || remoteRev !== Store.s.syncRev || Store.s.savedAt !== Store.s.syncSavedAt;
      if (changed) {
        const rev = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
        Store.s.syncRev = rev;
        Store.s.syncSavedAt = Store.s.savedAt;
        await backend.write(shareable(Store.s), rev);
        setBase(rev);
        Store.save(true, { silent: true });
      } else {
        setBase(remoteRev);
      }
      failed = '';
    } catch (e) {
      failed = e && e.code ? e.code : 'erreur';
      if (failed === 'quota_exceeded' || failed === 'too_big') U.toast('☁️ Synchro impossible : espace en ligne plein');
      else if (failed === 'revoked' || failed === 'not_granted') ready = false;
    }
    busy = false;
    if (again) { again = false; schedule(); }
  }

  function schedule() {
    if (!ready) return;
    clearTimeout(timer);
    timer = setTimeout(sync, 4000);
  }

  /* Écrase la version en ligne par l'état local (après un import ou une remise à zéro). */
  async function forcePush() {
    if (!ready) return;
    backend.forget && backend.forget();
    busy = true;
    try {
      const rev = 'reset-' + Date.now().toString(36);
      Store.s.syncRev = rev;
      await backend.write(shareable(Store.s), rev);
      setBase(rev);
      failed = '';
    } catch (e) { failed = (e && e.code) || 'erreur'; }
    busy = false;
  }

  async function init() {
    if (Platform.artifact) {
      const db = await Platform.cap('db');
      const user = await Platform.cap('user');
      const uid = user && await user.id();
      if (!db || !uid) return;
      backend = artifactBackend(db, uid);
    } else if (window.Account && Account.ready) {
      backend = Account.backend;
    } else return;
    try { await backend.getRev(); } catch (e) { return; } // la base répond-elle ?
    ready = true;
    await sync();
    if (window.Account && Account.ready) Account.syncVoices().catch(() => {});
    document.addEventListener('visibilitychange', () => { clearTimeout(timer); sync(); });
    setInterval(() => { if (!document.hidden) sync(); }, 60000);
  }

  return {
    init, schedule, forcePush, idle() {},
    get active() { return ready; },
    get failed() { return failed; },
  };
})();
