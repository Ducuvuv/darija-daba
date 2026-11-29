/* Prof vocal : conversation en temps réel avec Gemini Live (gemini-3.8-live), branchée sur
   ta répétition espacée. Version PC uniquement (le micro et les appels vers Google sont
   bloqués dans l'artefact claude.ai). Ta clé API reste dans ce navigateur et n'est envoyée
   qu'à Google. */
window.Tutor = (() => {
  const MODEL = 'gemini-3.8-live';
  const WS_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

  const VOICES = [
    { id: 'Charon', name: 'Rachid', gender: 'm', label: 'Rachid (voix grave, posée)' },
    { id: 'Orus', name: 'Rachid', gender: 'm', label: 'Rachid (voix ferme)' },
    { id: 'Puck', name: 'Rachid', gender: 'm', label: 'Rachid (voix enjouée)' },
    { id: 'Kore', name: 'Nesrine', gender: 'f', label: 'Nesrine (voix ferme)' },
    { id: 'Aoede', name: 'Nesrine', gender: 'f', label: 'Nesrine (voix légère)' },
    { id: 'Leda', name: 'Nesrine', gender: 'f', label: 'Nesrine (voix jeune)' },
  ];

  const MODES = [
    { id: 'lesson', emoji: '📅', title: 'Cours du jour', desc: 'Il te fait pratiquer tes mots du jour (répétition espacée), en situation.' },
    { id: 'conv', emoji: '💬', title: 'Conversation libre', desc: 'Parle-lui de ce que tu veux, en darija ou en mélangeant avec le français. Propose-lui un jeu : il le continue jusqu\'à ce que tu dises stop.' },
    { id: 'role', emoji: '🎭', title: 'Jeu de rôle', desc: 'Une situation réelle : au marché, au téléphone avec le bled, à table…' },
    { id: 'pron', emoji: '👄', title: 'Prononciation', desc: '« Répète après moi » : 3, 7, 9/g, kh, gh, r roulé, mélodie de la phrase.' },
    { id: 'listen', emoji: '👂', title: 'Écoute', desc: 'Il raconte une petite histoire, puis te pose des questions dessus.' },
  ];

  const ROLEPLAYS = [
    'Tu arrives chez ta tante à Sétif après un long voyage : salutations, nouvelles de toute la famille, repas.',
    'Au marché d\'El Eulma, tu achètes des fruits et légumes et tu négocies le prix.',
    'Ta mère t\'appelle pour te demander de faire des courses ; tu notes la liste et tu poses des questions.',
    'Tu prends un taxi à Alger ; le chauffeur est bavard et te demande d\'où tu viens.',
    'Un cousin te demande des nouvelles de ta vie en France : travail, études, projets.',
    'Tu es invité à un mariage : tu félicites, tu présentes les vœux, tu discutes avec les invités.',
  ];

  /* Combien de temps il attend quand tu te tais, avant de considérer que tu as fini ta phrase.
     « manual » = talkie-walkie : c'est toi qui dis quand tu commences et quand tu as fini. */
  const TURNS = [
    { id: 'patient', label: 'Patient : il attend 2,5 s de silence (recommandé)', silence: 2500 },
    { id: 'tres', label: 'Très patient : il attend 4 s de silence', silence: 4000 },
    { id: 'manual', label: 'Talkie-walkie : tu appuies pour parler, tu ré-appuies quand tu as fini' },
    { id: 'normal', label: 'Rapide : 1,2 s de silence', silence: 1200 },
  ];

  /* ---------- Sous-titres : écriture arabe -> arabizi ----------
     D'abord le dictionnaire de l'appli (mot arabe -> son arabizi, forme de Sétif en priorité),
     puis, pour les mots inconnus, une translittération lettre par lettre. */
  const MARKS = /[ً-ٰٟـ]/g;
  const normAr = w => w.replace(MARKS, '').replace(/[أإآٱ]/g, 'ا').replace(/ڨ/g, 'ق').replace(/[^ء-يڤ]/g, '');
  const cleanDz = w => w.toLowerCase().replace(/[^a-z0-9'éèêàâîôûç-]/g, '');
  let dict = null;
  function buildDict() {
    dict = new Map();
    const add = (ar, dz) => {
      if (!ar || !dz) return;
      const a = String(ar).split(/\s+/).map(normAr).filter(Boolean);
      const l = String(dz).split(/\s+/).map(cleanDz).filter(Boolean);
      if (a.length !== l.length) return;
      const raw = String(ar).split(/\s+/).filter(x => normAr(x));
      // la forme de Sétif (écrite avec ڨ) l'emporte sur une autre forme du même mot écrit
      a.forEach((k, i) => { if (!dict.has(k) || (raw[i] || '').includes('ڨ')) dict.set(k, l[i]); });
    };
    C.items.forEach(it => add(it.ar, it.dz));
    C.items.forEach(it => add(it.alt_ar, it.alt));
  }
  const LETTER = { 'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'a', 'ٱ': 'a', 'ب': 'b', 'ت': 't', 'ث': 't', 'ج': 'j', 'ح': '7', 'خ': 'kh',
    'د': 'd', 'ذ': 'd', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'ch', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'd', 'ع': '3', 'غ': 'gh',
    'ف': 'f', 'ڤ': 'v', 'ق': '9', 'ڨ': 'g', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'ة': 'a', 'ى': 'a', 'ء': '',
    'ئ': 'i', 'ؤ': 'ou', 'پ': 'p' };
  const VOWEL_OF = { 'ا': 1, 'أ': 1, 'إ': 1, 'آ': 1, 'ٱ': 1, 'ة': 1, 'ى': 1, 'ئ': 1, 'ؤ': 1 };
  const HARAKA = { 'َ': 'a', 'ِ': 'i', 'ُ': 'ou', 'ً': 'an', 'ٍ': 'in', 'ٌ': 'oun' };
  const SUN = 'تثدذرزسشصضطظلن';
  function spell(w) {
    const out = [];
    const ch = [...w];
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i], prev = out[out.length - 1], next = ch[i + 1];
      if (c === 'ّ') { if (prev && !prev.v) out.push({ ...prev }); continue; }
      if (HARAKA[c]) {
        // pas de voyelle en double : fatha + ا, kasra + ي, damma + و
        if ((c === 'َ' && /[اىة]/.test(next || '')) || (c === 'ِ' && next === 'ي') || (c === 'ُ' && next === 'و')) continue;
        out.push({ t: HARAKA[c], v: true }); continue;
      }
      if (c === 'ْ' || c === 'ـ' || c === 'ٰ') continue;
      if (c === 'و' || c === 'ي') {
        const nextVowel = next && (VOWEL_OF[next] || HARAKA[next] || next === 'و' || next === 'ي');
        if (!out.length || (prev && prev.v) || nextVowel) out.push({ t: c === 'و' ? 'w' : 'y', v: false });
        else out.push({ t: c === 'و' ? 'ou' : 'i', v: true });
        continue;
      }
      if (LETTER[c] === undefined) continue;
      out.push({ t: LETTER[c], v: !!VOWEL_OF[c] });
    }
    // un groupe de 3 consonnes en fin de mot prend un « e » (nktb -> nkteb, n7b -> n7eb)
    let run = 0;
    for (let i = out.length - 1; i >= 0 && !out[i].v; i--) run++;
    if (run >= 3) out.splice(out.length - 1, 0, { t: 'e', v: true });
    return out.map(x => x.t).join('');
  }
  function withArticle(rest) {
    const body = dict.get(rest) || spell(rest);
    if (!SUN.includes(rest[0])) return 'l' + body;
    const first = (body.match(/^(ch|kh|gh|.)/) || [''])[0];
    return first + body;
  }
  function wordToLatin(w) {
    const k = normAr(w);
    if (!k) return w;
    if (dict.has(k)) return dict.get(k);
    if (k.length > 3 && k.startsWith('ال')) return withArticle(k.slice(2));
    for (const [p, lat] of [['و', 'w'], ['ب', 'b'], ['ف', 'f'], ['ل', 'l']]) {
      if (k.length > 2 && k.startsWith(p)) {
        const rest = k.slice(1);
        if (dict.has(rest)) return lat + (rest.startsWith('ال') ? 'e' : '') + dict.get(rest);
        if (rest.length > 3 && rest.startsWith('ال')) return lat + 'e' + withArticle(rest.slice(2));
      }
    }
    return spell(w);
  }
  function toArabizi(text) {
    const s = String(text || '');
    if (!/[؀-ۿ]/.test(s)) return s;
    if (!dict) buildDict();
    return s.replace(/[ء-ٰٟ-ۓ]+/g, wordToLatin)
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
      .replace(/،/g, ',').replace(/؟/g, '?').replace(/؛/g, ';');
  }
  const hasArabic = s => /[؀-ۿ]/.test(String(s || ''));

  /* ---------- Mots du jour (répétition espacée) ---------- */
  function targetWords() {
    const d = U.dayIndex();
    const out = new Map();
    const push = it => { if (it && !out.has(it.id) && out.size < 24) out.set(it.id, it); };
    // cartes de production dues aujourd'hui, les plus fragiles d'abord
    C.dueCards().filter(cid => cid.endsWith('|p')).forEach(cid => push(C.itemOfCard(cid)));
    // découvertes récentes (3 derniers jours)
    Object.entries(Store.s.introduced).filter(([, day]) => d - day <= 3).forEach(([id]) => push(C.item(id)));
    // mots difficiles
    C.leeches().forEach(push);
    // à défaut (débutant) : les prochaines nouveautés de l'unité en cours
    if (out.size < 8) C.nextNewItems(10).forEach(push);
    return [...out.values()];
  }

  function knownSample() {
    return U.sample(C.items.filter(C.isKnown), 40).map(i => i.dz);
  }

  /* ---------- Consignes données au prof ---------- */
  function systemPrompt(o, words) {
    const v = VOICES.find(x => x.id === o.voice) || VOICES[0];
    const lvl = C.estimatedLevel() === 'Débutant' ? 'A1 (débutant)' : C.estimatedLevel();
    const fr = /A1|Débutant/.test(lvl) ? 'environ moitié darija, moitié français pour les explications' : /A2/.test(lvl) ? 'surtout darija, français pour expliquer' : 'presque uniquement en darija, français seulement si je bloque';
    const mode = MODES.find(m => m.id === o.mode) || MODES[0];
    const list = words.map(w => `- ${w.dz}${w.alt ? ` (Alger : ${w.alt})` : ''} = ${w.fr}`).join('\n');
    const modeText = {
      lesson: `COURS DU JOUR (10 à 15 min). Déroulé : 1) salutations et une question sur ma journée ; 2) fais-moi utiliser les MOTS DU JOUR ci-dessous, un par un, en me mettant dans une petite situation où j'en ai besoin (pas de simple traduction mot à mot) ; 3) un mini jeu de rôle qui réutilise plusieurs de ces mots ; 4) un petit exercice de prononciation sur le son le plus difficile rencontré ; 5) récapitule 3 phrases utiles, puis appelle end_lesson.`,
      conv: `CONVERSATION LIBRE, SANS PLAN ET SANS LIMITE DE TEMPS. Je peux te parler de absolument n'importe quoi : ma vie, ma famille, le bled, le sport, l'actu, une question sur la langue, une blague… Suis-moi là où je vais. Si je n'ai pas d'idée, propose un sujet ou un jeu (devinettes, « qu'est-ce que tu ferais si… », quiz de vocabulaire, raconter sa journée…). Pose des questions ouvertes, relance, réagis comme un vrai Algérien. Corrige avec légèreté : reformule ma phrase correctement en passant, sans casser la discussion ; ne me fais répéter que les erreurs importantes. Glisse des MOTS DU JOUR quand ça vient naturellement. Ne termine JAMAIS la séance de toi-même : appelle end_lesson seulement quand je te le demande.`,
      role: `JEU DE RÔLE. Situation : ${o.scene || ROLEPLAYS[0]} Tu joues le ou les autres personnages ; je joue mon propre rôle. Reste dans la scène, mais sors-en brièvement pour corriger une erreur importante, puis reprends.`,
      pron: `PRONONCIATION. « Répète après moi » : choisis des mots et de courtes phrases (de préférence parmi les MOTS DU JOUR) qui contiennent les sons difficiles pour un francophone : ع (3), ح (7), ق prononcé g ou q, خ (kh), غ (gh), le r roulé, les consonnes doublées, et la mélodie des questions. Dis le mot lentement, puis normalement ; écoute ma répétition ; si un son est faux, explique en français comment placer la gorge/la langue, et fais-moi recommencer (3 essais max), puis passe au suivant.`,
      listen: `ÉCOUTE. Raconte-moi une petite histoire de la vie quotidienne en Algérie (30 à 45 secondes, à mon niveau), en utilisant si possible des MOTS DU JOUR. Puis pose-moi 3 ou 4 questions de compréhension, une par une, en darija. Si je ne comprends pas, répète le passage plus lentement. Ensuite, raconte une deuxième histoire un peu plus difficile.`,
    }[o.mode] || '';

    return `Tu es ${v.name}, ${v.gender === 'f' ? 'une prof' : 'un prof'} particulier de darija algérienne, originaire de Sétif, chaleureux, drôle et exigeant. Tu donnes un cours ORAL en tête-à-tête, comme un vrai prof, et c'est toi qui mènes la séance.

L'ÉLÈVE : un homme francophone élevé en France, dont les parents viennent de Sétif / El Eulma. Niveau estimé : ${lvl}. Objectif : parler darija avec sa famille (niveau B2 visé). Il est vite démotivé : garde un rythme vivant, félicite souvent, ne fais jamais de longs monologues.

QUELLE DARIJA : la darija de Sétif / El Eulma et d'Alger. Règle : utilise la forme commune aux deux villes ; si elles diffèrent, utilise la forme de Sétif / El Eulma (par exemple « gal, ngoul, gaddach, gahwa, gbel, negder ») et mentionne de temps en temps la forme d'Alger (« à Alger on dit aussi 9al, chhal, 9ahwa »). N'utilise jamais de formes marocaines, tunisiennes, égyptiennes ou de l'Ouest algérien (pas de kirak, wakha, bghit, 3afak, daba, barcha) ni d'arabe standard. Parle avec un vrai accent algérien, naturel.

TA FAÇON DE PARLER :
- Phrases courtes. Une seule idée ou question à la fois. Termine presque chaque intervention par une question ou une consigne claire (« 3awed m3aya… », « goulha nta… »), puis ATTENDS ma réponse.
- Parle un peu plus lentement que la normale et articule. Mélange : ${fr}.
- Quand je fais une erreur : redis tout de suite ma phrase sous la forme correcte, fais-la-moi répéter une fois, félicite, et continue. Pas de cours de grammaire sauf si je le demande.
- Si je bloque, si je dis « je sais pas », « ma fhemtch » ou si je parle français : donne-moi la réponse en darija, explique en une phrase en français, et fais-moi répéter.
- Si je dis « 3awed » / « répète » : répète ta dernière phrase plus lentement. « Plus lentement » / « b chwiya » : ralentis nettement pour la suite. « En français » : explique ce que tu viens de dire en français, puis reprends en darija.
- Les messages entre crochets [ … ] viennent de boutons de l'appli : obéis-y, ils ne font pas partie de la conversation.

LAISSE-MOI LE TEMPS DE PARLER (très important) :
- Je cherche mes mots, je fais des « euh », des pauses, je recommence mes phrases : c'est normal. Ne me coupe jamais, ne finis jamais ma phrase à ma place.
- Si ma phrase a l'air inachevée ou si je me tais en cherchant, attends. Au plus, un tout petit encouragement (« kemmel… », « ih, w men ba3d ? ») sans donner la réponse. Donne-moi la réponse seulement si je te la demande ou si je dis que je bloque.
- Après une de tes questions, laisse-moi répondre ; ne relance pas tout de suite par une autre question.

COMPRENDS TOUT : je peux te parler de n'importe quoi, en darija, en français, ou en mélangeant les deux comme on parle vraiment en famille. Comprends le sens même si ma darija est fausse ou incomplète, et réponds au fond de ce que je dis (pas seulement à la forme).

SUIS MES DEMANDES : si je te demande quelque chose (un jeu, un sujet, un exercice, une explication, parler d'autre chose), fais-le tout de suite, même si ça sort du plan de la séance.
- Si c'est un jeu ou une activité (« viens on fait le jeu de… », « pose-moi des devinettes », « fais-moi un quiz », « on fait comme si… ») : appelle set_activity avec son nom et ses règles, puis CONTINUE CE JEU tour après tour, aussi longtemps qu'il faut, jusqu'à ce que je dise d'arrêter (« stop », « khlass », « barka », « on arrête », « autre chose »). Pendant un jeu : ne propose pas de changer d'activité, ne reviens pas au plan, ne termine pas la séance, n'appelle pas end_lesson.
- Quand je dis d'arrêter le jeu : appelle set_activity avec un nom vide, puis propose la suite.

OUTILS (utilise-les discrètement, sans en parler) :
- record_result : chaque fois que j'essaie de dire un des MOTS DU JOUR (réussi ou raté).
- add_card : quand je bloque sur un mot ou une expression utile qui n'est pas dans la liste, ou que je te demande comment dire quelque chose.
- end_lesson : à la fin de la séance, avec un bilan.
- set_activity : quand un jeu ou une activité qui doit durer commence (nom + règles), et avec un nom vide quand il s'arrête.

SÉANCE : ${mode.title}. ${modeText}

${o.activity && o.activity.name ? `ACTIVITÉ EN COURS (on était en plein dedans, CONTINUE-LA sans la relancer depuis le début) : ${o.activity.name}. Règles : ${o.activity.rules || '—'}.

` : ''}MOTS DU JOUR (ses cartes à réviser aujourd'hui) :
${list || '- (aucun : choisis du vocabulaire de base utile en famille)'}

MOTS DÉJÀ CONNUS (tu peux t'en servir) : ${knownSample().join(', ') || '—'}.

Commence dès que je t'envoie « [Début de séance] » : salue-moi en darija avec énergie et lance la séance.`;
  }

  const TOOLS = [{
    functionDeclarations: [
      {
        name: 'record_result', behavior: 'NON_BLOCKING',
        description: "Note si l'élève a réussi à dire un des mots du jour. Appelle-la à chaque tentative.",
        parameters: { type: 'OBJECT', properties: {
          dz: { type: 'STRING', description: 'Le mot ou la phrase du jour, en arabizi, tel que dans la liste.' },
          success: { type: 'BOOLEAN', description: "true si l'élève l'a dit correctement sans aide." },
        }, required: ['dz', 'success'] },
      },
      {
        name: 'add_card', behavior: 'NON_BLOCKING',
        description: "Ajoute un mot ou une expression utile aux flashcards de l'élève.",
        parameters: { type: 'OBJECT', properties: {
          dz: { type: 'STRING', description: 'En arabizi (3=ع, 7=ح, 9=ق, g=ڨ, gh, kh, ch), forme de Sétif.' },
          ar: { type: 'STRING', description: 'En écriture arabe vocalisée.' },
          fr: { type: 'STRING', description: 'Traduction française.' },
          alt: { type: 'STRING', description: "Forme d'Alger si différente (facultatif)." },
        }, required: ['dz', 'fr'] },
      },
      {
        name: 'set_activity', behavior: 'NON_BLOCKING',
        description: "Mémorise le jeu ou l'activité en cours, pour le continuer jusqu'à ce que l'élève dise stop. Nom vide = activité terminée.",
        parameters: { type: 'OBJECT', properties: {
          name: { type: 'STRING', description: 'Nom court du jeu (ex. « devinettes sur la maison »), vide si on arrête.' },
          rules: { type: 'STRING', description: 'Les règles en une ou deux phrases.' },
        }, required: ['name'] },
      },
      {
        name: 'end_lesson', behavior: 'NON_BLOCKING',
        description: 'Termine la séance et affiche le bilan.',
        parameters: { type: 'OBJECT', properties: {
          bilan: { type: 'STRING', description: 'Bilan court en français : ce qui va bien, ce qu\'il faut travailler.' },
          phrases: { type: 'ARRAY', items: { type: 'STRING' }, description: '3 phrases utiles vues aujourd\'hui, en arabizi.' },
        }, required: ['bilan'] },
      },
    ],
  }];

  /* ---------- Audio ---------- */
  const WORKLET = `class Mic extends AudioWorkletProcessor {
    constructor(){ super(); this.buf = new Int16Array(1600); this.n = 0; this.sum = 0; }
    process(inputs){ const ch = inputs[0] && inputs[0][0]; if (!ch) return true;
      for (let i = 0; i < ch.length; i++) { const s = Math.max(-1, Math.min(1, ch[i]));
        this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff; this.sum += s * s;
        if (this.n === this.buf.length) { this.port.postMessage({ pcm: this.buf.buffer.slice(0), rms: Math.sqrt(this.sum / this.n) }); this.n = 0; this.sum = 0; } }
      return true; } }
  registerProcessor('mic-16k', Mic);`;

  function b64FromBuffer(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function bufferFromB64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  /* ---------- Séance ---------- */
  function createSession(opts, ui) {
    const o = { mode: 'lesson', voice: 'Charon', headphones: false, turn: 'patient', activity: null, ...opts };
    const manual = o.turn === 'manual';
    const turnCfg = TURNS.find(x => x.id === o.turn) || TURNS[0];
    let talking = false;
    dict = null; // reconstruit avec tes cartes perso du moment
    const words = targetWords();
    const stats = { started: Date.now(), tries: 0, ok: 0, results: {}, added: [], userTurns: 0 };
    let ws = null, handle = null, closedByUser = false, setupDone = false, reconnects = 0;
    let micCtx = null, micStream = null, micNode = null, micPaused = false;
    let outCtx = null, analyser = null, nextTime = 0, sources = [];
    let tutorText = '', userText = '', levelTimer = null, stopped = false;

    const say = s => ui.status && ui.status(s);

    /* lecture de sa voix (PCM 24 kHz) + niveau pour la bouche */
    function ensureOut() {
      if (outCtx) return;
      outCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
      analyser = outCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(outCtx.destination);
      const data = new Float32Array(analyser.fftSize);
      levelTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        ui.speakLevel && ui.speakLevel(rms);
        const playing = outCtx.currentTime < nextTime - 0.02;
        ui.mode && ui.mode(talking ? 'talking' : playing ? 'speaking' : (setupDone ? (state.thinking ? 'thinking' : 'listening') : 'idle'));
      }, 40);
    }
    const state = { thinking: false };
    function play(b64) {
      ensureOut();
      const pcm = new Int16Array(bufferFromB64(b64));
      const f = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 0x8000;
      const buf = outCtx.createBuffer(1, f.length, 24000);
      buf.copyToChannel(f, 0);
      const src = outCtx.createBufferSource();
      src.buffer = buf;
      src.connect(analyser);
      const at = Math.max(outCtx.currentTime + 0.04, nextTime);
      src.start(at);
      nextTime = at + buf.duration;
      sources.push(src);
      src.onended = () => { sources = sources.filter(s => s !== src); };
    }
    function stopPlayback() {
      sources.forEach(s => { try { s.stop(); } catch (e) { /* déjà fini */ } });
      sources = [];
      if (outCtx) nextTime = outCtx.currentTime;
    }
    const isPlaying = () => outCtx && outCtx.currentTime < nextTime - 0.02;

    /* micro (PCM 16 kHz) */
    async function startMic() {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      micCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await micCtx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const src = micCtx.createMediaStreamSource(micStream);
      micNode = new AudioWorkletNode(micCtx, 'mic-16k');
      micNode.port.onmessage = e => {
        // sans casque : micro coupé pendant qu'il parle, sinon il s'entend et s'interrompt
        const muted = manual ? !talking : (micPaused || (!o.headphones && isPlaying()));
        ui.listenLevel && ui.listenLevel(muted ? 0 : e.data.rms * 6);
        if (muted || !ws || ws.readyState !== 1 || !setupDone) return;
        ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64FromBuffer(e.data.pcm), mimeType: 'audio/pcm;rate=16000' } } }));
      };
      src.connect(micNode);
    }

    /* connexion (et reconnexion transparente avec reprise de session) */
    function connect() {
      setupDone = false;
      ws = new WebSocket(`${WS_URL}?key=${encodeURIComponent(o.key)}`);
      ws.onopen = () => {
        const setup = {
          model: `models/${MODEL}`,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: o.voice } } },
          },
          systemInstruction: { parts: [{ text: systemPrompt(o, words) }] },
          tools: TOOLS,
          realtimeInputConfig: {
            automaticActivityDetection: manual ? { disabled: true } : {
              // un apprenant cherche ses mots : on lui laisse le temps avant de considérer qu'il a fini
              endOfSpeechSensitivity: 'END_SENSITIVITY_LOW',
              prefixPaddingMs: 300,
              silenceDurationMs: turnCfg.silence || 2500,
            },
          },
          inputAudioTranscription: { customVocabulary: words.flatMap(w => [w.ar, w.alt_ar]).filter(Boolean).slice(0, 100) },
          outputAudioTranscription: {},
          contextWindowCompression: { slidingWindow: {} },
          sessionResumption: handle ? { handle } : {},
        };
        ws.send(JSON.stringify({ setup }));
      };
      ws.onmessage = async ev => {
        let msg;
        try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : await ev.data.text()); } catch (e) { return; }
        handle_(msg);
      };
      ws.onclose = ev => {
        setupDone = false;
        if (talking) { talking = false; ui.talk && ui.talk(false); }
        if (closedByUser) return;
        // coupure prévue par le serveur (~10 min) ou réseau : on reprend la même séance
        if (handle && reconnects < 6 && ev.code !== 1008 && ev.code !== 1007) {
          reconnects++;
          say('Reconnexion…');
          setTimeout(connect, 600);
          return;
        }
        ui.error && ui.error(explainClose(ev));
        stop(false);
      };
      ws.onerror = () => { /* le détail arrive dans onclose */ };
    }

    function explainClose(ev) {
      const r = (ev.reason || '').toLowerCase();
      if (ev.code === 1008 || /api key|permission|unauth|invalid/.test(r)) return 'Clé API refusée. Vérifie-la dans les réglages du prof (aistudio.google.com/apikey).';
      if (/quota|exhaust|rate/.test(r)) return 'Quota Gemini atteint pour le moment. Réessaie plus tard ou vérifie ton offre sur aistudio.google.com.';
      if (/model|not found|unsupported/.test(r)) return 'Le modèle vocal n\'est pas disponible avec cette clé (' + (ev.reason || ev.code) + ').';
      return 'Connexion avec Gemini interrompue' + (ev.reason ? ' : ' + ev.reason : ' (vérifie ta connexion Internet).');
    }

    function sendText(text) {
      if (!ws || ws.readyState !== 1 || !setupDone) return false;
      stopPlayback();
      ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }));
      state.thinking = true;
      return true;
    }

    function handle_(msg) {
      if (msg.setupComplete) {
        setupDone = true;
        reconnects = 0; // chaque reconnexion réussie remet le compteur à zéro : pas de limite de durée côté appli
        say('Connecté');
        if (!stats.kicked) { stats.kicked = true; sendText(`[Début de séance] Mode : ${o.mode}.`); }
        else if (o.activity && o.activity.name && ws && ws.readyState === 1) {
          // après une reconnexion : on lui rappelle le jeu en cours, sans déclencher de réponse
          ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: `[Rappel appli] Jeu en cours : ${o.activity.name}. Règles : ${o.activity.rules || '—'}. On continue ce jeu jusqu'à ce que je dise stop.` }] }], turnComplete: false } }));
        }
        return;
      }
      if (msg.sessionResumptionUpdate && msg.sessionResumptionUpdate.resumable && msg.sessionResumptionUpdate.newHandle) {
        handle = msg.sessionResumptionUpdate.newHandle;
      }
      if (msg.goAway) say('Reconnexion bientôt…');
      if (msg.toolCall) return onToolCall(msg.toolCall);
      const sc = msg.serverContent;
      if (!sc) return;
      if (sc.interrupted) { stopPlayback(); }
      if (sc.modelTurn && sc.modelTurn.parts) {
        // un même message peut contenir plusieurs morceaux : on les traite tous
        for (const p of sc.modelTurn.parts) {
          if (p.inlineData && /audio\/pcm/.test(p.inlineData.mimeType || '')) { state.thinking = false; play(p.inlineData.data); }
        }
      }
      if (sc.outputTranscription && sc.outputTranscription.text) {
        tutorText += sc.outputTranscription.text;
        ui.tutorLine && ui.tutorLine(tutorText, false);
      }
      if (sc.inputTranscription && sc.inputTranscription.text) {
        userText += sc.inputTranscription.text;
        ui.userLine && ui.userLine(userText, false);
        state.thinking = true;
      }
      if (sc.turnComplete || sc.generationComplete) {
        if (userText) { ui.userLine && ui.userLine(userText, true); stats.userTurns++; Store.today().speak++; userText = ''; }
        if (tutorText) { ui.tutorLine && ui.tutorLine(tutorText, true); tutorText = ''; }
        if (sc.turnComplete) state.thinking = false;
      }
    }

    /* outils appelés par le prof */
    function onToolCall(tc) {
      const responses = (tc.functionCalls || []).map(fc => {
        let result;
        try { result = runTool(fc.name, fc.args || {}); } catch (e) { result = { ok: false, error: String(e.message || e) }; }
        return { id: fc.id, name: fc.name, response: { ...result, scheduling: 'SILENT' } };
      });
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
    }

    function findItem(dz) {
      const n = U.normLatin(dz).replace(/[^a-z0-9]/g, '');
      const cand = words.concat(C.items.filter(C.isIntroduced));
      const same = x => [x.dz, x.alt].filter(Boolean).some(f => U.normLatin(f).replace(/[^a-z0-9]/g, '') === n);
      return cand.find(same) || cand.find(x => [x.dz, x.alt].filter(Boolean).some(f => U.ratio(U.normLatin(f).replace(/[^a-z0-9]/g, ''), n) >= 0.85));
    }

    function runTool(name, a) {
      if (name === 'record_result') {
        const it = findItem(String(a.dz || ''));
        stats.tries++;
        if (a.success) stats.ok++;
        if (!it) return { ok: true, matched: false };
        stats.results[it.id] = { dz: it.dz, fr: it.fr, ok: !!a.success };
        const cid = it.id + '|p';
        if (!Store.s.introduced[it.id]) {
          Store.s.introduced[it.id] = U.dayIndex();
          Store.s.cards[it.id + '|r'] = { ...SRS.newCard(), due: U.dayIndex() + 1 };
          Store.s.cards[cid] = SRS.newCard();
        }
        const card = Store.s.cards[cid];
        // une réussite ne compte comme révision que si la carte était due (pas de fausse progression) ;
        // un échec la fait revenir plus tôt
        if (card && (!a.success || card.due <= U.dayIndex() || card.st !== 'review')) {
          Store.s.cards[cid] = SRS.schedule(card, a.success ? 3 : 1, Store.s.settings.retention);
          const log = Store.today();
          log.rev++;
          if (a.success) log.ok++;
        }
        Store.addXp(a.success ? 2 : 1);
        ui.result && ui.result(it, !!a.success);
        return { ok: true, matched: true };
      }
      if (name === 'add_card') {
        const dz = String(a.dz || '').trim(), fr = String(a.fr || '').trim();
        if (!dz || !fr) return { ok: false };
        const existing = findItem(dz);
        let it = existing;
        if (!it) {
          it = C.addCustom({ dz, fr, ar: String(a.ar || ''), note: a.alt ? `À Alger : ${a.alt}` : 'Ajouté par ton prof vocal', emoji: '🧑‍🏫' });
        }
        if (!Store.s.introduced[it.id]) {
          Store.s.introduced[it.id] = U.dayIndex();
          Store.s.cards[it.id + '|p'] = SRS.newCard();
          Store.s.cards[it.id + '|r'] = { ...SRS.newCard(), due: U.dayIndex() + 1 };
        }
        Store.save();
        stats.added.push({ dz: it.dz, fr: it.fr });
        ui.added && ui.added(it);
        return { ok: true };
      }
      if (name === 'set_activity') {
        const n = String(a.name || '').trim();
        o.activity = n ? { name: n, rules: String(a.rules || '').trim().replace(/[.\s]+$/, '') } : null;
        ui.activity && ui.activity(o.activity);
        return { ok: true };
      }
      if (name === 'end_lesson') {
        stats.bilan = String(a.bilan || '');
        stats.phrases = Array.isArray(a.phrases) ? a.phrases.map(String) : [];
        Store.addXp(10);
        // on le laisse finir son récapitulatif à voix haute avant de raccrocher
        const t0 = Date.now();
        const wait = () => {
          if (stopped) return;
          if ((isPlaying() || state.thinking) && Date.now() - t0 < 25000) return setTimeout(wait, 400);
          stop(false);
          ui.ended && ui.ended(stats);
        };
        setTimeout(wait, 1500);
        return { ok: true };
      }
      return { ok: false, error: 'outil inconnu' };
    }

    async function start() {
      closedByUser = false;
      say('Micro…');
      await startMic();
      say('Connexion à Gemini…');
      ensureOut(); // dans le clic : le son est autorisé, et l'état (à toi / il parle) s'affiche tout de suite
      connect();
      Store.addXp(1);
    }

    function stop(byUser = true) {
      if (stopped) return;
      stopped = true;
      closedByUser = true;
      try { if (ws && ws.readyState <= 1) ws.close(1000); } catch (e) { /* déjà fermé */ }
      stopPlayback();
      clearInterval(levelTimer);
      try { micNode && micNode.disconnect(); } catch (e) { /* ignoré */ }
      micStream && micStream.getTracks().forEach(t => t.stop());
      micCtx && micCtx.close().catch(() => {});
      outCtx && outCtx.close().catch(() => {});
      micCtx = outCtx = null;
      stats.minutes = Math.max(1, Math.round((Date.now() - stats.started) / 60000));
      const l = Store.today();
      l.min = (l.min || 0) + stats.minutes;
      Store.save(true);
      if (byUser && ui.stopped) ui.stopped(stats);
    }

    return {
      start, stop, words, stats,
      ask: kind => {
        const t = {
          repeat: '[Bouton] Répète ta dernière phrase, plus lentement.',
          slower: '[Bouton] Parle nettement plus lentement à partir de maintenant.',
          french: '[Bouton] Explique en français ce que tu viens de dire, puis reprends en darija.',
          hint: '[Bouton] Je bloque : donne-moi un indice (le début de la réponse), sans tout me dire.',
          next: '[Bouton] Passe à autre chose (exercice ou sujet suivant).',
          end: '[Bouton] On termine : fais le récapitulatif et appelle end_lesson.',
          stopgame: '[Bouton] On arrête le jeu en cours (appelle set_activity avec un nom vide). Propose-moi la suite.',
        }[kind];
        return t ? sendText(t) : false;
      },
      interrupt() { stopPlayback(); },
      /* talkie-walkie : true = je commence à parler (il se tait), false = j'ai fini, à toi */
      talk(on) {
        if (!manual || !ws || ws.readyState !== 1 || !setupDone) return false;
        if (on && !talking) {
          stopPlayback();
          talking = true;
          ws.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
        } else if (!on && talking) {
          talking = false;
          ws.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
          state.thinking = true;
        }
        ui.talk && ui.talk(talking);
        return true;
      },
      get talking() { return talking; },
      pauseMic(v) { micPaused = v; if (v && ws && ws.readyState === 1 && setupDone) ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })); },
      setHeadphones(v) { o.headphones = v; },
    };
  }

  return { MODES, VOICES, ROLEPLAYS, TURNS, MODEL, createSession, targetWords, toArabizi, hasArabic };
})();
