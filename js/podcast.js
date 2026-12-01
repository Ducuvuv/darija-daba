/* Podcasts en darija : Gemini écrit l'épisode (ta bible de série + tes mots connus + quelques
   mots nouveaux), puis le fait jouer par plusieurs voix. L'épisode est enregistré sur l'appareil
   (écoute hors ligne, écran verrouillé) et copié dans ton compte pour tes autres appareils.
   Version site / PC uniquement : claude.ai bloque les appels vers Google dans les artefacts. */
window.Pod = (() => {
  const API = 'https://generativelanguage.googleapis.com/v1beta';
  const TEXT_MODEL = 'gemini-3.8-flash';
  const TTS_MODEL = 'gemini-3.8-flash-tts';
  const TTS_LITE = 'gemini-3.8-flash-lite-tts'; // quota séparé : prend le relais quand le premier est épuisé
  const LENGTHS = {
    court: { words: 380, newWords: 5, label: 'Court (~3 min)' },
    moyen: { words: 750, newWords: 8, label: 'Moyen (~6 min)' },
    long: { words: 1150, newWords: 10, label: 'Long (~10 min)' },
  };
  const LEVELS = { auto: 'Selon ta progression', A2: 'A2 (je comprends les bases)', B1: 'B1 (je suis une conversation simple)', B2: 'B2 (je comprends presque tout)' };
  const SPEEDS = { lent: 'Lente et claire', normal: 'Naturelle' };
  const MALE = ['Charon', 'Puck', 'Orus', 'Iapetus', 'Fenrir', 'Algenib', 'Umbriel', 'Alnilam', 'Achird', 'Sadaltager', 'Enceladus', 'Rasalgethi'];
  const FEMALE = ['Kore', 'Zephyr', 'Leda', 'Aoede', 'Gacrux', 'Callirrhoe', 'Autonoe', 'Despina', 'Sulafat', 'Achernar', 'Vindemiatrix', 'Erinome'];

  /* ---------- État (synchronisé) et réglages ---------- */
  function st() {
    const s = Store.s;
    if (!s.podcasts) s.podcasts = { eps: {}, custom: {}, del: [] };
    s.podcasts.eps = s.podcasts.eps || {};
    s.podcasts.custom = s.podcasts.custom || {};
    s.podcasts.del = s.podcasts.del || [];
    return s.podcasts;
  }
  function settings() {
    Store.s.settings.pod = Object.assign({ len: 'moyen', speed: 'normal', level: 'auto' }, Store.s.settings.pod || {});
    return Store.s.settings.pod;
  }
  const allSeries = () => window.PodSeries.concat(Object.values(st().custom));
  const series = id => allSeries().find(s => s.id === id);
  const episodes = sid => Object.values(st().eps).filter(e => e.sid === sid).sort((a, b) => a.n - b.n || a.created - b.created);

  /* ---------- Fichiers sur l'appareil (IndexedDB) ---------- */
  let dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise((res, rej) => {
        const r = indexedDB.open('darija-daba-pod', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('files');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('files', mode);
      const req = fn(t.objectStore('files'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new DOMException('Transaction annulée', 'AbortError'));
    });
  }
  const putFile = (k, v) => tx('readwrite', s => s.put(v, k));
  const getFile = k => tx('readonly', s => s.get(k)).catch(() => null);
  const delFile = k => tx('readwrite', s => s.delete(k)).catch(() => {});
  const fileKeys = () => tx('readonly', s => s.getAllKeys()).catch(() => []);

  /* script (texte) d'un épisode : sur l'appareil, sinon dans le compte */
  async function getScript(id) {
    let s = await getFile(id + ':json');
    if (!s && window.Account && Account.ready) {
      const b = await Account.getPod(id + '.json').catch(() => null);
      if (b) { try { s = JSON.parse(await b.text()); await putFile(id + ':json', s); } catch (e) { s = null; } }
    }
    return s || null;
  }
  async function getAudio(id) {
    let b = await getFile(id + ':mp3');
    if (!b && window.Account && Account.ready) {
      b = await Account.getPod(id + '.mp3').catch(() => null);
      if (b) await putFile(id + ':mp3', b);
    }
    return b || null;
  }
  async function isOffline(id) { return !!(await getFile(id + ':mp3')) && !!(await getFile(id + ':json')); }

  /* ---------- Appels Gemini ---------- */
  const sleep = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Annulé', 'AbortError')); }, { once: true });
  });
  function apiError(status, txt) {
    const t = String(txt || '');
    let msg = `Erreur Gemini (${status})`;
    if (/API key not valid|API_KEY_INVALID/i.test(t)) msg = 'Clé API Gemini refusée : vérifie-la dans l\'écran du prof vocal.';
    else if (status === 403) msg = 'Ta clé n\'a pas accès à ce modèle (vérifie qu\'elle est bien limitée à « Gemini API » sur aistudio.google.com).';
    else if (status === 404) msg = 'Modèle Gemini indisponible avec cette clé.';
    else if (status === 429 && /limit:\s*0\b/.test(t)) msg = 'Ce modèle n\'est pas inclus dans le quota gratuit de ta clé : active la facturation sur aistudio.google.com (tes crédits Google AI Pro la couvrent).';
    else if (status === 429) msg = /per[ _]?day|PerDay|daily/i.test(t) ? 'Quota Gemini du jour atteint (il se recharge à 9 h, heure de Paris). Avec la facturation activée, plus de limite.' : 'Trop de demandes à Gemini : réessaie dans une minute.';
    else if (status >= 500) msg = 'Gemini est surchargé pour le moment : réessaie dans quelques minutes.';
    const m = /"message":\s*"([^"]+)"/.exec(t);
    const e = new Error(msg);
    e.status = status;
    e.daily = status === 429 && /per[ _]?day|PerDay|daily|limit:\s*0\b/i.test(t);
    e.detail = m ? m[1] : t.slice(0, 300);
    return e;
  }
  async function call(path, body, { signal, onWait, retries = 5 } = {}) {
    const key = Store.s.settings.geminiKey;
    if (!key) { const e = new Error('Ajoute d\'abord ta clé Gemini (écran Prof vocal).'); e.nokey = true; throw e; }
    for (let attempt = 0; ; attempt++) {
      let r;
      try {
        r = await fetch(API + path, {
          method: 'POST', signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key.trim() },
          body: JSON.stringify(body),
        });
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        if (attempt < 2) { await sleep(3000, signal); continue; }
        const err = new Error('Connexion à Gemini impossible (réseau coupé ?). Réessaie.');
        err.detail = e.message;
        throw err;
      }
      if (r.ok) return r.json();
      const txt = await r.text().catch(() => '');
      const daily = /per[ _]?day|PerDay|daily|limit:\s*0\b/i.test(txt);
      if ((r.status === 429 && !daily) || r.status === 500 || r.status === 503) {
        if (attempt < retries) {
          const m = /retry in ([\d.]+)s/i.exec(txt) || /"retryDelay":\s*"(\d+)/.exec(txt);
          const wait = Math.min(retries < 5 ? 25 : 70, Math.ceil(m ? +m[1] : 8 * (attempt + 1)));
          if (onWait) onWait(wait);
          await sleep(wait * 1000, signal);
          continue;
        }
      }
      const err = apiError(r.status, txt);
      err.model = body.model;
      throw err;
    }
  }
  /* parcourt la réponse (Interactions API ou generateContent) pour trouver le texte ou l'audio */
  function collect(json, kind) {
    const out = [];
    const walk = o => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (kind === 'text' && typeof o.text === 'string' && (o.type === 'text' || !o.type) && !o.thought) out.push(o.text);
      if (kind === 'audio' && typeof o.data === 'string' && (o.type === 'audio' || /audio/.test(o.mime_type || o.mimeType || ''))) out.push(o);
      for (const k in o) if (k !== 'input' && k !== 'text' && k !== 'data') walk(o[k]);
    };
    walk(json.steps || json.outputs || json.candidates || json);
    return out;
  }
  function parseJSON(raw) {
    const s = String(raw || '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(s); } catch (e) { /* on cherche l'objet */ }
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
    throw new Error('Réponse de Gemini illisible, réessaie.');
  }
  /* autres modèles texte disponibles avec ta clé (chacun a son propre quota) : relais si le premier est saturé */
  async function textModels() {
    const s = settings();
    if (s.tm && Date.now() - s.tm.at < 864e5 && s.tm.list.length) return [TEXT_MODEL, ...s.tm.list];
    let list = [];
    try {
      const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': String(Store.s.settings.geminiKey || '').trim() } });
      if (r.ok) {
        const j = await r.json();
        const ver = n => (/gemini-(\d+(?:\.\d+)?)/.exec(n) || [0, 0])[1] * 1;
        list = (j.models || [])
          .filter(m => (m.supportedGenerationMethods || ['generateContent']).includes('generateContent'))
          .map(m => String(m.name || '').replace(/^models\//, ''))
          .filter(n => /^gemini-/.test(n) && n !== TEXT_MODEL && !/tts|live|image|audio|embed|robotics|computer|native|thinking-exp|learnlm|aqa|veo|imagen/i.test(n))
          .sort((a, b) => (/flash/.test(b) - /flash/.test(a)) || (/preview|exp/.test(a) - /preview|exp/.test(b)) || ver(b) - ver(a))
          .slice(0, 3);
      }
    } catch (e) { /* liste indisponible */ }
    s.tm = { at: Date.now(), list };
    Store.save();
    return [TEXT_MODEL, ...list];
  }
  /* erreur pour laquelle un autre modèle peut réussir (quota, surcharge, modèle absent) */
  const switchable = e => e && !e.nokey && e.name !== 'AbortError' && !/API key not valid|refusée/i.test(e.message + (e.detail || '')) && (e.status === 429 || e.status >= 500 || e.status === 404 || e.status === 403);
  async function withModels(run, opts) {
    const models = await textModels();
    let last;
    for (let k = 0; k < models.length; k++) {
      const m = models[k];
      try { return await run(m, { ...opts, retries: 2 }); }
      catch (e) {
        e.model = e.model || m;
        last = e;
        if (!switchable(e) || k === models.length - 1) throw e;
        if (opts.onSwitch) opts.onSwitch(models[k + 1]);
      }
    }
    throw last;
  }
  async function genJSON(prompt, schema, opts = {}) {
    const json = await withModels(async (model, o) => {
      try {
        return await call('/interactions', { model, input: prompt, response_format: { type: 'text', mime_type: 'application/json', schema } }, o);
      } catch (e) {
        if (e.status !== 400 && e.status !== 404) throw e;
        if (/API key not valid/i.test(e.detail || '')) throw e;
        // repli : ancienne API generateContent, JSON demandé sans schéma strict
        return call(`/models/${model}:generateContent`, { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }, o);
      }
    }, opts);
    const texts = json.output_text ? [json.output_text] : collect(json, 'text');
    for (let i = texts.length - 1; i >= 0; i--) { try { return parseJSON(texts[i]); } catch (e) { /* suivant */ } }
    return parseJSON(texts.join(''));
  }
  async function genText(prompt, opts = {}) {
    const json = await withModels(async (model, o) => {
      try { return await call('/interactions', { model, input: prompt, tools: [{ type: 'google_search' }] }, o); }
      catch (e) {
        if (e.status !== 400) throw e;
        return call('/interactions', { model, input: prompt }, o);
      }
    }, opts);
    return json.output_text || collect(json, 'text').join('\n');
  }

  /* ---------- Voix ---------- */
  const spk = name => String(name).normalize('NFD').replace(/[^\w ]/g, '').trim() || 'Voix';
  /* voix algériennes de la bibliothèque étendue, si Google en propose pour ta clé */
  async function dzVoices() {
    const s = settings();
    if (s.dz && Date.now() - s.dz.at < 7 * 864e5) return s.dz.list;
    const key = Store.s.settings.geminiKey;
    let list = [];
    for (const q of ['language_code=ar-DZ', 'region_code=DZ', 'accent=Algerian', 'search=Algeria', 'search=Algerian']) {
      try {
        const r = await fetch(`${API}/voices?${q}&page_size=100`, { headers: { 'x-goog-api-key': key } });
        if (!r.ok) continue;
        const j = await r.json();
        list = (j.voices || []).filter(v => /\bDZ\b|ar-DZ|alg[eé]ri/i.test([v.language_code, v.languageCode, v.region_code, v.regionCode, v.accent, v.description, v.display_name, v.displayName].join(' ')));
        if (list.length) break;
      } catch (e) { /* pas de bibliothèque : voix standard */ }
    }
    s.dz = {
      at: Date.now(),
      list: list.map(v => ({ id: v.id || String(v.name || '').replace(/^voices\//, ''), gender: /female|femme|féminin/i.test(v.gender || '') ? 'f' : 'm', name: v.display_name || v.displayName || v.id || v.name })).filter(v => v.id),
    };
    Store.save();
    return s.dz.list;
  }
  function castVoices(ser, dz) {
    const map = {};
    const usedDz = { m: 0, f: 0 };
    const taken = new Set();
    for (const c of ser.cast) {
      const g = c.gender === 'f' ? 'f' : 'm';
      const pool = (dz || []).filter(v => v.gender === g);
      let v = pool.length ? pool[usedDz[g]++ % pool.length].id : (c.voice || (g === 'f' ? FEMALE[0] : MALE[0]));
      if (taken.has(v) && !pool.length) v = (g === 'f' ? FEMALE : MALE).find(x => !taken.has(x)) || v;
      taken.add(v);
      map[c.name] = v;
    }
    return map;
  }

  /* ---------- Vocabulaire : ce que tu connais, ce qui est nouveau ---------- */
  const FUNC = ('a w ou wa f fi l el li ma ch men mel m3a 3la 3and 3endi ana nta nti howa hiya 7na ntouma houma rani rak raki rah raha rahoum rana kayen kayna makanch wach kifach ki win wayen waqtach 3lach 3lah chkoun ach bach kima hadi hada hadou hadak hadik hadouk ya ih la lala sa7 bezzaf chwiya ghir bark tani drok dork daba ga3 gaa yak hna temma b bla kan kanet kanou ykoun tkoun nkoun gal galet galou golt goul n9oul 9al 9alet y9oul ygoul tgoul ngoul ani wah iya mlih mli7 kach ay kol koll ba3d gbel 9bel m3ah m3aha m3ahoum lih liha lihoum fih fiha yaw ya3ni ah oh').split(' ');
  const tokens = s => String(s || '').toLowerCase().replace(/<[^>]*>/g, ' ').split(/[^a-z0-9'éèêàâîôûç]+/).map(t => t.replace(/^'+|'+$/g, '')).filter(t => t && !/^\d+$/.test(t));
  function knownSet() {
    const set = new Set(FUNC);
    for (const it of C.items) if (C.isIntroduced(it)) tokens([it.dz, it.alt].join(' ')).forEach(t => set.add(t));
    return set;
  }
  function knownList(max = 380) {
    const intro = C.items.filter(C.isIntroduced);
    intro.sort((a, b) => (C.isKnown(b) ? 1 : 0) - (C.isKnown(a) ? 1 : 0));
    return intro.slice(0, max).map(i => i.dz);
  }
  function pickNewWords(k) {
    const fresh = C.nextNewItems(k * 4).filter(it => tokens(it.dz).length <= 3);
    const weak = C.leeches().slice(0, 2);
    return fresh.slice(0, Math.max(1, k - weak.length)).concat(weak).slice(0, k);
  }
  function coverage(script, ser) {
    const known = knownSet();
    const names = new Set(ser.cast.flatMap(c => tokens(c.name)));
    let total = 0, ok = 0;
    const unknown = new Map();
    for (const l of script.lines) {
      for (const t of tokens(l.dz)) {
        if (names.has(t)) continue;
        total++;
        if (known.has(t)) ok++;
        else unknown.set(t, (unknown.get(t) || 0) + 1);
      }
    }
    return { pct: total ? Math.round((ok / total) * 100) : 0, total, unknown: [...unknown.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(x => x[0]) };
  }

  /* ---------- Consignes données à Gemini ---------- */
  const DIALECT = `DARIJA : la darija de Sétif / El Eulma et d'Alger. Utilise la forme commune aux deux villes ; si elles diffèrent, la forme de Sétif / El Eulma (gal, ngoul, gaddach, gahwa, gbel, negder, drok/dork). N'utilise JAMAIS de formes marocaines, tunisiennes, égyptiennes ou de l'Ouest algérien (pas de kirak, wakha, bghit, 3afak, daba, barcha, sifet) ni d'arabe standard littéraire (sauf une citation ou une formule religieuse courante). Dis « wach » (pas « wesh »). Des mots français courants comme en vrai (« normal », « la voiture » restent possibles mais rares).`;
  const ARABIZI = `ÉCRITURE de chaque réplique :
- "ar" : la réplique en écriture arabe, telle qu'elle se PRONONCE en darija (ڨ pour le son g, voyelles longues écrites, pas de harakat). C'est ce texte qui sera lu à voix haute : tu peux y mettre des balises vocales en anglais entre chevrons, avec parcimonie : <laugh>, <sigh>, <gasp>, <whispers>, <short pause>, <long pause>.
- "dz" : exactement la même phrase en arabizi (3=ع, 7=ح, 9=ق prononcé q, g=ڨ, gh=غ, kh=خ, ch=ش, j=ج, ou=و voyelle, e=voyelle brève ; consonne doublée = chedda). Sans balises.
- "fr" : traduction française naturelle. Sans balises.
- "style" : l'émotion ou le ton en quelques mots d'anglais (ex. "whispering, scared", "excited, fast", "tired, sad"), vide si neutre.`;

  function levelText() {
    const l = settings().level;
    if (l && l !== 'auto') return l;
    const e = C.estimatedLevel();
    return e === 'Débutant' ? 'A2 (débutant qui comprend un peu grâce à sa famille)' : e;
  }

  function episodePrompt(ser, n, prev, newWords, L, topic) {
    const cast = ser.cast.map(c => `- ${c.name} (${c.role}, ${c.gender === 'f' ? 'femme' : 'homme'}) : ${c.desc}`).join('\n');
    const recaps = prev.filter(e => e.recap).slice(-6).map(e => `Épisode ${e.n} — ${e.title} : ${e.recap}`).join('\n');
    const beat = ser.beats && ser.beats[(n - 1) % Math.max(1, ser.beats.length)];
    let plan;
    if (ser.talk) {
      plan = `FORMAT : émission de radio / podcast à deux animateurs (pas de narrateur). Intro dynamique de l'émission (« ${ser.title} », épisode ${n}), présentation du sujet, débat avec des avis opposés, anecdotes, une petite rubrique (vrai ou faux, ou réaction d'un auditeur racontée par un animateur), conclusion et au revoir.
SUJET DE CET ÉPISODE : ${topic || 'choisis un sujet qui fait vraiment parler en ce moment (sport, séries, musique, réseaux sociaux, insolite) et qui intéresse un jeune franco-algérien'}.`;
    } else if (ser.episodic) {
      plan = `FORMAT : chaque épisode est une histoire COMPLÈTE (début, milieu, fin), avec les personnages récurrents.
HISTOIRE DE CET ÉPISODE (n° ${n}) : ${topic || (n <= ser.beats.length ? beat : 'invente une nouvelle histoire originale dans l\'esprit de la série, différente des précédentes')}.`;
    } else {
      const arc = ser.beats.map((b, i) => `${i + 1}. ${b}${i + 1 === n ? '   ← CET ÉPISODE' : ''}`).join('\n');
      plan = `FORMAT : feuilleton. Épisode ${n} de la saison. Plan de la saison :
${arc}
${n > ser.beats.length ? `La saison 1 est finie : écris l'épisode ${n} comme la suite logique (saison 2), en relançant les intrigues.` : ''}${topic ? `\nIdée demandée par l'auditeur pour cet épisode : ${topic}` : ''}
Ouvre par un « précédemment » très court du narrateur (sauf épisode 1) et termine par un cliffhanger.`;
    }
    const nw = newWords.map(w => `- ${w.dz}${w.alt ? ` (Alger : ${w.alt})` : ''} = ${w.fr}`).join('\n');
    return `Tu es un excellent scénariste et dialoguiste de podcasts audio en darija algérienne. Tu écris un épisode captivant, qui donne envie d'écouter la suite, pour un auditeur qui apprend la darija.

SÉRIE : « ${ser.title} » — ${ser.genre}.
Pitch : ${ser.pitch}
Univers : ${ser.setting}
Ton : ${ser.tone}
PERSONNAGES (utilise EXACTEMENT ces noms dans "speaker") :
${cast}

${plan}
${recaps ? `\nCE QUI S'EST PASSÉ AVANT :\n${recaps}\n` : ''}
L'AUDITEUR : un homme francophone élevé en France, parents de Sétif / El Eulma. Niveau d'écoute : ${levelText()}. RÈGLE D'OR : il doit comprendre environ 90 % des mots, et découvrir environ 10 % de nouveautés.
- Utilise surtout le vocabulaire qu'il connaît (liste plus bas) et la darija de tous les jours la plus fréquente.
- Introduis CES MOTS NOUVEAUX, chacun au moins 3 fois, dans des situations qui rendent le sens évident (le contexte, un geste raconté, une reformulation par un autre personnage) :
${nw || '- (choisis toi-même 6 mots utiles du quotidien)'}
- Pas d'autres mots rares. Phrases courtes à moyennes, beaucoup de dialogues vivants, répétitions naturelles, émotions fortes.
- Longueur : environ ${L.words} mots de darija au total, en répliques de 1 à 3 phrases.
- Pas de didascalies dans le texte : les émotions vont dans "style", les bruits humains dans les balises vocales.
- MISE EN SCÈNE (contrainte technique de l'enregistrement) : découpe l'épisode en 3 à 6 scènes ; dans chaque scène, au plus DEUX personnages parlent. Le narrateur intervient surtout entre les scènes, en une ou deux répliques, pas au milieu des dialogues.

${DIALECT}

${ARABIZI}

À RENDRE (JSON) : title (titre de l'épisode en français), title_dz (en arabizi), summary_fr (2 phrases d'accroche sans spoiler), recap_fr (ce qui se passe dans l'épisode, 3-4 phrases, pour la continuité), lines (les répliques dans l'ordre), new_words (les mots nouveaux réellement utilisés : dz, ar, fr), questions (3 questions de compréhension : dz, fr, answer_fr).

MOTS QU'IL CONNAÎT DÉJÀ : ${knownList().join(', ') || '(presque rien dans l\'appli : reste très simple et très fréquent)'}`;
  }

  const SCRIPT_SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string' }, title_dz: { type: 'string' }, summary_fr: { type: 'string' }, recap_fr: { type: 'string' },
      lines: { type: 'array', items: { type: 'object', properties: {
        speaker: { type: 'string' }, ar: { type: 'string' }, dz: { type: 'string' }, fr: { type: 'string' }, style: { type: 'string' },
      }, required: ['speaker', 'ar', 'dz', 'fr'] } },
      new_words: { type: 'array', items: { type: 'object', properties: { dz: { type: 'string' }, ar: { type: 'string' }, fr: { type: 'string' } }, required: ['dz', 'fr'] } },
      questions: { type: 'array', items: { type: 'object', properties: { dz: { type: 'string' }, fr: { type: 'string' }, answer_fr: { type: 'string' } }, required: ['fr'] } },
    },
    required: ['title', 'summary_fr', 'recap_fr', 'lines'],
  };

  function cleanScript(raw, ser) {
    const names = ser.cast.map(c => c.name);
    const fix = name => names.find(x => x.toLowerCase() === String(name || '').trim().toLowerCase()) || names.find(x => String(name || '').toLowerCase().includes(x.toLowerCase())) || names[0];
    const lines = (Array.isArray(raw.lines) ? raw.lines : [])
      .map(l => ({ speaker: fix(l.speaker), ar: String(l.ar || '').trim(), dz: String(l.dz || '').replace(/<[^>]*>/g, '').trim(), fr: String(l.fr || '').replace(/<[^>]*>/g, '').trim(), style: String(l.style || '').trim().slice(0, 80) }))
      .filter(l => l.ar && l.dz);
    if (lines.length < 4) throw new Error('Gemini a renvoyé un épisode vide, réessaie.');
    return {
      title: String(raw.title || 'Épisode').slice(0, 120), title_dz: String(raw.title_dz || '').slice(0, 120),
      summary_fr: String(raw.summary_fr || ''), recap_fr: String(raw.recap_fr || '').slice(0, 700), lines,
      new_words: (Array.isArray(raw.new_words) ? raw.new_words : []).filter(w => w && w.dz && w.fr).slice(0, 15).map(w => ({ dz: String(w.dz), ar: String(w.ar || ''), fr: String(w.fr) })),
      questions: (Array.isArray(raw.questions) ? raw.questions : []).filter(q => q && q.fr).slice(0, 5).map(q => ({ dz: String(q.dz || ''), fr: String(q.fr), answer_fr: String(q.answer_fr || '') })),
    };
  }

  /* ---------- Audio : synthèse, assemblage, MP3 ---------- */
  const RATE = 24000;
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function pcmOf(parts) {
    const arrays = parts.map(p => {
      let u = b64ToBytes(p.data);
      // en-tête WAV éventuel (44 octets)
      if (u.length > 44 && u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46) u = u.subarray(44);
      return u;
    });
    const len = arrays.reduce((n, a) => n + (a.length & ~1), 0);
    const out = new Uint8Array(len);
    let o = 0;
    for (const a of arrays) { out.set(a.subarray(0, a.length & ~1), o); o += a.length & ~1; }
    return new Int16Array(out.buffer);
  }
  function chunkLines(lines) {
    const chunks = [];
    let cur = [], who = new Set(), chars = 0;
    lines.forEach((l, i) => {
      const next = new Set(who).add(l.speaker);
      if (cur.length && (next.size > 2 || chars + l.ar.length > 2200)) { chunks.push(cur); cur = []; who = new Set(); chars = 0; }
      cur.push({ ...l, i });
      who.add(l.speaker);
      chars += l.ar.length;
    });
    if (cur.length) chunks.push(cur);
    return chunks;
  }
  async function ttsChunk(chunk, voices, signal, onWait) {
    const who = [...new Set(chunk.map(l => l.speaker))];
    const base = ['Algerian Arabic (Darija) accent', settings().speed === 'lent' ? 'speaking slowly and clearly' : 'natural pace'];
    const content = chunk.map(l => ({
      type: 'text', text: l.ar,
      annotations: [{ type: 'speech_metadata', ...(who.length > 1 ? { speaker: spk(l.speaker) } : {}), style: base.concat(l.style ? [l.style] : []).join(', ') }],
    }));
    const speech_config = who.length > 1 ? { speakers: who.map(s => ({ speaker: spk(s), voice: voices[s] })) } : [{ voice: voices[who[0]] }];
    const body = model => ({
      model,
      input: [{ type: 'user_input', content }],
      response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: RATE },
      generation_config: { speech_config },
    });
    const set = settings();
    const today = new Date().toDateString();
    const order = set.ttsLite === today ? [TTS_LITE, TTS_MODEL] : [TTS_MODEL, TTS_LITE];
    let json;
    for (let k = 0; k < order.length; k++) {
      try { json = await call('/interactions', body(order[k]), { signal, onWait }); break; }
      catch (e) {
        e.model = order[k];
        const switchable = e.daily || e.status === 404 || e.status === 403;
        if (!switchable || k === order.length - 1) throw e;
        if (order[k] === TTS_MODEL) { set.ttsLite = today; Store.save(); }
      }
    }
    const parts = collect(json, 'audio');
    if (!parts.length) throw new Error('Gemini n\'a pas renvoyé d\'audio.');
    return pcmOf(parts);
  }
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function wavBlob(pcm) {
    const buf = new ArrayBuffer(44 + pcm.length * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
    v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return new Blob([buf], { type: 'audio/wav' });
  }
  async function toMp3(pcm) {
    try {
      if (!window.lamejs) await loadScript('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js');
      const enc = new window.lamejs.Mp3Encoder(1, RATE, 56);
      const out = [];
      const B = 1152;
      for (let i = 0, k = 0; i < pcm.length; i += B, k++) {
        const b = enc.encodeBuffer(pcm.subarray(i, i + B));
        if (b.length) out.push(new Uint8Array(b));
        if (k % 500 === 0) await new Promise(r => setTimeout(r));
      }
      const end = enc.flush();
      if (end.length) out.push(new Uint8Array(end));
      return new Blob(out, { type: 'audio/mpeg' });
    } catch (e) {
      return wavBlob(pcm); // encodeur indisponible : WAV (plus lourd, mais lisible partout)
    }
  }

  /* ---------- Génération d'un épisode (une seule à la fois, continue si tu changes d'écran) ---------- */
  const job = { active: false, sid: null, id: null, step: '', pct: 0, error: '', detail: '', ctrl: null };
  function fail(e) {
    const abort = e.name === 'AbortError';
    job.error = abort ? 'Génération annulée.' : (e.message || String(e));
    job.detail = abort ? '' : [e.status ? `HTTP ${e.status}` : '', e.model || '', e.detail || (e.stack ? String(e.stack).split('\n')[0] : '')].filter(Boolean).join(' · ');
    settings().lastErr = abort ? null : { sid: job.sid, id: job.id, msg: job.error, detail: job.detail, at: Date.now() };
    Store.save();
  }
  function clearError() { job.error = job.detail = ''; settings().lastErr = null; Store.save(); emit(); }
  const listeners = new Set();
  const emit = () => listeners.forEach(f => { try { f(job); } catch (e) { /* écran fermé */ } });
  const onJob = f => { listeners.add(f); return () => listeners.delete(f); };
  const step = (s, p) => { job.step = s; if (p !== undefined) job.pct = p; emit(); };

  async function generate(sid, { topic = '' } = {}) {
    if (job.active) throw new Error('Un épisode est déjà en préparation.');
    const ser = series(sid);
    if (!ser) throw new Error('Série introuvable');
    Object.assign(job, { active: true, sid, id: null, error: '', detail: '', pct: 0, ctrl: new AbortController() });
    settings().lastErr = null;
    try {
      const L = LENGTHS[settings().len] || LENGTHS.moyen;
      const prev = episodes(sid);
      const n = (prev.length ? Math.max(...prev.map(e => e.n)) : 0) + 1;
      step('✍️ Gemini écrit l\'épisode…', 0.04);
      const words = pickNewWords(L.newWords);
      const raw = await genJSON(episodePrompt(ser, n, prev, words, L, topic), SCRIPT_SCHEMA, { signal: job.ctrl.signal, onWait: w => step(`⏳ Gemini est occupé, nouvel essai dans ${w} s…`), onSwitch: m => step(`🔁 Modèle saturé : je passe à ${m}…`) });
      const script = cleanScript(raw, ser);
      const id = `${sid}-${n}-${Date.now().toString(36)}`;
      Object.assign(script, { id, sid, n, topic });
      script.coverage = coverage(script, ser);
      await putFile(id + ':json', script);
      st().eps[id] = { id, sid, n, title: script.title, title_dz: script.title_dz, summary: script.summary_fr, recap: script.recap_fr, created: Date.now(), dur: 0, cov: script.coverage.pct, pos: 0, done: false, audio: false };
      Store.save();
      job.id = id;
      await synthesize(id);
      U.toast(`🎧 Épisode prêt : ${script.title}`, 3500);
      return id;
    } catch (e) {
      fail(e);
      throw e;
    } finally {
      job.active = false;
      job.ctrl = null;
      emit();
    }
  }

  /* fabrique (ou reprend) l'audio d'un épisode dont le texte existe déjà */
  async function synthesize(id) {
    const own = !job.active;
    if (own) { Object.assign(job, { active: true, sid: (st().eps[id] || {}).sid, id, error: '', detail: '', pct: 0.3, ctrl: new AbortController() }); settings().lastErr = null; }
    try {
      const script = await getScript(id);
      const ser = series(script.sid);
      step('🎙️ Choix des voix…', 0.3);
      const dz = await dzVoices().catch(() => []);
      let voices = castVoices(ser, dz);
      const chunks = chunkLines(script.lines);
      const pcms = [];
      for (let c = 0; c < chunks.length; c++) {
        step(`🎙️ Enregistrement des voix… ${c + 1}/${chunks.length}`, 0.3 + 0.6 * (c / chunks.length));
        let pcm = await getFile(`${id}:c${c}`);
        if (!pcm) {
          try {
            pcm = await ttsChunk(chunks[c], voices, job.ctrl.signal, w => step(`⏳ Limite de Gemini, reprise dans ${w} s… (${c + 1}/${chunks.length})`));
          } catch (e) {
            // une voix algérienne refusée : on repasse aux voix standard
            if (e.status === 400 && dz.length) {
              settings().dz = { at: Date.now(), list: [] };
              voices = castVoices(ser, []);
              pcm = await ttsChunk(chunks[c], voices, job.ctrl.signal);
            } else throw e;
          }
          await putFile(`${id}:c${c}`, pcm);
        }
        pcms.push(pcm);
      }
      step('🎚️ Montage de l\'épisode…', 0.92);
      // assemblage avec un petit silence entre les blocs + horodatage approximatif de chaque réplique
      const gap = new Int16Array(Math.round(RATE * 0.45));
      const total = pcms.reduce((n, p) => n + p.length + gap.length, 0);
      const all = new Int16Array(total);
      const timing = new Array(script.lines.length);
      let o = 0;
      pcms.forEach((p, c) => {
        all.set(p, o);
        const t0 = o / RATE, dur = p.length / RATE;
        const weights = chunks[c].map(l => l.ar.replace(/<[^>]*>/g, '').length + 6);
        const sum = weights.reduce((a, b) => a + b, 0);
        let t = t0;
        chunks[c].forEach((l, k) => { const d = (dur * weights[k]) / sum; timing[l.i] = [Math.round(t * 10) / 10, Math.round((t + d) * 10) / 10]; t += d; });
        o += p.length + gap.length;
      });
      script.timing = timing;
      step('💾 Compression pour ton téléphone…', 0.95);
      const blob = await toMp3(all);
      await putFile(id + ':mp3', blob);
      await putFile(id + ':json', script);
      for (let c = 0; c < chunks.length; c++) await delFile(`${id}:c${c}`);
      const meta = st().eps[id];
      if (meta) { meta.audio = true; meta.dur = Math.round(all.length / RATE); }
      Store.save();
      step('☁️ Copie dans ton compte…', 0.99);
      if (window.Account && Account.ready) {
        await Account.putPod(id + '.json', new Blob([JSON.stringify(script)], { type: 'application/json' })).catch(() => {});
        await Account.putPod(id + '.mp3', blob).catch(() => {});
      }
      step('✅ Prêt', 1);
    } catch (e) {
      if (own) fail(e);
      throw e;
    } finally {
      if (own) { job.active = false; job.ctrl = null; emit(); }
    }
  }
  function cancel() { if (job.ctrl) job.ctrl.abort(); }

  /* test rapide de chaque étape avec ta clé (texte, voix, voix algériennes) */
  async function diagnose() {
    const out = [];
    const run = async (name, fn) => {
      const t = Date.now();
      try { out.push({ name, ok: true, msg: (await fn()) + ` (${((Date.now() - t) / 1000).toFixed(1)} s)` }); }
      catch (e) { out.push({ name, ok: false, msg: e.message + (e.detail ? ` — ${e.detail}` : '') }); }
    };
    await run('Modèles texte de relais', async () => { settings().tm = null; const l = (await textModels()).slice(1); return l.length ? l.join(', ') : 'aucun trouvé'; });
    await run(`Texte (${TEXT_MODEL})`, async () => {
      const j = await genJSON('Réponds en JSON : {"ok": true, "mot": "<un mot de darija algérienne en arabizi>"}', { type: 'object', properties: { ok: { type: 'boolean' }, mot: { type: 'string' } }, required: ['ok'] });
      return `OK${j.mot ? ` : « ${j.mot} »` : ''}`;
    });
    for (const model of [TTS_MODEL, TTS_LITE]) {
      await run(`Voix (${model})`, async () => {
        const j = await call('/interactions', {
          model, input: [{ type: 'user_input', content: [{ type: 'text', text: 'واش راك خويا؟', annotations: [{ type: 'speech_metadata', style: 'Algerian Arabic (Darija) accent' }] }] }],
          response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: RATE }, generation_config: { speech_config: [{ voice: 'Charon' }] },
        });
        const p = collect(j, 'audio');
        if (!p.length) throw new Error('réponse sans audio : ' + JSON.stringify(j).slice(0, 200));
        return `OK, ${(pcmOf(p).length / RATE).toFixed(1)} s d'audio`;
      });
    }
    await run('Voix algériennes', async () => { settings().dz = null; const l = await dzVoices(); return l.length ? `${l.length} trouvée(s)` : 'aucune, voix standard utilisées'; });
    return out;
  }

  async function removeEpisode(id) {
    if (player.ep && player.ep.id === id) closePlayer();
    for (const k of await fileKeys()) if (String(k).startsWith(id + ':')) await delFile(k);
    delete st().eps[id];
    st().del.push(id);
    Store.save();
    if (window.Account && Account.ready) Account.delPod([id + '.json', id + '.mp3']).catch(() => {});
  }
  /* garde sur l'appareil tous les épisodes d'une série (pour le métro / l'avion) */
  async function keepOffline(sid, onProgress) {
    const eps = episodes(sid).filter(e => e.audio);
    let n = 0;
    for (const e of eps) {
      if (!(await isOffline(e.id))) { await getScript(e.id); await getAudio(e.id); }
      onProgress && onProgress(++n, eps.length);
    }
  }

  /* ---------- Série perso ---------- */
  const BIBLE_SCHEMA = {
    type: 'object',
    properties: {
      emoji: { type: 'string' }, title: { type: 'string' }, genre: { type: 'string' }, pitch: { type: 'string' }, setting: { type: 'string' }, tone: { type: 'string' },
      episodic: { type: 'boolean' },
      cast: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, role: { type: 'string' }, gender: { type: 'string' }, desc: { type: 'string' } }, required: ['name', 'role', 'gender', 'desc'] } },
      beats: { type: 'array', items: { type: 'string' } },
    },
    required: ['title', 'genre', 'pitch', 'setting', 'tone', 'cast', 'beats'],
  };
  async function createSeries(idea) {
    const raw = await genJSON(`Tu crées une série de podcasts audio en darija algérienne pour un jeune homme franco-algérien (famille de Sétif / El Eulma) qui apprend la darija. Idée de l'auditeur : « ${idea} ».
Crée la « bible » de la série, en français : emoji (un seul), title (titre accrocheur), genre, pitch (2-3 phrases qui donnent envie), setting (lieux, époque ; ancre-la en Algérie ou chez des Algériens si c'est cohérent), tone, episodic (true si chaque épisode est une histoire indépendante, false si c'est un feuilleton), cast (3 à 5 personnages ; le premier est le narrateur nommé « Rawi », sauf si un format sans narrateur est plus adapté ; noms simples écrits en lettres latines ; gender "m" ou "f"), beats (10 épisodes de la saison : une phrase par épisode, avec une vraie progression et un final fort).`, BIBLE_SCHEMA);
    const used = { m: 0, f: 0 };
    const cast = (raw.cast || []).slice(0, 5).map(c => {
      const g = /^f/i.test(c.gender) ? 'f' : 'm';
      const voice = c.name === 'Rawi' ? 'Charon' : (g === 'f' ? FEMALE : MALE.slice(1))[used[g]++ % (g === 'f' ? FEMALE.length : MALE.length - 1)];
      return { name: String(c.name).slice(0, 30), role: String(c.role).slice(0, 40), gender: g, voice, desc: String(c.desc).slice(0, 200) };
    });
    if (cast.length < 2) throw new Error('Gemini n\'a pas réussi à créer la série, reformule ton idée.');
    const id = 'c' + Date.now().toString(36);
    const ser = {
      id, custom: true, emoji: String(raw.emoji || '🎧').slice(0, 4), title: String(raw.title).slice(0, 80), genre: String(raw.genre).slice(0, 60),
      pitch: String(raw.pitch).slice(0, 500), setting: String(raw.setting).slice(0, 400), tone: String(raw.tone).slice(0, 300),
      episodic: !!raw.episodic, cast, beats: (raw.beats || []).map(String).slice(0, 12),
    };
    st().custom[id] = ser;
    Store.save();
    return ser;
  }
  function removeSeries(sid) {
    episodes(sid).forEach(e => removeEpisode(e.id));
    delete st().custom[sid];
    Store.save();
  }
  async function buzzTopics() {
    const txt = await genText(`Donne 6 sujets qui font vraiment le buzz CETTE SEMAINE (date du jour : ${new Date().toLocaleDateString('fr-FR')}) et qui intéressent un jeune franco-algérien : football (Algérie, Europe), MMA, séries, musique et rap, réseaux sociaux, actualité légère ou insolite en Algérie et en France. Évite les sujets tragiques ou trop politiques. Réponds uniquement par 6 lignes, sans numéros ni introduction : un sujet précis par ligne (10 à 15 mots, en français).`);
    return String(txt).split('\n').map(s => s.replace(/^[\s\-*•\d.)]+/, '').trim()).filter(s => s.length > 8).slice(0, 6);
  }

  /* ---------- Cartes : ajouter les mots nouveaux de l'épisode ---------- */
  function findItem(dz) {
    const n = U.normLatin(dz).replace(/[^a-z0-9]/g, '');
    return C.items.find(x => [x.dz, x.alt].filter(Boolean).some(f => U.normLatin(f).replace(/[^a-z0-9]/g, '') === n));
  }
  function addWord(w, title) {
    let it = findItem(w.dz);
    if (!it) it = C.addCustom({ dz: w.dz, fr: w.fr, ar: w.ar || '', note: `Entendu dans le podcast « ${title} »`, emoji: '🎧' });
    if (!Store.s.introduced[it.id]) {
      Store.s.introduced[it.id] = U.dayIndex();
      Store.s.cards[it.id + '|r'] = SRS.newCard();
      Store.s.cards[it.id + '|p'] = { ...SRS.newCard(), due: U.dayIndex() + 1 };
      Store.save();
      return true;
    }
    return false;
  }

  /* ---------- Lecteur (continue quand tu changes d'écran, contrôles sur l'écran verrouillé) ---------- */
  const audio = new Audio();
  audio.preload = 'auto';
  const player = { ep: null, url: null, script: null, rate: 1, listened: 0, last: 0, savedAt: 0 };
  const tickers = new Set();
  const onTick = f => { tickers.add(f); return () => tickers.delete(f); };

  async function load(id, { autoplay = true } = {}) {
    if (player.ep && player.ep.id === id) { if (autoplay) audio.play().catch(() => {}); return true; }
    const blob = await getAudio(id);
    if (!blob) return false;
    if (player.url) URL.revokeObjectURL(player.url);
    player.url = URL.createObjectURL(blob);
    player.ep = st().eps[id];
    player.script = await getScript(id);
    audio.src = player.url;
    audio.playbackRate = player.rate;
    const startAt = player.ep && !player.ep.done ? player.ep.pos || 0 : 0;
    audio.addEventListener('loadedmetadata', () => { if (startAt > 2 && startAt < audio.duration - 3) audio.currentTime = startAt; }, { once: true });
    const ser = series(player.ep.sid) || {};
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: player.ep.title, artist: `${ser.title || 'Podcast'} · épisode ${player.ep.n}`, album: 'Darija Daba' });
      try {
        navigator.mediaSession.setActionHandler('seekbackward', () => seek(-10));
        navigator.mediaSession.setActionHandler('seekforward', () => seek(10));
        navigator.mediaSession.setActionHandler('play', () => audio.play());
        navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      } catch (e) { /* navigateur partiel */ }
    }
    if (autoplay) audio.play().catch(() => {});
    mini();
    return true;
  }
  function seek(d) { audio.currentTime = Math.max(0, Math.min((audio.duration || 0) - 0.2, audio.currentTime + d)); }
  function setRate(r) { player.rate = r; audio.playbackRate = r; }
  function closePlayer() {
    audio.pause();
    if (player.url) URL.revokeObjectURL(player.url);
    audio.removeAttribute('src');
    Object.assign(player, { ep: null, url: null, script: null });
    mini();
  }
  audio.addEventListener('timeupdate', () => {
    const t = audio.currentTime;
    const d = t - player.last;
    player.last = t;
    if (!audio.paused && d > 0 && d < 2) {
      player.listened += d;
      // chaque minute écoutée compte dans ta journée
      if (player.listened >= 60) {
        player.listened -= 60;
        const log = Store.today();
        log.min = (log.min || 0) + 1;
        log.listen = (log.listen || 0) + 1;
        Store.addXp(1);
      }
    }
    const ep = player.ep;
    if (ep) {
      if (Date.now() - player.savedAt > 5000) { ep.pos = Math.round(t); player.savedAt = Date.now(); Store.save(); }
      if (!ep.done && audio.duration && t / audio.duration > 0.9) { ep.done = true; Store.addXp(5); Store.save(); }
    }
    tickers.forEach(f => f(t));
  });
  ['play', 'pause', 'ended'].forEach(ev => audio.addEventListener(ev, () => { mini(); tickers.forEach(f => f(audio.currentTime)); }));
  audio.addEventListener('ended', () => { if (player.ep) { player.ep.pos = 0; Store.save(); } });

  /* mini-lecteur en bas de l'écran quand tu n'es pas sur la page de l'épisode */
  function mini() {
    let bar = document.getElementById('pod-mini');
    const ep = player.ep;
    const onPage = ep && location.hash.startsWith(`#/pods/${ep.sid}/${ep.id}`);
    if (!ep || onPage) { if (bar) bar.hidden = true; document.body.classList.toggle('has-mini', false); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'pod-mini';
      bar.className = 'pod-mini';
      bar.innerHTML = '<a class="pm-title"></a><button class="pm-btn" data-pm="back" aria-label="Reculer de 10 secondes">↺10</button><button class="pm-btn pm-play" data-pm="play" aria-label="Lecture"></button><button class="pm-btn" data-pm="close" aria-label="Fermer">✕</button>';
      document.body.appendChild(bar);
      bar.addEventListener('click', e => {
        const b = e.target.closest('[data-pm]');
        if (!b) return;
        if (b.dataset.pm === 'play') audio.paused ? audio.play() : audio.pause();
        if (b.dataset.pm === 'back') seek(-10);
        if (b.dataset.pm === 'close') closePlayer();
      });
    }
    const ser = series(ep.sid) || {};
    const a = bar.querySelector('.pm-title');
    a.textContent = `${ser.emoji || '🎧'} ${ep.title}`;
    a.href = `#/pods/${ep.sid}/${ep.id}`;
    bar.querySelector('.pm-play').textContent = audio.paused ? '▶︎' : '⏸';
    bar.hidden = false;
    document.body.classList.add('has-mini');
  }
  window.addEventListener('hashchange', () => setTimeout(mini));

  return {
    LENGTHS, LEVELS, SPEEDS, TEXT_MODEL, TTS_MODEL, st, settings, allSeries, series, episodes, getScript, getAudio, isOffline,
    generate, synthesize, cancel, job, onJob, diagnose, clearError, removeEpisode, keepOffline, createSeries, removeSeries, buzzTopics, addWord, findItem,
    audio, player, load, seek, setRate, closePlayer, onTick, mini, coverage, tokens,
  };
})();
