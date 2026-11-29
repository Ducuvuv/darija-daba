/* Index du contenu : items (mots + phrases), cartes, progression par unité et par niveau. */
window.C = (() => {
  let items = [];
  const byId = new Map();
  const unitItems = new Map(); // uid -> [item]
  const LEVELS = ['A1', 'A2', 'B1', 'B2'];

  function build() {
    items = [];
    byId.clear();
    unitItems.clear();
    const seen = new Map();
    for (const u of DZ.units) {
      const list = [];
      const add = (raw, kind) => {
        const key = U.slug(raw.dz);
        if (!key) return;
        const prev = seen.get(key);
        if (prev && sameMeaning(prev.fr, raw.fr)) { if (!list.includes(prev)) list.push(prev); return; }
        const id = `${u.id}:${kind}:${key}`;
        if (byId.has(id)) return; // doublon exact dans la même unité
        const it = { id, uid: u.id, kind, ...raw };
        if (!prev) seen.set(key, it);
        items.push(it);
        byId.set(it.id, it);
        list.push(it);
      };
      // ordre d'apprentissage : 2 mots, 1 phrase, en alternance
      const v = u.vocab || [], p = u.phrases || [];
      let vi = 0, pi = 0;
      while (vi < v.length || pi < p.length) {
        if (vi < v.length) add(v[vi++], 'v');
        if (vi < v.length) add(v[vi++], 'v');
        if (pi < p.length) add(p[pi++], 'p');
      }
      unitItems.set(u.id, list);
    }
    const perso = [];
    for (const c of Store.s.custom) {
      const it = { uid: 'perso', kind: 'c', ...c };
      items.push(it);
      byId.set(it.id, it);
      perso.push(it);
    }
    unitItems.set('perso', perso);
  }

  // deux traductions désignent-elles la même chose ? (sert à séparer les homographes : sfer = zéro / jaune)
  const STOP = new Set(['les', 'des', 'une', 'est', 'pas', 'que', 'qui', 'pour', 'avec', 'dans', 'sur', 'ton', 'ta', 'tes', 'mon', 'ma', 'mes', 'son', 'sa', 'ses', 'quelqu', 'chose', 'etre', 'avoir', 'faire', 'tres']);
  function sameMeaning(a, b) {
    const words = x => new Set(U.normLatin(x).split(/[^a-z]+/).filter(w => w.length >= 3 && !STOP.has(w)));
    const wa = words(a), wb = words(b);
    if (!wa.size || !wb.size) return true;
    for (const w of wa) if (wb.has(w)) return true;
    return false;
  }

  const unit = id => DZ.units.find(u => u.id === id);
  const unitIdx = id => DZ.units.findIndex(u => u.id === id);
  const item = id => byId.get(id);
  const itemsOf = uid => unitItems.get(uid) || [];
  const card = cid => Store.s.cards[cid];
  const itemOfCard = cid => byId.get(cid.split('|')[0]);

  function isKnown(it) {
    const c = card(it.id + '|p');
    return !!(c && c.st === 'review' && c.S >= 7);
  }
  function isMastered(it) {
    const c = card(it.id + '|p');
    return !!(c && c.st === 'review' && c.S >= 21);
  }
  const isIntroduced = it => !!Store.s.introduced[it.id];

  function unitStats(uid) {
    const list = itemsOf(uid);
    let intro = 0, known = 0;
    for (const it of list) {
      if (isIntroduced(it)) intro++;
      if (isKnown(it)) known++;
    }
    return { total: list.length, intro, known, read: !!Store.s.lessonsRead[uid], pct: list.length ? intro / list.length : 0 };
  }

  function levelProgress() {
    return LEVELS.map(lv => {
      let total = 0, known = 0, intro = 0;
      for (const u of DZ.units.filter(u => u.level === lv)) {
        const st = unitStats(u.id);
        total += st.total; known += st.known; intro += st.intro;
      }
      return { level: lv, total, known, intro, pct: total ? known / total : 0 };
    });
  }

  /* Niveau estimé : le plus haut niveau dont ≥ 70 % des items sont connus (S ≥ 7 j). */
  function estimatedLevel() {
    const lp = levelProgress();
    let lvl = 'Débutant';
    for (const l of lp) {
      if (l.total && l.pct >= 0.7) lvl = l.level; else break;
    }
    return lvl;
  }

  function currentUnit() {
    const f = Store.s.focusUnit && unit(Store.s.focusUnit);
    if (f && unitStats(f.id).intro < unitStats(f.id).total) return f;
    return DZ.units.find(u => unitStats(u.id).intro < unitStats(u.id).total) || DZ.units[DZ.units.length - 1];
  }

  function nextNewItems(n) {
    const out = [];
    let u = currentUnit();
    let idx = DZ.units.indexOf(u);
    while (u && out.length < n) {
      for (const it of itemsOf(u.id)) {
        if (out.length >= n) break;
        if (!isIntroduced(it) && !out.includes(it)) out.push(it);
      }
      u = DZ.units[++idx];
    }
    return out;
  }

  function newToday() {
    const d = U.dayIndex();
    return Object.values(Store.s.introduced).filter(x => x === d).length;
  }

  function dueCards() {
    const d = U.dayIndex();
    const out = [];
    for (const [cid, c] of Object.entries(Store.s.cards)) {
      if (c.susp || c.grad || c.due > d || !byId.has(cid.split('|')[0])) continue;
      out.push(cid);
    }
    // les plus « en train d'être oubliées » d'abord
    return out.sort((a, b) => SRS.retrievability(card(a)) - SRS.retrievability(card(b)));
  }

  function maxStartedIdx() {
    let m = 0;
    for (const id of Object.keys(Store.s.introduced)) {
      const it = byId.get(id);
      if (it && it.uid !== 'perso') m = Math.max(m, unitIdx(it.uid));
    }
    return m;
  }
  const startedUnits = () => DZ.units.slice(0, maxStartedIdx() + 1);

  function drillsPool() {
    const out = [];
    // consignes orales des unités suffisamment entamées (≥ 50 % vus), sinon de toutes celles commencées
    let units = startedUnits().filter(u => { const s = unitStats(u.id); return s.intro >= Math.min(10, s.total * 0.5); });
    if (!units.length) units = startedUnits();
    for (const u of units) {
      (u.drills || []).forEach((d, i) => out.push({ ...d, key: `${u.id}#${i}`, uid: u.id }));
    }
    return out;
  }
  /* Choisit des consignes orales en privilégiant les moins pratiquées / ratées. */
  function pickDrills(n) {
    const pool = drillsPool();
    const st = Store.s.drills;
    const score = d => {
      const s = st[d.key];
      if (!s) return Math.random();
      return 1 + (s.ok / Math.max(1, s.n)) * 2 + Math.max(0, 5 - (U.dayIndex() - s.last)) * 0.5 + Math.random();
    };
    return pool.map(d => [score(d), d]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
  }

  function allMissions() {
    const out = [];
    for (const u of startedUnits()) (u.missions || []).forEach(m => out.push({ text: m, uid: u.id }));
    return out;
  }
  function missionOfDay(reroll = false) {
    const k = U.dayKey();
    const cur = Store.s.missions[k];
    if (cur && !reroll) return cur;
    const all = allMissions();
    if (!all.length) return null;
    const rnd = U.seeded(U.dayIndex() * 31 + (reroll ? Date.now() % 1000 : 0));
    const done = new Set(Object.values(Store.s.missions).filter(m => m.done).map(m => m.text));
    const fresh = all.filter(m => !done.has(m.text) && (!cur || m.text !== cur.text));
    const pool = fresh.length ? fresh : all;
    // privilégie l'unité en cours (ce que tu viens d'apprendre)
    const ci = DZ.units.indexOf(currentUnit());
    const recent = pool.filter(m => unitIdx(m.uid) >= ci - 2);
    const src = recent.length && rnd() < 0.7 ? recent : pool;
    const m = src[Math.floor(rnd() * src.length)];
    Store.s.missions[k] = { text: m.text, uid: m.uid, done: false };
    Store.save();
    return Store.s.missions[k];
  }

  function phraseOfDay() {
    const pool = items.filter(i => i.kind === 'p');
    if (!pool.length) return null;
    const intro = pool.filter(isIntroduced);
    const src = intro.length > 5 ? intro : pool.slice(0, 40);
    return src[Math.floor(U.seeded(U.dayIndex() * 7)() * src.length)];
  }

  function search(q) {
    q = U.normLatin(q);
    if (!q) return items;
    return items.filter(i => U.normLatin(i.dz).includes(q) || U.normLatin(i.fr).includes(q) || (i.ar || '').includes(q));
  }

  /* Paquet de flashcards. o.scope : 'all' | 'A1'…'B2' | 'unit:<id>' | 'perso' | 'leech' | 'seen'
     o.kinds : 'all' | 'v' (mots) | 'p' (phrases). Ordre du parcours conservé. */
  function deck(o = {}) {
    const sc = o.scope || 'all';
    let list;
    if (sc.startsWith('unit:')) list = itemsOf(sc.slice(5));
    else if (C.LEVELS.includes(sc)) list = DZ.units.filter(u => u.level === sc).flatMap(u => itemsOf(u.id));
    else if (sc === 'perso') list = itemsOf('perso');
    else if (sc === 'leech') list = leeches();
    else list = DZ.units.flatMap(u => itemsOf(u.id)).concat(itemsOf('perso'));
    if (sc === 'seen') list = list.filter(isIntroduced);
    if (o.kinds === 'v') list = list.filter(i => i.kind === 'v' || i.kind === 'c');
    if (o.kinds === 'p') list = list.filter(i => i.kind === 'p' || i.kind === 'c');
    return [...new Set(list)];
  }

  function leeches() {
    return items.filter(i => {
      const a = card(i.id + '|r'), b = card(i.id + '|p');
      return (a && a.lapses >= 4) || (b && b.lapses >= 4);
    });
  }

  function stats() {
    const cs = Object.values(Store.s.cards);
    return {
      items: items.length,
      introduced: Object.keys(Store.s.introduced).length,
      known: items.filter(isKnown).length,
      mastered: items.filter(isMastered).length,
      cards: cs.length,
      due: dueCards().length,
    };
  }

  function addCustom(data) {
    const it = { id: `perso:c:${Date.now().toString(36)}`, dz: data.dz, ar: data.ar || '', fr: data.fr, note: data.note || '', emoji: data.emoji || '👂' };
    Store.s.custom.push(it);
    Store.save();
    build();
    return byId.get(it.id);
  }
  function removeCustom(id) {
    Store.s.custom = Store.s.custom.filter(c => c.id !== id);
    Store.s.customDel = [...new Set([...(Store.s.customDel || []), id])];
    delete Store.s.cards[id + '|r'];
    delete Store.s.cards[id + '|p'];
    delete Store.s.introduced[id];
    Store.save();
    build();
  }

  /* Rendu de la darija selon le réglage d'écriture. */
  function dzHtml(x, cls = '') {
    const sc = Store.s.settings.script;
    const lat = `<span class="dz-lat">${U.esc(x.dz)}</span>`;
    const ar = x.ar ? `<span class="dz-ar" dir="rtl" lang="ar">${U.esc(U.arText(x.ar))}</span>` : '';
    // autre forme (Alger / Sétif) : affichée sous la forme principale
    const altAr = x.alt_ar ? `<span dir="rtl" lang="ar">${U.esc(U.arText(x.alt_ar))}</span>` : '';
    const alt = x.alt ? `<span class="dz-alt">ou ${sc === 'arabic' && altAr ? altAr : `<b>${U.esc(x.alt)}</b>${sc === 'both' && altAr ? ' ' + altAr : ''}`}</span>` : '';
    if (sc === 'latin' || !x.ar) return `<span class="dz ${cls}">${lat}${alt}</span>`;
    if (sc === 'arabic') return `<span class="dz ${cls}">${ar}${alt}</span>`;
    return `<span class="dz ${cls}">${lat}${ar}${alt}</span>`;
  }
  /* Toutes les façons acceptées de dire un item (pour le micro et la saisie). */
  const forms = x => [x.ar, x.dz, x.alt, x.alt_ar].filter(Boolean);

  return {
    LEVELS, build, unit, item, itemsOf, card, itemOfCard, get items() { return items; },
    isKnown, isMastered, isIntroduced, unitStats, levelProgress, estimatedLevel, currentUnit, nextNewItems, newToday,
    dueCards, pickDrills, drillsPool, missionOfDay, deck, phraseOfDay, search, leeches, stats, addCustom, removeCustom, dzHtml,
    startedUnits, forms,
  };
})();
