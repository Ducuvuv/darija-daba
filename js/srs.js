/* FSRS-5 : algorithme de répétition espacée moderne (modèle mémoire DSR :
   Difficulté, Stabilité, Récupérabilité). Chaque carte est revue juste avant
   le moment où tu risques de l'oublier — c'est là que la mémorisation est la plus forte. */
window.SRS = (() => {
  const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
    1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
  const DECAY = -0.5;
  const FACTOR = 19 / 81;
  const MAX_IVL = 3 * 365;

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const retr = (t, S) => Math.pow(1 + FACTOR * t / S, DECAY);
  const ivlFor = (S, r) => (S / FACTOR) * (Math.pow(r, 1 / DECAY) - 1);
  const initS = g => Math.max(W[g - 1], 0.1);
  const initD = g => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);
  function nextD(D, g) {
    const d2 = D + (-W[6] * (g - 3)) * (10 - D) / 9;
    return clamp(W[7] * initD(4) + (1 - W[7]) * d2, 1, 10);
  }
  function recallS(D, S, R, g) {
    const hard = g === 2 ? W[15] : 1;
    const easy = g === 4 ? W[16] : 1;
    return S * (1 + Math.exp(W[8]) * (11 - D) * Math.pow(S, -W[9]) * (Math.exp(W[10] * (1 - R)) - 1) * hard * easy);
  }
  function forgetS(D, S, R) {
    return Math.min(S, W[11] * Math.pow(D, -W[12]) * (Math.pow(S + 1, W[13]) - 1) * Math.exp(W[14] * (1 - R)));
  }
  const shortS = (S, g) => S * Math.exp(W[17] * (g - 3 + W[18]));

  function newCard() {
    return { st: 'new', S: 0, D: 0, due: U.dayIndex(), last: 0, reps: 0, lapses: 0 };
  }

  /* Calcule le nouvel état d'une carte pour la note g (1 Raté, 2 Dur, 3 Bien, 4 Facile).
     Ne modifie pas la carte d'origine. */
  function schedule(card, g, retention = 0.9, now = Date.now()) {
    const c = { ...card };
    const today = U.dayIndex(now);
    if (c.st === 'new' || !c.S) {
      c.S = initS(g);
      c.D = initD(g);
    } else {
      const elapsed = Math.max(0, (now - c.last) / U.DAY_MS);
      if (elapsed < 0.5) {
        c.S = Math.max(0.1, shortS(c.S, g));
      } else {
        const R = retr(elapsed, c.S);
        c.S = g === 1 ? forgetS(c.D, c.S, R) : recallS(c.D, c.S, R, g);
      }
      c.D = nextD(c.D, g);
    }
    c.reps++;
    if (g === 1) {
      if (c.st === 'review') c.lapses++;
      c.st = c.st === 'new' || c.st === 'learning' ? 'learning' : 'relearning';
      c.due = today; // revue à nouveau aujourd'hui
      c.ivl = 0;
    } else {
      let ivl = ivlFor(c.S, retention);
      if (g === 2 && (card.st === 'new' || card.st === 'learning')) ivl = Math.min(ivl, 1);
      ivl = clamp(Math.round(fuzz(ivl)), 1, MAX_IVL);
      c.st = 'review';
      c.due = today + ivl;
      c.ivl = ivl;
    }
    c.last = now;
    return c;
  }

  function fuzz(ivl) {
    if (ivl < 3) return ivl;
    return ivl * (0.95 + Math.random() * 0.1);
  }

  /* Intervalle prévu pour chaque note (pour l'afficher sous les boutons). */
  function preview(card, retention) {
    return [1, 2, 3, 4].map(g => {
      const c = schedule(card, g, retention);
      return g === 1 ? 0 : c.due - U.dayIndex();
    });
  }

  function retrievability(card, now = Date.now()) {
    if (!card || card.st === 'new' || !card.S) return 0;
    return retr(Math.max(0, (now - card.last) / U.DAY_MS), card.S);
  }

  return { schedule, preview, newCard, retrievability };
})();
