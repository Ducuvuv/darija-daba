/* Partenaire de conversation IA (Claude) — optionnel, avec ta propre clé API.
   La clé reste dans ton navigateur et n'est envoyée qu'à l'API d'Anthropic. */
window.AI = (() => {
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@0.127.0/+esm';
  let clientPromise = null;
  let clientKey = null;

  const MODELS = [
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (meilleure qualité)' },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (moins cher)' },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (très économique)' },
  ];

  const SCENARIOS = [
    { id: 'yemma-table', emoji: '🍲', title: 'À table avec Yemma', level: 'A1', role: 'ta mère (Yemma)', setup: "C'est l'heure du dîner. Yemma a préparé une chorba et veut savoir si tu as faim, comment s'est passée ta journée, et te propose de te resservir." },
    { id: 'baba-news', emoji: '👨', title: 'Baba demande des nouvelles', level: 'A1', role: 'ton père (Baba)', setup: "Ton père rentre du travail et te demande comment ça va, ce que tu as fait aujourd'hui, et si tu as besoin de quelque chose." },
    { id: 'khalti-call', emoji: '📱', title: 'Appel vidéo avec Khalti au bled', level: 'A2', role: 'ta tante (Khalti) qui vit en Algérie', setup: "Ta tante t'appelle en visio depuis l'Algérie. Elle veut des nouvelles de toute la famille, te demande quand tu viens au bled, et te taquine sur le mariage." },
    { id: 'souk', emoji: '🍅', title: 'Au marché à Alger', level: 'A2', role: 'un vendeur de fruits et légumes au marché', setup: "Tu es au marché, tu veux acheter des tomates, des pommes de terre et des oranges. Le vendeur est sympa mais les prix sont un peu élevés : marchande." },
    { id: 'taxi', emoji: '🚕', title: 'Dans le taxi', level: 'A2', role: 'un chauffeur de taxi bavard à Alger', setup: "Tu montes dans un taxi à Alger. Le chauffeur te demande où tu vas, d'où tu viens (il a remarqué ton accent), et parle de la circulation et du foot." },
    { id: 'jeddi-story', emoji: '👴', title: 'Jeddi raconte le passé', level: 'B1', role: 'ton grand-père (Jeddi)', setup: "Ton grand-père te raconte sa jeunesse en Algérie et te pose des questions sur ta vie en France. Il aime les proverbes." },
    { id: 'raconte', emoji: '📖', title: 'Raconte ta journée', level: 'B1', role: 'ta mère, curieuse', setup: "Ta mère veut que tu racontes ta journée en détail : ce que tu as fait le matin, à midi, l'après-midi, ce qui t'a énervé ou fait plaisir." },
    { id: 'foot', emoji: '⚽', title: 'Débat foot avec un cousin', level: 'B2', role: 'ton cousin, grand fan des Fennecs', setup: "Ton cousin et toi parlez de l'équipe nationale d'Algérie, du dernier match, des joueurs. Il a des avis tranchés : défends les tiens." },
    { id: 'societe', emoji: '🗞️', title: 'Discussion de société', level: 'B2', role: 'ton oncle (3ammi), qui aime débattre', setup: "Ton oncle lance un débat : vaut-il mieux vivre en France ou en Algérie ? Le travail, la famille, la vie chère, l'avenir. Il veut des arguments." },
    { id: 'libre', emoji: '💬', title: 'Conversation libre', level: 'A1', role: 'un ami algérien bienveillant', setup: "Discussion libre. Laisse l'apprenant choisir le sujet et relance avec des questions simples." },
  ];

  const SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['reply_dz', 'reply_ar', 'reply_fr', 'correction', 'suggestions'],
    properties: {
      reply_dz: { type: 'string', description: 'Réplique du personnage en darija algérienne, transcription arabizi (3, 7, 9, ch, kh, gh, ou).' },
      reply_ar: { type: 'string', description: 'La même réplique en écriture arabe darija, entièrement vocalisée (harakat selon la prononciation darija : soukoun sur les consonnes sans voyelle, chadda sur les doublées).' },
      reply_fr: { type: 'string', description: 'Traduction française naturelle.' },
      correction: {
        type: 'object',
        additionalProperties: false,
        required: ['ok', 'better_dz', 'explication'],
        properties: {
          ok: { type: 'boolean', description: "true si la dernière phrase de l'apprenant était correcte et naturelle." },
          better_dz: { type: 'string', description: "Version corrigée/plus naturelle de la phrase de l'apprenant en arabizi (vide si ok)." },
          explication: { type: 'string', description: 'Explication courte en français (vide si ok).' },
        },
      },
      suggestions: {
        type: 'array',
        description: "2 ou 3 réponses possibles que l'apprenant pourrait dire ensuite, à son niveau.",
        items: {
          type: 'object', additionalProperties: false, required: ['dz', 'ar', 'fr'],
          properties: { dz: { type: 'string' }, ar: { type: 'string', description: 'La même réponse en écriture arabe vocalisée.' }, fr: { type: 'string' } },
        },
      },
    },
  };

  function systemPrompt(sc, level, knownSample) {
    return `Tu joues ${sc.role} dans une conversation en DARIJA ALGÉRIENNE (parler d'Alger et de Sétif : quand plusieurs tournures existent, choisis celle de cette région) avec un apprenant.

L'apprenant : un homme francophone élevé en France, fils de parents algériens. Niveau actuel estimé : ${level}. Il veut surtout apprendre à PARLER. Il est vite découragé : sois chaleureux, drôle, encourageant.

Situation : ${sc.setup}

Règles :
- Parle uniquement en darija algérienne authentique (pas d'arabe standard, pas de marocain ni de tunisien). Les emprunts français courants en Algérie sont bienvenus.
- Adapte la difficulté au niveau ${level} : ${level === 'A1' || level === 'Débutant' ? 'phrases très courtes (3 à 8 mots), vocabulaire de base, une seule question à la fois' : level === 'A2' ? 'phrases courtes et simples, vocabulaire courant' : level === 'B1' ? 'phrases naturelles, quelques expressions idiomatiques' : 'langue naturelle et rapide, expressions idiomatiques, proverbes'}.
- Termine presque toujours par une question ou une relance pour le faire parler.
- Reste dans ton personnage. Une réplique = 1 à 3 phrases maximum.
- L'apprenant peut écrire en arabizi, en arabe, ou mélanger avec du français : comprends-le et réponds en darija. S'il écrit en français, montre-lui comment le dire dans "correction.better_dz" et continue.
- Écriture arabe (reply_ar) : entièrement vocalisée selon la prononciation darija (ex. وَاشْ رَاكْ؟ — رَانِي مْلِيحْ).
- Transcription arabizi : 3=ع, 7=ح, 9=ق, gh=غ, kh=خ, ch=ش, j=ج, ou=و, e=voyelle brève ; tout en minuscules.
- Correction : si sa phrase contient une erreur ou sonne pas naturel, donne la version naturelle et une explication très courte et bienveillante en français.
${knownSample.length ? `- Mots qu'il connaît déjà (réutilise-les pour l'aider) : ${knownSample.join(', ')}.` : ''}`;
  }

  async function getClient() {
    const key = Store.s.settings.apiKey;
    if (!key) throw new Error('NO_KEY');
    if (!clientPromise || clientKey !== key) {
      clientKey = key;
      clientPromise = import(SDK_URL).then(mod => {
        const Anthropic = mod.default || mod.Anthropic;
        return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
      }).catch(e => { clientPromise = null; clientKey = null; throw e; }); // permet de réessayer
    }
    return clientPromise;
  }

  /* messages : [{role:'user'|'assistant', content:string}] — le contenu assistant est le JSON brut renvoyé. */
  const available = () => Platform.artifact || !!Store.s.settings.apiKey;

  const JSON_SHAPE = `Réponds UNIQUEMENT avec un objet JSON de cette forme exacte :
{"reply_dz":"réplique en arabizi","reply_ar":"la même en arabe vocalisé","reply_fr":"traduction","correction":{"ok":true,"better_dz":"","explication":""},"suggestions":[{"dz":"réponse possible","ar":"la même en arabe vocalisé","fr":"traduction"}]}`;

  /* Dans un artefact : Claude via le compte de l'utilisateur, sans clé API. */
  async function replyViaSample(sc, messages, level, sampleKnown) {
    const sample = await Platform.cap('sample');
    if (!sample) throw new Error('Conversation IA indisponible ici.');
    const input = [{ role: 'user', content: systemPrompt(sc, level, sampleKnown) + '\n\n' + JSON_SHAPE }, ...messages.slice(-30)];
    try {
      const data = await sample.json(input, { cache: false });
      if (!data || typeof data.reply_dz !== 'string') throw new Error('Réponse illisible, réessaie.');
      data.correction = data.correction || { ok: true, better_dz: '', explication: '' };
      data.suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
      return { data, raw: JSON.stringify(data) };
    } catch (e) {
      const code = e && e.code;
      if (!code) throw e;
      const msg = {
        not_granted: 'Autorise l\'accès à Claude pour cette page (menu Autorisations de l\'artefact).',
        rate_limited: 'Limite d\'utilisation atteinte, réessaie dans un moment.',
        invalid_json: 'Réponse illisible, réessaie.',
        empty_completion: 'Réponse illisible, réessaie.',
        refused: 'Claude a refusé cette réplique, reformule.',
        session_expired: 'Reconnecte-toi à claude.ai, puis réessaie.',
        sampling_disabled: 'Conversation IA indisponible sur ce compte.',
        not_declared: 'Conversation IA indisponible sur ce compte.',
        capability_disabled: 'Conversation IA indisponible sur ce compte.',
        capability_removed: 'Conversation IA indisponible sur ce compte.',
      }[code] || 'Problème de connexion avec Claude, réessaie.';
      throw new Error(msg);
    }
  }

  async function reply(sc, messages) {
    if (Platform.artifact) {
      const lv = C.estimatedLevel() === 'Débutant' ? 'A1' : C.estimatedLevel();
      return replyViaSample(sc, messages, lv, U.sample(C.items.filter(C.isIntroduced).map(i => i.dz), 40));
    }
    const client = await getClient();
    const known = C.items.filter(C.isIntroduced).map(i => i.dz);
    const sampleKnown = U.sample(known, 40);
    const level = C.estimatedLevel() === 'Débutant' ? 'A1' : C.estimatedLevel();
    const model = Store.s.settings.aiModel || 'claude-opus-5-5';
    const params = {
      model,
      max_tokens: 8000,
      system: systemPrompt(sc, level, sampleKnown),
      messages,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    };
    let res;
    if (model === 'claude-haiku-5-5') {
      res = await client.messages.create(params);
    } else {
      // repli automatique côté serveur si un modèle refuse la requête
      res = await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    }
    if (res.stop_reason === 'refusal') throw new Error('Le modèle a refusé de répondre. Reformule ou change de scénario.');
    if (res.stop_reason === 'max_tokens') throw new Error('Réponse tronquée, réessaie.');
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    const data = JSON.parse(text);
    return { data, raw: text };
  }

  function explainError(e) {
    const m = String(e && e.message || e);
    if (m === 'NO_KEY') return 'Ajoute ta clé API Anthropic dans Profil → Conversation IA.';
    if (e && e.status === 401) return 'Clé API invalide.';
    if (e && e.status === 429) return 'Trop de requêtes, attends quelques secondes.';
    if (e && e.status === 529) return 'Service surchargé, réessaie dans un instant.';
    if (/Failed to fetch|NetworkError|import/i.test(m)) return 'Pas de connexion Internet (la conversation IA en a besoin).';
    return m;
  }

  return { MODELS, SCENARIOS, reply, explainError, available };
})();
