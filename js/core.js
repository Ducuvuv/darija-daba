/* Registre de contenu + utilitaires partagés. */
window.DZ = {
  units: [],
  addUnits(arr) {
    for (const u of arr) this.units.push(u);
    // ordre d'apprentissage : par niveau, puis par numéro (les unités d'extension B1 se placent avant le B2)
    const rank = { A1: 0, A2: 1, B1: 2, B2: 3 };
    this.units.sort((a, b) => (rank[a.level] - rank[b.level]) || (a.n - b.n));
  },
};

window.U = (() => {
  const DAY_MS = 86400000;
  const DAY_START_HOUR = 4; // une « journée » commence à 4 h du matin

  function dayIndex(ts = Date.now()) {
    const d = new Date(ts - DAY_START_HOUR * 3600000);
    return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / DAY_MS);
  }
  function dayKey(idx = dayIndex()) {
    return new Date(idx * DAY_MS).toISOString().slice(0, 10);
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Markdown léger : **gras**, *italique*, `darija`
  function md(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
      .replace(/`(.+?)`/g, '<span class="dz-inline">$1</span>')
      .replace(/\n/g, '<br>');
  }

  function slug(s) {
    return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9']+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  }

  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function sample(a, n) { return shuffle(a).slice(0, n); }

  // Générateur pseudo-aléatoire déterministe (pour « la mission du jour », etc.)
  function seeded(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  function lev(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }
  function ratio(a, b) {
    const m = Math.max(a.length, b.length);
    return m ? 1 - lev(a, b) / m : 1;
  }

  /* « Squelette » d'une phrase : les consonnes + la voyelle finale de chaque mot.
     Permet de comparer l'arabe reconnu par le micro avec l'arabizi ou une autre orthographe
     arabe, sans se soucier des voyelles internes — mais en gardant la finale, qui porte
     souvent le genre ou la personne (nta/nti, rak/raki, hada/hadi/hadou). */
  const AR_MAP = {
    'ب': 'b', 'پ': 'b', 'ت': 't', 'ط': 't', 'ث': 't', 'ج': 'j', 'ح': 'h', 'خ': 'x', 'د': 'd', 'ذ': 'd', 'ض': 'd', 'ظ': 'd',
    'ر': 'r', 'ز': 'z', 'س': 's', 'ص': 's', 'ش': 'c', 'ع': '3', 'غ': 'G', 'ف': 'f', 'ڤ': 'f', 'ق': 'q', 'ڨ': 'q', 'گ': 'q',
    'ك': 'k', 'ک': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h',
  };
  const AR_FINAL = { 'ا': 'A', 'ى': 'A', 'ة': 'A', 'ي': 'I', 'و': 'U' };
  function skelWordAr(w) {
    w = w.replace(/[ً-ٰٟـ]/g, '');
    let fin = '';
    const last = w[w.length - 1];
    if (AR_FINAL[last] && w.length > 1) { fin = AR_FINAL[last]; w = w.slice(0, -1); }
    let out = '';
    for (const ch of w) if (AR_MAP[ch]) out += AR_MAP[ch];
    return collapse(out) + fin.repeat(3); // la finale pèse lourd : nta ≠ nti
  }
  function skelWordLat(w) {
    w = w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
    let fin = '';
    if (/(ou|u|o)$/.test(w)) fin = 'U';
    else if (/[iy]$/.test(w)) fin = 'I';
    else if (/a$/.test(w)) fin = 'A';
    w = w.replace(/ch/g, 'c').replace(/sh/g, 'c').replace(/kh/g, 'x').replace(/gh/g, 'G').replace(/dj/g, 'j')
      .replace(/th/g, 't').replace(/dh/g, 'd').replace(/9/g, 'q').replace(/g/g, 'q').replace(/p/g, 'b').replace(/v/g, 'f')
      .replace(/7/g, 'h').replace(/5/g, 'x').replace(/8/g, 'G');
    let out = '';
    for (const ch of w) if ('btjhxdrzsc3Gfqklmn'.includes(ch)) out += ch;
    return collapse(out) + fin.repeat(3); // la finale pèse lourd : nta ≠ nti
  }
  function collapse(s) {
    return s.replace(/(.)\1+/g, '$1');
  }
  // nombres renvoyés en chiffres par la reconnaissance vocale → mots darija
  const NUM_DZ = { 0: 'sfer', 1: 'wa7ed', 2: 'zouj', 3: 'tlata', 4: 'rab3a', 5: 'khamsa', 6: 'setta', 7: 'seb3a', 8: 'tmenya', 9: 'tes3a', 10: '3achra', 11: '7dach', 12: 'tnach', 20: '3echrin', 30: 'tlatin', 50: 'khamsin', 100: 'mya', 1000: 'alf' };
  function digitsToWords(s) {
    return String(s).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/\d+/g, n => NUM_DZ[+n] || n.split('').map(d => NUM_DZ[d]).join(' '));
  }
  function skeleton(s) {
    return String(s).split(/[\s\-،,.!?؟:;«»"()…]+/).filter(Boolean)
      .map(w => (/[؀-ۿ]/.test(w) ? skelWordAr(w) : skelWordLat(w)))
      .filter(Boolean).join(' ');
  }
  /* Score de 0 à 1 entre ce qui a été dit et les réponses attendues. */
  function speechScore(heardList, expectedList) {
    let best = 0;
    for (const h of heardList) {
      const hs = skeleton(digitsToWords(h)).replace(/ /g, '');
      for (const e of expectedList) {
        if (!e) continue;
        const es = skeleton(e).replace(/ /g, '');
        if (!es) continue;
        let r = ratio(hs, es);
        // tolère qu'on dise un peu plus (« yemma » ajouté…), seulement pour une réponse assez longue
        if (es.length >= 4 && hs.length <= es.length + 4 && hs.includes(es)) r = Math.max(r, 0.9);
        best = Math.max(best, r);
      }
    }
    return best;
  }

  /* Comparaison souple de texte latin tapé. */
  function normLatin(s) {
    return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[?!.,;:«»"()]/g, '').replace(/\s+/g, ' ').trim();
  }

  function fmtInterval(days) {
    if (days < 1) return '<1 j';
    if (days < 30) return Math.round(days) + ' j';
    if (days < 365) return (days / 30).toFixed(days < 60 ? 1 : 0).replace('.0', '') + ' mois';
    return (days / 365).toFixed(1).replace('.0', '') + ' an' + (days >= 730 ? 's' : '');
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function toast(msg, ms = 2200) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, ms);
  }

  /* Retire les voyelles (harakat) si l'utilisateur les a masquées. */
  function arText(s) {
    return window.Store && Store.s && Store.s.settings.harakat === false ? String(s).replace(/[ً-ٰٟ]/g, '') : s;
  }

  /* Confirmation dans la page. Renvoie une promesse booléenne. */
  function ask(msg, { yes = 'Oui', no = 'Annuler', danger = false } = {}) {
    return new Promise(resolve => {
      const m = el(`<div class="modal-back"><div class="modal center"><p class="ask-msg">${esc(msg)}</p>
        <div class="actions"><button class="btn ghost" data-r="0">${esc(no)}</button><button class="btn ${danger ? 'bad-btn' : 'primary'}" data-r="1">${esc(yes)}</button></div></div></div>`);
      document.body.appendChild(m);
      m.querySelector('[data-r="1"]').focus();
      let downOnBack = false;
      m.addEventListener('pointerdown', e => { downOnBack = e.target === m; });
      m.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { m.remove(); resolve(false); }
      });
      m.onclick = e => {
        const b = e.target.closest('[data-r]');
        if (!b && !(e.target === m && downOnBack)) return;
        m.remove();
        resolve(!!b && b.dataset.r === '1');
      };
    });
  }

  return { ask, arText, DAY_MS, dayIndex, dayKey, esc, md, slug, shuffle, sample, seeded, lev, ratio, skeleton, speechScore, normLatin, fmtInterval, el, toast };
})();
