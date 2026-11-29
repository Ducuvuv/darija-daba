/* Écrans de l'application. */
window.Views = (() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const view = () => document.getElementById('view');
  const ov = () => document.getElementById('overlay');
  let playTok = 0; // arrête « Tout écouter » dès qu'on change d'écran

  /* ---------- Briques communes ---------- */
  function lessonHtml(u) {
    return (u.lesson || []).map(b => {
      if (b.t === 'p') return `<p>${U.md(b.text)}</p>`;
      if (b.t === 'tip') return `<div class="callout tip">💡 ${U.md(b.text)}</div>`;
      if (b.t === 'warn') return `<div class="callout warn">⚠️ ${U.md(b.text)}</div>`;
      if (b.t === 'ex') return `<div class="ex-line"><button class="mini-play" data-say="${U.esc(b.ar)}">▶︎</button><div>${C.dzHtml(b, 'sm')}<div class="fr sm">${U.esc(b.fr)}</div></div></div>`;
      if (b.t === 'table') {
        return `<div class="table-wrap"><table><thead><tr>${b.head.map(h => `<th>${U.esc(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => `<tr>${r.map(c => `<td ${/[؀-ۿ]/.test(c) ? 'dir="rtl" class="ar-cell"' : ''}>${U.md(/[؀-ۿ]/.test(c) ? U.arText(String(c)) : String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      }
      return '';
    }).join('');
  }

  function statusDot(it) {
    if (C.isMastered(it)) return '<span class="dot mastered" title="Maîtrisé (≥ 21 j)"></span>';
    if (C.isKnown(it)) return '<span class="dot known" title="Connu (≥ 7 j)"></span>';
    if (C.isIntroduced(it)) return '<span class="dot learning" title="En cours"></span>';
    return '<span class="dot new" title="Pas encore vu"></span>';
  }

  function itemRow(it, { record = true } = {}) {
    const v = (Store.s.variants || {})[it.id];
    return `<div class="item-row">
      <button class="mini-play" data-play-item="${U.esc(it.id)}">▶︎</button>
      <div class="item-main">
        <div class="item-top">${statusDot(it)} ${C.dzHtml(it, 'sm')} ${it.emoji ? `<span class="em">${U.esc(it.emoji)}</span>` : ''}</div>
        <div class="fr sm">${U.esc(it.fr)}</div>
        ${v ? `<div class="variant">🏠 Chez nous : <b>${U.esc(v)}</b></div>` : ''}
      </div>
      ${record ? `<button class="icon-btn sm ${Store.hasAudio(it.id) ? 'on' : ''}" data-record="${U.esc(it.id)}" title="Enregistrer la voix d'un parent">🎙️</button>` : ''}
    </div>`;
  }

  function bar(pct, cls = '') {
    return `<div class="bar ${cls}"><div style="width:${Math.round(Math.min(1, pct) * 100)}%"></div></div>`;
  }

  function modal(html, { onClose } = {}) {
    const m = U.el(`<div class="modal-back"><div class="modal">${html}</div></div>`);
    document.body.appendChild(m);
    let closed = false, downOnBack = false;
    const close = () => { if (closed) return; closed = true; m.remove(); onClose && onClose(); };
    m.addEventListener('pointerdown', e => { downOnBack = e.target === m; });
    m.addEventListener('click', e => { if ((e.target === m && downOnBack) || e.target.closest('[data-close]')) close(); });
    m.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    return { el: m.firstElementChild, close };
  }

  function overlayScreen(title, inner, onClose) {
    playTok++;
    ov().hidden = false;
    document.body.classList.add('in-session');
    ov().innerHTML = `<div class="session"><div class="s-head"><button class="icon-btn" data-act="x">✕</button><div class="s-title">${title}</div><span></span></div><div class="s-body"></div></div>`;
    const body = $('.s-body', ov());
    if (typeof inner === 'string') body.innerHTML = inner; else body.appendChild(inner);
    $('[data-act=x]', ov()).onclick = () => { closeOverlay(); onClose && onClose(); };
    return body;
  }
  function closeOverlay() {
    Speech.stop();
    Speech.stopListening();
    Speech.cancelRecording();
    ov().hidden = true;
    ov().innerHTML = '';
    document.body.classList.remove('in-session');
    App.refresh();
  }

  function completeMission() {
    const m = C.missionOfDay();
    if (!m || m.done) return;
    m.done = true;
    Store.addXp(15);
    U.toast('🏡 Mission accomplie ! +15 XP');
  }

  /* ---------- Enregistrement par un parent ---------- */
  async function recordModal(id) {
    const it = C.item(id);
    if (!it) return;

    Store.s.variants = Store.s.variants || {};
    const { el, close } = modal(`
      <h3>🎙️ Fais-le dire par Yemma ou Baba</h3>
      <p class="muted sm">Montre-leur l'écran. Leur vraie voix (avec leur accent) remplacera la voix de synthèse — et ton cerveau retient bien mieux une voix qu'il aime.</p>
      <div class="rec-card">
        <div class="fr-big">« ${U.esc(it.fr)} »</div>
        <div class="dz-big sm">${C.dzHtml(it)}</div>
      </div>
      <div class="rec-ctrl">
        ${Speech.canRecord ? '<button class="btn primary big" data-a="rec">🔴 Enregistrer</button>' : ''}
      </div>
      <label class="btn ${Speech.canRecord ? 'ghost' : 'primary big'} file-btn">📁 ${Speech.canRecord ? 'Ou importer un mémo vocal' : 'Importer leur mémo vocal'}
        <input type="file" accept="audio/*" data-a="file" hidden></label>
      ${Speech.canRecord ? '' : '<p class="muted sm">Enregistre-les avec l\'appli Dictaphone / Mémos vocaux du téléphone, puis importe le fichier ici.</p>'}
      <label class="field">Ils le disent autrement ? Note leur version (optionnel)
        <input type="text" data-a="variant" placeholder="ex : 9addach rak ?" value="${U.esc(Store.s.variants[it.id] || '')}">
      </label>
      <div class="actions">
        ${Store.hasAudio(it.id) ? '<button class="btn ghost" data-a="del">🗑️ Supprimer l\'enregistrement</button>' : ''}
        <button class="btn ghost" data-a="ok">Fermer</button>
      </div>`, { onClose: () => { if (rec) rec.cancel(); } });
    let rec = null, blob = null, starting = false;
    const ctrl = $('.rec-ctrl', el);
    $('[data-a=file]', el).onchange = e => {
      const file = e.target.files[0];
      if (!file) return;
      blob = file;
      drawCtrl('done');
      Speech.playBlob(blob);
    };
    const drawCtrl = state => {
      if (state === 'idle') ctrl.innerHTML = Speech.canRecord ? '<button class="btn primary big" data-a="rec">🔴 Enregistrer</button>' : '';
      if (state === 'rec') ctrl.innerHTML = '<button class="btn bad-btn big pulse" data-a="stop">⏹ Stop</button>';
      if (state === 'done') ctrl.innerHTML = `<button class="btn ghost" data-a="play">▶︎ Écouter</button>${Speech.canRecord ? '<button class="btn ghost" data-a="rec">🔁 Refaire</button>' : ''}<button class="btn primary" data-a="save">💾 Garder</button>`;
    };
    el.addEventListener('click', async e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'rec') {
        if (starting) return;
        starting = true;
        try { rec = await Speech.startRecording(); drawCtrl('rec'); } catch (err) { U.toast('Micro refusé ou indisponible'); }
        starting = false;
      } else if (a === 'stop' && rec) {
        blob = await rec.stop(); rec = null; drawCtrl('done'); Speech.playBlob(blob);
      } else if (a === 'play' && blob) {
        Speech.playBlob(blob);
      } else if (a === 'save' && blob) {
        try { await Store.putAudio(it.id, blob); U.toast('🎙️ Enregistré ! Cette voix sera utilisée partout.'); finish(); }
        catch (err) { U.toast('Enregistrement impossible (stockage plein ?). Réessaie.'); }
      } else if (a === 'del') {
        try { await Store.delAudio(it.id); U.toast('Enregistrement supprimé'); finish(); }
        catch (err) { U.toast('Suppression impossible, réessaie.'); }
      } else if (a === 'ok') finish();
    });
    function finish() {
      if (rec) { rec.cancel(); rec = null; }
      const v = $('[data-a=variant]', el).value.trim();
      if (v) Store.s.variants[it.id] = v; else delete Store.s.variants[it.id];
      Store.save();
      close();
      $$(`[data-record="${CSS.escape(it.id)}"]`).forEach(b => b.classList.toggle('on', Store.hasAudio(it.id)));
      if (ov().hidden) App.refresh();
    }
  }

  /* ---------- Carte perso « J'ai entendu… » ---------- */
  function addCustomModal(prefill = {}) {
    const { el, close } = modal(`
      <h3>👂 J'ai entendu un truc</h3>
      <p class="muted sm">Tes parents ont dit un mot que tu ne connais pas ? Capture-le ici : c'est le vocabulaire le plus utile qui existe pour toi.</p>
      <label class="field">Ce que tu as entendu (en lettres latines) *<input data-f="dz" value="${U.esc(prefill.dz || '')}" placeholder="ex : rani 3ayyan bezzaf"></label>
      <label class="field">Ce que ça veut dire *<input data-f="fr" value="${U.esc(prefill.fr || '')}" placeholder="ex : je suis très fatigué"></label>
      <label class="field">En arabe (optionnel, améliore la voix)<input data-f="ar" dir="rtl" value="${U.esc(prefill.ar || '')}" placeholder="راني عيان بزاف"></label>
      <label class="field">Note / contexte (optionnel)<input data-f="note" value="${U.esc(prefill.note || '')}" placeholder="ex : Baba dit ça en rentrant du boulot"></label>
      <div class="actions">
        <button class="btn ghost" data-close>Annuler</button>
        <button class="btn primary" data-a="save">➕ Ajouter à mes cartes</button>
      </div>`);
    $('[data-f=dz]', el).focus();
    $('[data-a=save]', el).onclick = () => {
      const g = f => $(`[data-f=${f}]`, el).value.trim();
      if (!g('dz') || !g('fr')) return U.toast('Remplis au moins la darija et le sens');
      const it = C.addCustom({ dz: g('dz'), fr: g('fr'), ar: g('ar'), note: g('note') });
      Store.s.introduced[it.id] = U.dayIndex();
      Store.s.cards[it.id + '|p'] = SRS.newCard();
      Store.s.cards[it.id + '|r'] = { ...SRS.newCard(), due: U.dayIndex() + 1 };
      Store.addXp(3);
      close();
      U.toast('Ajouté ! Il arrivera dans tes révisions 🧠');
      U.ask('Faire enregistrer la prononciation par un parent maintenant ?', { yes: '🎙️ Oui', no: 'Plus tard' })
        .then(ok => { if (ok) recordModal(it.id); else App.refresh(); });
    };
  }

  /* ---------- Accueil ---------- */
  function home() {
    const st = Store.s;
    if (!st.onboarded) return onboarding();
    const due = C.dueCards().length;
    const newLeft = Math.max(0, st.settings.newPerDay - C.newToday());
    const newN = Math.min(newLeft, C.nextNewItems(newLeft).length);
    const estMin = Math.max(2, Math.round((Math.min(due, 60) * 8 + newN * 35 + 3 * 30) / 60));
    const t = Store.today();
    const goalPct = Math.min(1, t.xp / st.settings.goalXp);
    const streak = Store.currentStreak();
    const m = C.missionOfDay();
    const pod = C.phraseOfDay();
    const lp = C.levelProgress();
    const cu = C.currentUnit();
    const hour = new Date().getHours();
    const hello = hour < 5 ? 'Tu dors pas ? 🌙' : hour < 12 ? 'Sba7 el khir ☀️' : hour < 18 ? 'Salam 👋' : 'Mse el khir 🌙';
    const doneToday = t.rev + t.neu > 0;

    view().innerHTML = `
      <section class="hello">
        <div><h1>${hello}</h1><div class="muted">Niveau estimé : <b>${C.estimatedLevel()}</b> · Unité en cours : ${cu ? `${cu.emoji} ${U.esc(cu.title)}` : '—'}</div></div>
        <div class="ring" style="--p:${goalPct}"><div><b>${t.xp}</b><small>/${st.settings.goalXp} XP</small></div></div>
      </section>

      <section class="card hero">
        <div class="hero-top">
          <div>
            <div class="eyebrow">${doneToday ? 'Tu peux en refaire une' : 'Ta session du jour'}</div>
            <h2>${due + newN ? `≈ ${estMin} min` : 'Tout est à jour ✨'}</h2>
            <div class="muted">${due} révision${due > 1 ? 's' : ''} · ${newN} nouveauté${newN > 1 ? 's' : ''} · oral · mission</div>
          </div>
          <div class="streak-badge" title="Jours de suite">${streak}<span>🔥</span></div>
        </div>
        ${due + newN ? '<button class="btn primary huge" data-start="daily">▶︎ Lancer la session</button>' : '<button class="btn primary huge" data-start="extra">➕ Apprendre 5 trucs de plus</button>'}
        <div class="hero-alt">
          <button class="btn ghost" data-start="quick">⚡ 2 min</button>
          <button class="btn ghost" data-act="metro">🚇 Métro</button>
          <button class="btn ghost" data-start="speak">🗣️ Parler</button>
        </div>
      </section>

      ${m ? `<section class="card mission ${m.done ? 'done' : ''}">
        <div class="eyebrow">🏡 Mission du jour avec la famille</div>
        <div class="mission-text">${U.md(m.text)}</div>
        <div class="row">
          ${m.done ? '<span class="good"><b>✅ Accomplie, bravo !</b></span>' : '<button class="btn good-btn sm" data-act="mission-done">✅ Fait</button><button class="btn ghost sm" data-act="mission-other">🔄 Une autre</button>'}
        </div>
      </section>` : ''}

      <section class="quick-grid">
        <button class="qcard" data-act="heard"><span>👂</span><b>J'ai entendu un truc</b><small>Capture un mot des parents</small></button>
        <a class="qcard" href="#/prof"><span>🧑‍🏫</span><b>Prof vocal</b><small>Parle avec ton prof hologramme</small></a>
        <a class="qcard" href="#/flash"><span>🃏</span><b>Flashcards</b><small>Tous les mots et phrases, à volonté</small></a>
        <a class="qcard" href="#/pods"><span>🎧</span><b>Podcasts</b><small>Séries en darija, hors ligne</small></a>
        <a class="qcard" href="#/unit/${cu ? cu.id : 'u01'}"><span>📖</span><b>Cours en cours</b><small>${cu ? U.esc(cu.title) : ''}</small></a>
      </section>

      ${pod ? `<section class="card pod">
        <div class="eyebrow">💬 Phrase du jour — place-la aujourd'hui</div>
        <div class="pod-row"><button class="mini-play" data-play-item="${U.esc(pod.id)}">▶︎</button><div>${C.dzHtml(pod)}<div class="fr">${U.esc(pod.fr)}</div></div></div>
      </section>` : ''}

      <section class="card">
        <div class="eyebrow">🎯 Vers le B2</div>
        ${lp.map(l => `<div class="lvl-row"><b>${l.level}</b>${bar(l.pct)}<span class="muted sm">${l.known}/${l.total}</span></div>`).join('')}
        <p class="muted sm">Un élément est « connu » quand ta mémoire le garde au moins 7 jours. Un niveau est validé à 70 %.</p>
      </section>`;

    $$('[data-start]').forEach(b => { b.onclick = () => Session.start(b.dataset.start); });
    $('[data-act=metro]').onclick = () => Session.startMetro();
    const md = $('[data-act=mission-done]'); if (md) md.onclick = () => { completeMission(); home(); };
    const mo = $('[data-act=mission-other]'); if (mo) mo.onclick = () => { C.missionOfDay(true); home(); };
    $('[data-act=heard]').onclick = () => addCustomModal();
  }

  function onboarding() {
    view().innerHTML = `<section class="card onboard">
      <div class="big-emoji">👋</div>
      <h1>Marhba bik !</h1>
      <p>Cette appli est construite pour un <b>flemmard</b> qui veut quand même <b>parler</b> darija avec ses parents. Le principe :</p>
      <ul class="why">
        <li>⏱️ <b>Un seul bouton par jour.</b> L'appli calcule exactement quoi revoir et quand (algorithme FSRS) — juste avant que ton cerveau oublie.</li>
        <li>🗣️ <b>Tu parles à voix haute</b> à chaque carte. Dire un mot le grave bien mieux que le lire (« effet de production »).</li>
        <li>🧠 <b>Tu cherches avant de voir la réponse.</b> L'effort de rappel, c'est ça qui fabrique la mémoire.</li>
        <li>🏡 <b>Une mission par jour avec tes parents.</b> Ta maison est ton meilleur prof : l'appli te donne quoi dire, eux te donnent la vraie vie.</li>
        <li>🎙️ <b>Leur voix dans l'appli.</b> Fais enregistrer les phrases par Yemma ou Baba : leur accent devient le tien.</li>
        <li>⚡ <b>Pas le temps ?</b> Le mode 2 minutes suffit à garder ta série.</li>
      </ul>
      <label class="field">Comment tu veux voir la darija ?
        <select data-f="script">
          <option value="both">Lettres latines + arabe (recommandé)</option>
          <option value="latin">Lettres latines seulement (arabizi : 3, 7, 9…)</option>
          <option value="arabic">Écriture arabe seulement</option>
        </select>
      </label>
      <label class="field">Nouveautés par jour
        <select data-f="newPerDay">
          <option value="5">5 — tranquille (≈ 6 min/jour)</option>
          <option value="8" selected>8 — normal (≈ 10 min/jour)</option>
          <option value="12">12 — motivé (≈ 15 min/jour)</option>
          <option value="20">20 — mode bled dans 3 mois</option>
        </select>
      </label>
      <button class="btn primary huge" data-act="go">C'est parti, yallah ! →</button>
      <p class="muted sm">Astuce : utilise Chrome ou Edge pour la reconnaissance vocale. Sur Edge, les voix « Amina / Ismael (Algérie) » sont les plus proches.</p>
    </section>`;
    $('[data-act=go]').onclick = () => {
      Store.s.settings.script = $('[data-f=script]').value;
      Store.s.settings.newPerDay = +$('[data-f=newPerDay]').value;
      Store.s.onboarded = true;
      Store.save(true);
      home();
      Session.start('daily');
    };
  }

  /* ---------- Parcours ---------- */
  function units() {
    const cu = C.currentUnit();
    const groups = C.LEVELS.map(lv => ({ lv, list: DZ.units.filter(u => u.level === lv) })).filter(g => g.list.length);
    const perso = C.itemsOf('perso');
    view().innerHTML = `<h1 class="page-title">📚 Parcours</h1>
      <p class="muted">${DZ.units.length} unités, du premier « salam » jusqu'aux débats B2. Tu peux sauter où tu veux.</p>
      ${groups.map(g => `<h2 class="lvl-title">${g.lv} <span class="muted sm">${({ A1: 'Survie & famille', A2: 'Vie quotidienne', B1: 'Raconter & discuter', B2: 'Nuancer & débattre' })[g.lv]}</span></h2>
        <div class="unit-list">${g.list.map(u => {
          const s = C.unitStats(u.id);
          const done = s.total && s.intro === s.total;
          return `<a class="unit-row ${u.id === cu?.id ? 'current' : ''}" href="#/unit/${u.id}">
            <span class="unit-emoji">${u.emoji}</span>
            <div class="unit-info"><div class="unit-name"><span class="muted">${u.n}.</span> ${U.esc(u.title)}</div>${bar(s.pct, done ? 'done' : '')}</div>
            <span class="unit-state">${done ? '✅' : u.id === cu?.id ? '▶︎' : s.intro ? `${Math.round(s.pct * 100)}%` : ''}</span>
          </a>`;
        }).join('')}</div>`).join('')}
      ${!DZ.units.length ? '<div class="card">⏳ Le contenu n\'est pas encore chargé.</div>' : ''}
      <h2 class="lvl-title">👂 Mes cartes perso <span class="muted sm">${perso.length}</span></h2>
      <a class="unit-row" href="#/cards"><span class="unit-emoji">🗂️</span><div class="unit-info"><div class="unit-name">Mots capturés à la maison</div></div><span>›</span></a>`;
  }

  function unit(id, tab = 'cours') {
    playTok++;
    const u = C.unit(id);
    if (!u) return units();
    const s = C.unitStats(id);
    const its = C.itemsOf(id);
    const tabs = [['cours', '📖 Cours'], ['mots', '🔤 Mots'], ['phrases', '💬 Phrases'], ['dialogue', '🎭 Dialogue'], ['oral', '🎯 Oral'], ['missions', '🏡 Missions']];
    let content = '';
    if (tab === 'cours') content = `<div class="lesson">${lessonHtml(u)}</div>`;
    if (tab === 'mots') content = its.filter(i => i.kind === 'v').map(i => itemRow(i)).join('') || '<p class="muted">—</p>';
    if (tab === 'phrases') content = its.filter(i => i.kind === 'p').map(i => itemRow(i)).join('') || '<p class="muted">—</p>';
    if (tab === 'dialogue') {
      const d = u.dialogue;
      content = `<div class="dlg-head"><h3>${U.esc(d.title)}</h3><p class="muted">${U.esc(d.context || '')}</p>
        <div class="row"><button class="btn primary" data-act="roleplay">🎭 Jouer mon rôle à voix haute</button><button class="btn ghost" data-act="playall">▶︎ Tout écouter</button><label class="toggle"><input type="checkbox" data-act="hidefr"> Cacher le français</label></div></div>
        <div class="dialogue">${d.lines.map((l, k) => `<div class="bubble ${l.who === 'Toi' ? 'me' : ''}" data-line="${k}">
          <div class="who">${U.esc(l.who)}</div>${C.dzHtml(l, 'sm')}<div class="fr sm">${U.esc(l.fr)}</div>
          <button class="mini-play" data-say="${U.esc(l.ar)}">▶︎</button></div>`).join('')}</div>`;
    }
    if (tab === 'oral') {
      content = `<div class="row"><button class="btn primary" data-act="drills">🎯 M'entraîner sur ces ${u.drills.length} situations</button></div>
        ${u.drills.map(d => `<details class="drill-row"><summary>🗣️ ${U.esc(d.fr)}</summary><div class="ex-line"><button class="mini-play" data-say="${U.esc(d.ar)}">▶︎</button><div>${C.dzHtml({ dz: d.dz[0], ar: d.ar }, 'sm')}${d.dz.length > 1 ? `<div class="muted sm">ou : ${d.dz.slice(1).map(U.esc).join(' · ')}</div>` : ''}</div></div></details>`).join('')}`;
    }
    if (tab === 'missions') {
      content = u.missions.map((m, k) => `<div class="card mission-mini"><div>${U.md(m)}</div><button class="btn ghost sm" data-mission="${k}">Choisir comme mission du jour</button></div>`).join('');
    }

    view().innerHTML = `
      <a class="back-link" href="#/units">‹ Parcours</a>
      <div class="unit-hero"><span class="unit-emoji big">${u.emoji}</span><div><div class="muted sm">Unité ${u.n} · ${u.level}</div><h1>${U.esc(u.title)}</h1><div class="goal">🎯 ${U.esc(u.goal)}</div></div></div>
      <div class="card unit-progress">
        <div class="row between"><span>${s.intro}/${s.total} vus · ${s.known} connus</span>${bar(s.pct)}</div>
        <button class="btn primary big" data-act="learn">${s.intro === 0 ? '▶︎ Commencer cette unité' : s.intro < s.total ? '▶︎ Continuer cette unité' : '🔁 Réviser / oral'}</button>
      </div>
      <div class="tabs">${tabs.map(([k, l]) => `<a class="tab ${k === tab ? 'on' : ''}" href="#/unit/${id}/${k}">${l}</a>`).join('')}</div>
      <div class="tab-content">${content}</div>`;

    $('[data-act=learn]').onclick = () => Session.start(s.intro < s.total ? 'unit:' + id : 'drills:' + id);
    const rp = $('[data-act=roleplay]'); if (rp) rp.onclick = () => roleplay(id);
    const pa = $('[data-act=playall]');
    if (pa) pa.onclick = async () => {
      const my = ++playTok;
      for (const [k, l] of u.dialogue.lines.entries()) {
        const b = $(`[data-line="${k}"]`);
        if (!b || my !== playTok || !ov().hidden) { $$('.bubble.playing').forEach(x => x.classList.remove('playing')); return; }
        b.classList.add('playing'); b.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        await Speech.speak(l.ar);
        b.classList.remove('playing');
        await new Promise(r => setTimeout(r, 350));
      }
    };
    const hf = $('[data-act=hidefr]'); if (hf) hf.onchange = () => $('.dialogue').classList.toggle('hide-fr', hf.checked);
    const dr = $('[data-act=drills]'); if (dr) dr.onclick = () => Session.start('drills:' + id);
    $$('[data-mission]').forEach(b => {
      b.onclick = () => {
        const cur = Store.s.missions[U.dayKey()];
        if (cur && cur.done) return U.toast('Mission du jour déjà accomplie ✅ Reviens demain !');
        Store.s.missions[U.dayKey()] = { text: u.missions[+b.dataset.mission], uid: u.id, done: false };
        Store.save();
        U.toast('🏡 Mission du jour mise à jour');
      };
    });
  }

  /* ---------- Jeu de rôle (dialogue) ---------- */
  function roleplay(uid) {
    const u = C.unit(uid);
    const lines = u.dialogue.lines;
    let k = 0, ok = 0, mine = 0;
    const body = overlayScreen(`🎭 ${U.esc(u.dialogue.title)}`, `<p class="muted">${U.esc(u.dialogue.context || '')}</p><div class="dialogue rp"></div><div class="rp-ctrl"></div>`);
    const list = $('.dialogue', body), ctrl = $('.rp-ctrl', body);
    const step = async () => {
      if (k >= lines.length) {
        Store.addXp(5 + ok * 2);
        ctrl.innerHTML = `<div class="card center"><div class="big-emoji">👏</div><h3>Dialogue terminé !</h3><p>${ok}/${mine} répliques réussies du premier coup.</p><div class="actions"><button class="btn ghost" data-a="again">🔁 Rejouer</button><button class="btn primary" data-a="end">Terminer</button></div></div>`;
        $('[data-a=again]', ctrl).onclick = () => { closeOverlay(); roleplay(uid); };
        $('[data-a=end]', ctrl).onclick = closeOverlay;
        return;
      }
      const l = lines[k];
      if (l.who !== 'Toi') {
        list.insertAdjacentHTML('beforeend', `<div class="bubble"><div class="who">${U.esc(l.who)}</div>${C.dzHtml(l, 'sm')}<div class="fr sm">${U.esc(l.fr)}</div><button class="mini-play" data-say="${U.esc(l.ar)}">▶︎</button></div>`);
        list.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' });
        ctrl.innerHTML = '<div class="actions"><button class="btn primary big" data-a="next">Suivant ›</button></div>';
        $('[data-a=next]', ctrl).onclick = () => { k++; step(); };
        await Speech.speak(l.ar);
        return;
      }
      mine++;
      let tried = false;
      ctrl.innerHTML = `<div class="card your-turn"><div class="eyebrow">À toi ! Dis en darija :</div><div class="fr-big">${U.esc(l.fr)}</div><div class="mic-slot"></div>
        <div class="actions"><button class="btn ghost" data-a="hint">💡 Indice</button><button class="btn primary" data-a="show">Voir & continuer</button></div></div>`;
      let revealed = false;
      const reveal = () => {
        if (revealed) return;
        revealed = true;
        Speech.stopListening();
        list.insertAdjacentHTML('beforeend', `<div class="bubble me"><div class="who">Toi</div>${C.dzHtml(l, 'sm')}<div class="fr sm">${U.esc(l.fr)}</div><button class="mini-play" data-say="${U.esc(l.ar)}">▶︎</button></div>`);
        list.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' });
        Speech.speak(l.ar);
        k++;
        ctrl.innerHTML = '<div class="actions"><button class="btn primary big" data-a="next">Suivant ›</button></div>';
        $('[data-a=next]', ctrl).onclick = step;
      };
      if (!Store.s.settings.silent) {
        $('.mic-slot', ctrl).appendChild(Speech.micWidget(C.forms(l), s => {
          if (!tried && s >= 0.6) ok++;
          tried = true;
          if (s >= 0.6 && !revealed) setTimeout(reveal, 700);
        }));
      }
      $('[data-a=hint]', ctrl).onclick = e => { e.target.outerHTML = `<span class="hint">${U.esc(l.dz.split(' ').slice(0, 2).join(' '))}…</span>`; };
      $('[data-a=show]', ctrl).onclick = reveal;
    };
    step();
  }

  /* ---------- Hub oral ---------- */
  function speak() {
    const started = C.startedUnits();
    view().innerHTML = `<h1 class="page-title">🗣️ Parler</h1>
      <p class="muted">Le but de tout ça : <b>ouvrir la bouche</b>. Choisis ton niveau de flemme.</p>
      <a class="card prof-cta" href="#/prof"><span class="prof-cta-ic">🧑‍🏫</span><div><b>Prof vocal (hologramme)</b><div class="muted sm">Une vraie conversation à voix haute avec ton prof de Sétif, qui mène la séance, te corrige et utilise tes mots du jour.</div></div><span>›</span></a>
      <div class="speak-grid">
        <button class="scard" data-a="speak"><span>🎯</span><b>Session oral</b><small>10 situations « dis-le en darija » + tes cartes de production</small></button>
        <a class="scard" href="#/ai"><span>🤖</span><b>Conversation IA</b><small>Parle avec Yemma, Khalti, un vendeur… qui te répondent et te corrigent</small></a>
        <button class="scard" data-a="shadow"><span>🪞</span><b>Shadowing</b><small>Écoute, imite, enregistre-toi, compare. Le meilleur exercice pour l'accent.</small></button>
        <button class="scard" data-a="passive"><span>🎧</span><b>Mains libres</b><small>En marchant / en cuisinant : écoute et répète dans les pauses</small></button>
        <button class="scard" data-a="studio"><span>🎙️</span><b>Studio famille</b><small>Fais enregistrer tes phrases par tes parents en 5 minutes</small></button>
      </div>
      <h2 class="lvl-title">🎭 Jeux de rôle</h2>
      <div class="unit-list">${started.map(u => `<button class="unit-row" data-rp="${u.id}"><span class="unit-emoji">${u.emoji}</span><div class="unit-info"><div class="unit-name">${U.esc(u.dialogue.title)}</div><div class="muted sm">Unité ${u.n} · ${U.esc(u.title)}</div></div><span>›</span></button>`).join('')}</div>`;
    $('[data-a=speak]').onclick = () => Session.start('speak');
    $('[data-a=shadow]').onclick = shadow;
    $('[data-a=passive]').onclick = passive;
    $('[data-a=studio]').onclick = studio;
    $$('[data-rp]').forEach(b => { b.onclick = () => roleplay(b.dataset.rp); });
  }

  function practicePool(n, kinds = ['p', 'v', 'c']) {
    let pool = C.items.filter(i => C.isIntroduced(i) && kinds.includes(i.kind));
    if (pool.length < 5) pool = C.itemsOf(C.currentUnit().id).filter(i => kinds.includes(i.kind));
    // les moins solides d'abord, mélangés
    pool = pool.map(i => [SRS.retrievability(C.card(i.id + '|p')) + Math.random() * 0.3, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    return pool.slice(0, n);
  }

  /* ---------- Shadowing ---------- */
  function shadow() {
    const list = practicePool(10, ['p', 'c']);
    if (!list.length) return U.toast('Commence une unité d\'abord');
    let k = 0, myBlob = null, rec = null;
    const body = overlayScreen('🪞 Shadowing', '<div class="shadow"></div>');
    const box = $('.shadow', body);
    const draw = () => {
      if (k >= list.length) {
        Store.addXp(10);
        box.innerHTML = '<div class="card center"><div class="big-emoji">🎤</div><h3>Bien joué !</h3><p>Ton oreille et ta bouche ont bossé ensemble. Refais-le demain avec d\'autres phrases.</p><button class="btn primary" data-a="end">Terminer</button></div>';
        $('[data-a=end]', box).onclick = closeOverlay;
        return;
      }
      const it = list[k];
      myBlob = null;
      if (rec) { rec.cancel(); rec = null; }
      box.innerHTML = `<div class="muted sm">${k + 1}/${list.length}</div>
        <div class="task"><div class="dz-big">${C.dzHtml(it)}</div><div class="fr">${U.esc(it.fr)}</div>
        <ol class="steps"><li>Écoute le modèle 2–3 fois</li><li>Enregistre-toi en imitant la mélodie, le rythme</li><li>Compare, puis recommence si besoin</li></ol>
        <div class="row center"><button class="btn ghost" data-a="model">▶︎ Modèle</button><button class="btn ghost" data-a="slow">🐢 Lent</button></div>
        ${Speech.canRecord ? `<div class="row center rec-row"><button class="btn primary big" data-a="rec">🔴 M'enregistrer</button></div>
        <div class="row center"><button class="btn ghost" data-a="mine" disabled>▶︎ Moi</button><button class="btn ghost" data-a="both" disabled>🔁 Modèle puis moi</button></div>` : '<p class="muted sm center">Répète en même temps que le modèle, en imitant la mélodie. (S\'enregistrer et se réécouter marche dans la version PC.)</p>'}
        <div class="actions"><button class="btn primary" data-a="next">Suivant ›</button></div></div>`;
      Speech.play(it);
      box.onclick = async e => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'model') Speech.play(it);
        if (a === 'slow') Speech.play(it, 0.6);
        if (a === 'rec') {
          if (rec) return;
          try { rec = await Speech.startRecording(); } catch (err) { rec = null; return U.toast('Micro indisponible'); }
          $('.rec-row', box).innerHTML = '<button class="btn bad-btn big pulse" data-a="stop">⏹ Stop</button>';
        }
        if (a === 'stop' && rec) {
          myBlob = await rec.stop();
          rec = null;
          $('.rec-row', box).innerHTML = '<button class="btn primary big" data-a="rec">🔴 Recommencer</button>';
          $$('[data-a=mine],[data-a=both]', box).forEach(b => { b.disabled = false; });
          await Speech.play(it);
          await new Promise(r => setTimeout(r, 300));
          Speech.playBlob(myBlob);
        }
        if (a === 'mine' && myBlob) Speech.playBlob(myBlob);
        if (a === 'both' && myBlob) { await Speech.play(it); await new Promise(r => setTimeout(r, 300)); Speech.playBlob(myBlob); }
        if (a === 'next') { k++; Store.today().speak++; draw(); }
      };
    };
    draw();
  }

  /* ---------- Mains libres ---------- */
  function passive() {
    const list = practicePool(30);
    if (!list.length) return U.toast('Commence une unité d\'abord');
    let k = 0, running = true, lock = null;
    const body = overlayScreen('🎧 Mains libres', `<div class="passive">
      <p class="muted sm">Français → pause (dis-le !) → darija → répète. Garde l'écran allumé, mets ton téléphone dans la poche.</p>
      <div class="passive-card"></div>
      <div class="row center"><button class="btn primary big" data-a="pause">⏸ Pause</button><button class="btn ghost" data-a="skip">⏭</button></div>
    </div>`, () => { running = false; lock && lock.release().catch(() => {}); });
    try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => { lock = l; }).catch(() => {}); } catch (e) { /* pas de wake lock */ }
    const card = $('.passive-card', body);
    let wake = null, skip = false, gen = 0;
    // attente interrompable (⏭, pause)
    const wait = ms => new Promise(r => { wake = r; setTimeout(r, ms); });
    const loop = async () => {
      const my = ++gen;
      const alive = () => running && my === gen && document.body.contains(card);
      while (alive()) {
        const it = list[k % list.length];
        skip = false;
        card.innerHTML = `<div class="fr-big">${U.esc(it.fr)}</div><div class="dz-big hidden-dz">${C.dzHtml(it)}</div><div class="phase muted">🤔 Dis-le…</div>`;
        const steps = [
          () => Speech.speak(it.fr, 'fr'),
          () => wait(2500 + it.dz.length * 60),
          () => { card.querySelector('.hidden-dz')?.classList.remove('hidden-dz'); card.querySelector('.phase').textContent = '👂 Écoute'; return Speech.play(it); },
          () => { card.querySelector('.phase').textContent = '🗣️ Répète !'; return wait(1800 + it.dz.length * 70); },
          () => Speech.play(it),
          () => wait(1500),
        ];
        for (const step of steps) {
          await step();
          if (!alive() || skip) break;
        }
        if (!alive()) return;
        k++;
        Store.today().speak++;
      }
    };
    $('[data-a=pause]', body).onclick = e => {
      running = !running;
      e.target.textContent = running ? '⏸ Pause' : '▶︎ Reprendre';
      gen++;
      Speech.stop();
      if (wake) wake();
      if (running) loop();
    };
    $('[data-a=skip]', body).onclick = () => { skip = true; Speech.stop(); if (wake) wake(); };
    loop();
  }

  /* ---------- Studio famille ---------- */
  function studio() {
    const pool = C.items.filter(i => C.isIntroduced(i) && !Store.hasAudio(i.id));
    const list = (pool.length ? pool : C.itemsOf(C.currentUnit().id)).sort((a, b) => (b.kind === 'p') - (a.kind === 'p')).slice(0, 30);
    const body = overlayScreen('🎙️ Studio famille', `<p>Assieds-toi 5 minutes avec Yemma ou Baba. Pour chaque phrase, appuie sur 🎙️ et demande-leur de la dire <b>comme eux la diraient</b>. Leur voix remplacera la synthèse partout dans l'appli.</p>
      <div class="studio-list">${list.map(i => itemRow(i)).join('')}</div>`);
  }

  /* ---------- Conversation IA ---------- */
  function ai(scId) {
    if (!scId) {
      const hasKey = AI.available();
      view().innerHTML = `<a class="back-link" href="#/speak">‹ Parler</a><h1 class="page-title">🤖 Conversation IA</h1>
        <p class="muted">Un vrai dialogue oral : tu parles (micro) ou tu écris, le personnage répond en darija, te corrige gentiment et te propose quoi répondre.</p>
        ${hasKey ? '' : `<div class="card callout warn">Il faut une clé API Anthropic (payante à l'usage, quelques centimes par conversation). <a href="#/me">Ajoute-la dans Profil →</a></div>`}
        <div class="unit-list">${AI.SCENARIOS.map(s => `<a class="unit-row" href="#/ai/${s.id}"><span class="unit-emoji">${s.emoji}</span><div class="unit-info"><div class="unit-name">${U.esc(s.title)}</div><div class="muted sm">${s.level} · ${U.esc(s.setup.slice(0, 90))}…</div></div><span>›</span></a>`).join('')}</div>`;
      return;
    }
    const sc = AI.SCENARIOS.find(s => s.id === scId);
    if (!sc) return ai();
    Store.s.aiChats = Store.s.aiChats || {};
    const chat = Store.s.aiChats[scId] || (Store.s.aiChats[scId] = { messages: [], turns: [] });
    view().innerHTML = `<a class="back-link" href="#/ai">‹ Scénarios</a>
      <div class="chat-head"><span class="unit-emoji">${sc.emoji}</span><div><h2>${U.esc(sc.title)}</h2><div class="muted sm">${U.esc(sc.setup)}</div></div><button class="btn ghost sm" data-a="reset">🔄 Recommencer</button></div>
      <div class="chat"></div>
      <div class="chips"></div>
      <div class="chat-input">
        ${Speech.sttSupported ? '<button class="mic-btn sm" data-a="mic" title="Parler">🎤</button>' : ''}
        <input type="text" placeholder="Écris en darija (ou en français si tu bloques)…" data-a="text">
        <button class="btn primary" data-a="send">➤</button>
      </div>`;
    const box = $('.chat'), chips = $('.chips'), input = $('[data-a=text]');
    const sendBtn = $('[data-a=send]');

    const renderTurn = tn => {
      if (tn.role === 'user') {
        box.insertAdjacentHTML('beforeend', `<div class="bubble me"><div class="who">Toi</div><div dir="auto">${U.esc(tn.text)}</div>
          ${tn.corr && !tn.corr.ok && tn.corr.better_dz ? `<div class="corr">✏️ Plus naturel : <b>${U.esc(tn.corr.better_dz)}</b>${tn.corr.explication ? `<div class="sm">${U.esc(tn.corr.explication)}</div>` : ''}</div>` : tn.corr && tn.corr.ok ? '<div class="corr ok">✅ Nickel</div>' : ''}</div>`);
      } else {
        const d = tn.data;
        box.insertAdjacentHTML('beforeend', `<div class="bubble"><div class="who">${U.esc(sc.role.split('(')[0])}</div>${C.dzHtml({ dz: d.reply_dz, ar: d.reply_ar }, 'sm')}
          <details class="fr-reveal"><summary>Traduction</summary><div class="fr sm">${U.esc(d.reply_fr)}</div></details>
          <div class="bubble-act"><button class="mini-play" data-say="${U.esc(d.reply_ar)}">▶︎</button><button class="link-btn sm" data-add='${U.esc(JSON.stringify({ dz: d.reply_dz, ar: d.reply_ar, fr: d.reply_fr }))}'>➕ Carte</button></div></div>`);
      }
      box.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' });
    };
    const renderChips = sugg => {
      chips.innerHTML = (sugg || []).map(s => `<button class="chip" data-chip='${U.esc(JSON.stringify(s))}'>${U.esc(s.dz)}<small>${U.esc(s.fr)}</small></button>`).join('');
    };
    chat.turns.forEach(renderTurn);
    const lastAi = [...chat.turns].reverse().find(t => t.role === 'assistant');
    renderChips(lastAi && lastAi.data.suggestions);

    // « en cours » est porté par la conversation elle-même : un retour sur l'écran ne relance rien en double
    const setBusy = v => { chat.pending = v; sendBtn.disabled = v; };
    if (chat.pending) { chips.innerHTML = '<div class="typing">… en train d\'écrire</div>'; sendBtn.disabled = true; }
    const send = text => {
      if (chat.pending) { U.toast('Attends sa réponse…'); return false; }
      setBusy(true);
      const userTurn = text ? { role: 'user', text } : null;
      if (userTurn) { chat.turns.push(userTurn); renderTurn(userTurn); }
      const msg = { role: 'user', content: text || '(Commence la conversation, en restant dans la situation.)' };
      chat.messages.push(msg);
      chips.innerHTML = '<div class="typing">… en train d\'écrire</div>';
      AI.reply(sc, chat.messages).then(({ data, raw }) => {
        chat.messages.push({ role: 'assistant', content: raw });
        if (userTurn) userTurn.corr = data.correction;
        chat.turns.push({ role: 'assistant', data });
        Store.today().speak++;
        Store.addXp(3);
        Store.save();
        if (!Store.s.settings.silent) Speech.speak(data.reply_ar);
      }).catch(e => {
        const i = chat.messages.indexOf(msg);
        if (i >= 0) chat.messages.splice(i, 1);
        if (userTurn) { const j = chat.turns.indexOf(userTurn); if (j >= 0) chat.turns.splice(j, 1); }
        chat.lastError = AI.explainError(e);
        chat.lastDraft = text || '';
      }).finally(() => {
        setBusy(false);
        // redessine l'écran s'il est toujours affiché (même s'il a été reconstruit entre-temps)
        if (location.hash === '#/ai/' + scId && !Session.active) ai(scId);
      });
      return true;
    };
    if (chat.lastError) {
      chips.innerHTML = `<div class="callout warn">${U.esc(chat.lastError)}</div>`;
      if (chat.lastDraft) input.value = chat.lastDraft;
      chat.lastError = null; chat.lastDraft = '';
    } else if (!chat.turns.length && !chat.pending) {
      if (AI.available()) send(null);
      else chips.innerHTML = '<div class="callout warn">Ajoute ta clé API dans <a href="#/me">Profil</a> pour démarrer.</div>';
    }
    sendBtn.onclick = () => { const v = input.value.trim(); if (v && send(v) !== false) input.value = ''; };
    input.onkeydown = e => { if (e.key === 'Enter') sendBtn.click(); };
    const micB = $('[data-a=mic]');
    if (micB) micB.onclick = async e => {
      const b = e.currentTarget;
      if (!Speech.sttSupported) return U.toast('Reconnaissance vocale : utilise Chrome ou Edge');
      if (b.classList.contains('on')) return Speech.stopListening();
      b.classList.add('on');
      try {
        const { alts } = await Speech.listen({ onInterim: t => { input.value = t; } });
        if (alts[0] && input.isConnected && send(alts[0]) !== false) input.value = '';
      } catch (err) { U.toast('Micro indisponible'); }
      b.classList.remove('on');
    };
    chips.onclick = e => {
      const c = e.target.closest('[data-chip]');
      if (!c) return;
      const s = JSON.parse(c.dataset.chip);
      input.value = s.dz;
      input.focus();
      if (s.ar) Speech.speak(s.ar);
    };
    box.onclick = e => {
      const a = e.target.closest('[data-add]');
      if (!a) return;
      const d = JSON.parse(a.dataset.add);
      addCustomModal({ ...d, note: `Conversation IA : ${sc.title}` });
    };
    $('[data-a=reset]').onclick = () => { delete Store.s.aiChats[scId]; Store.save(); ai(scId); };
  }

  /* ---------- Cartes ---------- */
  let cardFilter = 'all', cardQuery = '';
  function cards() {
    const st = C.stats();
    const leeches = C.leeches();
    view().innerHTML = `<h1 class="page-title">🃏 Mes cartes</h1>
      <a class="card flash-cta" href="#/flash"><span class="flash-cta-ic">🃏</span><div><b>Mode Flashcards</b><div class="muted sm">Tous les mots et les phrases, recto/verso, avec répétition espacée. Choisis ton paquet.</div></div><span>›</span></a>
      <div class="stat-row">
        <div><b>${st.introduced}</b><span>vus</span></div>
        <div><b>${st.known}</b><span>connus</span></div>
        <div><b>${st.mastered}</b><span>maîtrisés</span></div>
        <div><b>${st.due}</b><span>à revoir</span></div>
      </div>
      <div class="row">
        <button class="btn primary" data-a="review" ${st.due ? '' : 'disabled'}>🔁 Réviser seulement (${st.due})</button>
        <button class="btn ghost" data-a="metro">🚇 Mode métro</button>
        <button class="btn ghost" data-a="heard">👂 J'ai entendu un truc</button>
      </div>
      <input class="search" type="search" placeholder="🔍 Chercher un mot (darija ou français)…" value="${U.esc(cardQuery)}">
      <div class="chips filters">${[['all', 'Tous'], ['learning', 'En cours'], ['known', 'Connus'], ['new', 'Pas vus'], ['leech', `Durs (${leeches.length})`], ['perso', 'Perso'], ['noaudio', 'Sans voix famille']].map(([k, l]) => `<button class="chip ${cardFilter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      ${cardFilter === 'leech' ? '<p class="callout tip">Ces mots t\'échappent souvent. Remède : fais-les enregistrer par un parent, invente une image absurde, et place-les dans une vraie phrase aujourd\'hui.</p>' : ''}
      <div class="card-list"></div>`;
    const listEl = $('.card-list');
    const draw = () => {
      let list = C.search(cardQuery);
      if (cardFilter === 'learning') list = list.filter(i => C.isIntroduced(i) && !C.isKnown(i));
      if (cardFilter === 'known') list = list.filter(C.isKnown);
      if (cardFilter === 'new') list = list.filter(i => !C.isIntroduced(i));
      if (cardFilter === 'leech') { const ids = new Set(C.leeches().map(i => i.id)); list = list.filter(i => ids.has(i.id)); }
      if (cardFilter === 'perso') list = list.filter(i => i.kind === 'c');
      if (cardFilter === 'noaudio') list = list.filter(i => C.isIntroduced(i) && !Store.hasAudio(i.id));
      const shown = list.slice(0, 150);
      listEl.innerHTML = shown.map(i => {
        const c = C.card(i.id + '|p');
        const nextTxt = c && c.st !== 'new' ? (c.due <= U.dayIndex() ? 'à revoir' : 'dans ' + U.fmtInterval(c.due - U.dayIndex())) : '';
        return `<div class="card-item">${itemRow(i)}<div class="card-meta muted sm">${nextTxt}${i.kind === 'c' ? ` · <button class="link-btn sm" data-del="${U.esc(i.id)}">supprimer</button>` : ''}</div></div>`;
      }).join('') + (list.length > 150 ? `<p class="muted center">… et ${list.length - 150} autres. Affine ta recherche.</p>` : '') + (!list.length ? '<p class="muted center">Rien ici.</p>' : '');
    };
    draw();
    $('.search').oninput = e => { cardQuery = e.target.value; draw(); };
    $$('[data-f]').forEach(b => { b.onclick = () => { cardFilter = b.dataset.f; cards(); }; });
    $('[data-a=review]').onclick = () => Session.start('review');
    $('[data-a=metro]').onclick = () => Session.startMetro();
    $('[data-a=heard]').onclick = () => addCustomModal();
    listEl.onclick = e => {
      const d = e.target.closest('[data-del]');
      if (d) U.ask('Supprimer cette carte perso ?', { yes: 'Supprimer', danger: true }).then(ok => { if (ok) { C.removeCustom(d.dataset.del); cards(); } });
    };
  }


  /* ---------- Prof vocal (Gemini Live + hologramme) ---------- */
  function prof() {
    const set = Store.s.settings;
    set.tutor = Object.assign({ mode: 'lesson', voice: 'Charon', headphones: false, captions: 'show', script: 'both', turn: 'patient', scene: 0 }, set.tutor || {});
    const t = set.tutor;
    if (Platform.artifact) {
      view().innerHTML = `<a class="back-link" href="#/speak">‹ Parler</a><h1 class="page-title">🧑‍🏫 Prof vocal</h1>
        <section class="card"><p>Le prof hologramme utilise Gemini, et claude.ai bloque les connexions vers Google dans les artefacts.</p>
        <p><b>Ici, tu as la conversation vocale avec Claude</b> : tu parles (dictée de claude.ai, dans Chrome ou Edge), il te répond à voix haute, te corrige et te propose quoi dire.</p>
        <a class="btn primary" href="#/ai">💬 Ouvrir la conversation vocale</a>
        <p class="muted sm">Le prof hologramme complet (Gemini, en temps réel) : sur ton site <a href="https://ducuvuv.github.io/darija-daba/#/prof" target="_blank" rel="noopener">ducuvuv.github.io/darija-daba</a>.</p></section>`;
      return;
    }
    const hasKey = !!set.geminiKey;
    const words = Tutor.targetWords();
    view().innerHTML = `<a class="back-link" href="#/speak">‹ Parler</a>
      <h1 class="page-title">🧑‍🏫 Prof vocal</h1>
      <p class="muted">Une vraie conversation à voix haute avec ton prof de Sétif. C'est lui qui mène : il te fait parler, répéter, te corrige, et passe au français si tu bloques.</p>
      ${hasKey ? '' : `<section class="card prof-key">
        <div class="eyebrow">Une étape, une seule fois</div>
        <ol class="steps-big">
          <li>Ouvre <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> et connecte-toi avec ton compte Google (celui de ton abonnement Gemini).</li>
          <li>Clique sur <b>Create API key</b> (Créer une clé API), puis copie la clé.</li>
          <li>Colle-la ici :</li>
        </ol>
        <div class="row"><input class="search" type="password" id="gemini-key" placeholder="AIza…" autocomplete="off"><button class="btn primary" data-a="savekey">Enregistrer</button></div>
        <p class="muted sm">La clé reste uniquement dans ce navigateur et n'est envoyée qu'à Google (jamais dans les sauvegardes ni la synchro). L'abonnement Gemini et l'API sont deux choses séparées : selon ton compte, l'API est gratuite avec des limites ou facturée à l'usage — tu peux le voir sur aistudio.google.com.</p>
      </section>`}
      <section class="prof-stage">
        <div class="holo" id="holo"></div>
        <div class="prof-sub ${t.captions}" id="prof-sub" hidden></div>
        <div class="prof-status" id="prof-status">Prêt</div>
        <div class="meter" aria-hidden="true"><i id="mic-meter"></i></div>
      </section>
      <section class="card prof-setup" id="prof-setup">
        <div class="eyebrow">Séance</div>
        <div class="mode-grid">${Tutor.MODES.map(m => `<button class="mode-card ${t.mode === m.id ? 'on' : ''}" data-mode="${m.id}"><span>${m.emoji}</span><b>${m.title}</b><small>${m.desc}</small></button>`).join('')}</div>
        <label class="field" id="scene-field" ${t.mode === 'role' ? '' : 'hidden'}>Situation
          <select id="scene">${Tutor.ROLEPLAYS.map((s, i) => `<option value="${i}" ${+t.scene === i ? 'selected' : ''}>${U.esc(s)}</option>`).join('')}</select></label>
        <div class="row wrap-row">
          <label class="field grow">Prof <select id="voice">${Tutor.VOICES.map(v => `<option value="${v.id}" ${t.voice === v.id ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
          <label class="field grow">Sous-titres <select id="captions">
            <option value="show" ${t.captions === 'show' ? 'selected' : ''}>Affichés</option>
            <option value="blur" ${t.captions === 'blur' ? 'selected' : ''}>Floutés (touche pour voir) — meilleur pour l'oreille</option>
            <option value="hide" ${t.captions === 'hide' ? 'selected' : ''}>Masqués</option></select></label>
          <label class="field grow">Écriture <select id="script">
            <option value="both" ${t.script === 'both' ? 'selected' : ''}>Arabizi + arabe</option>
            <option value="latin" ${t.script === 'latin' ? 'selected' : ''}>Arabizi seulement</option>
            <option value="arabic" ${t.script === 'arabic' ? 'selected' : ''}>Arabe seulement</option></select></label>
        </div>
        <label class="field">Quand c'est à toi de parler <select id="turn">${Tutor.TURNS.map(x => `<option value="${x.id}" ${t.turn === x.id ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label>
        <p class="muted sm">Tu cherches tes mots ? Prends « Très patient », ou le talkie-walkie : il ne parle jamais tant que tu n'as pas ré-appuyé (touche Espace sur PC).</p>
        <label class="toggle"><input type="checkbox" id="headphones" ${t.headphones ? 'checked' : ''}> 🎧 J'ai un casque ou des écouteurs (tu pourras lui couper la parole)</label>
        <p class="muted sm">Sans casque, ton micro se coupe pendant qu'il parle (sinon il s'entend lui-même). Touche ✋ pour lui couper la parole.</p>
        <button class="btn primary huge" data-a="start" ${hasKey ? '' : 'disabled'}>▶︎ Commencer la séance</button>
      </section>
      <section class="prof-live" id="prof-live" hidden>
        <button class="btn primary huge talk-btn" data-a="talk" ${t.turn === 'manual' ? '' : 'hidden'}>🎙️ Appuie pour parler</button>
        <div class="prof-activity" id="prof-activity" hidden><span id="activity-name"></span><button class="btn ghost sm" data-ask="stopgame">🛑 Arrêter le jeu</button></div>
        <div class="prof-buttons">
          <button class="btn ghost" data-ask="repeat">🔁 Répète</button>
          <button class="btn ghost" data-ask="slower">🐢 Plus lentement</button>
          <button class="btn ghost" data-ask="french">Explique en français</button>
          <button class="btn ghost" data-ask="hint">💡 Indice</button>
          <button class="btn ghost" data-ask="next">⏭ Autre chose</button>
          <button class="btn ghost" data-a="cut">✋ Lui couper la parole</button>
          <button class="btn ghost" data-a="mic">🎙️ Micro : ouvert</button>
          <button class="btn bad-btn" data-a="stop">⏹ Terminer</button>
        </div>
        <div class="prof-captions ${t.captions}" id="captions-box"></div>
      </section>
      <section class="card" id="prof-words">
        <div class="eyebrow">Tes mots du jour (il va te les faire utiliser)</div>
        <div class="chips">${words.map(w => `<span class="chip word-chip" data-wid="${U.esc(w.id)}">${U.esc(w.dz)}<small>${U.esc(w.fr)}</small></span>`).join('') || '<span class="muted">Commence une unité pour avoir des mots du jour.</span>'}</div>
      </section>
      <div id="prof-summary"></div>
      ${hasKey ? `<p class="muted sm center"><button class="link-btn sm" data-a="changekey">Changer de clé API</button></p>` : ''}`;

    let avatar = null, session = null;
    Avatar.create($('#holo')).then(a => { avatar = a; });
    const status = $('#prof-status'), meter = $('#mic-meter'), box = $('#captions-box'), sub = $('#prof-sub');
    const persist = () => Store.save();
    const leave = () => {
      if (session) { session.stop(false); session = null; }
      if (avatar) { avatar.destroy(); avatar = null; }
      document.removeEventListener('keydown', onKey);
    };
    // talkie-walkie au clavier : Espace = je parle / j'ai fini
    const onKey = e => {
      if (e.code !== 'Space' || !session || t.turn !== 'manual' || e.repeat) return;
      if (/INPUT|SELECT|TEXTAREA|BUTTON/.test((e.target && e.target.tagName) || '') || document.querySelector('.modal-back')) return;
      e.preventDefault();
      session.talk(!session.talking);
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', leave, { once: true });

    const saveKey = $('[data-a=savekey]');
    if (saveKey) saveKey.onclick = () => {
      const k = $('#gemini-key').value.trim();
      if (!/^\S{20,}$/.test(k)) return U.toast('Ça ne ressemble pas à une clé API');
      set.geminiKey = k; persist(); U.toast('Clé enregistrée ✅'); prof();
    };
    const ck = $('[data-a=changekey]');
    if (ck) ck.onclick = () => U.ask('Retirer la clé enregistrée pour en mettre une autre ?', { yes: 'Retirer' }).then(ok => { if (ok) { set.geminiKey = ''; persist(); prof(); } });
    $$('[data-mode]').forEach(b => { b.onclick = () => { t.mode = b.dataset.mode; persist(); $$('[data-mode]').forEach(x => x.classList.toggle('on', x === b)); $('#scene-field').hidden = t.mode !== 'role'; }; });
    $('#scene').onchange = e => { t.scene = +e.target.value; persist(); };
    $('#voice').onchange = e => { t.voice = e.target.value; persist(); };
    $('#captions').onchange = e => { t.captions = e.target.value; persist(); box.className = 'prof-captions ' + t.captions; sub.className = 'prof-sub ' + t.captions; };
    $('#script').onchange = e => { t.script = e.target.value; persist(); };
    $('#turn').onchange = e => { t.turn = e.target.value; persist(); $('[data-a=talk]').hidden = t.turn !== 'manual'; };
    $('#headphones').onchange = e => { t.headphones = e.target.checked; persist(); if (session) session.setHeadphones(t.headphones); };

    // sous-titres : une bulle par tour de parole, en arabizi (+ arabe), et le dernier en grand sur l'hologramme
    let cur = { tutor: null, user: null };
    const fill = (el, text) => {
      const ar = Tutor.hasArabic(text);
      const lat = ar ? Tutor.toArabizi(text) : text;
      el.querySelector('.cap-lat').textContent = t.script === 'arabic' && ar ? '' : lat;
      const arEl = el.querySelector('.cap-ar');
      arEl.textContent = ar && t.script !== 'latin' ? text : '';
      arEl.hidden = !arEl.textContent;
      el.querySelector('.cap-lat').hidden = !el.querySelector('.cap-lat').textContent;
    };
    const tail = s => {
      // les 2 dernières phrases, pour que le sous-titre reste lisible
      const parts = String(s).split(/(?<=[.!?؟…])\s+/);
      return parts.slice(-2).join(' ');
    };
    const line = (who, text, final) => {
      if (!cur[who]) {
        cur[who] = U.el(`<div class="cap ${who}"><span class="cap-who">${who === 'tutor' ? (Tutor.VOICES.find(v => v.id === t.voice) || {}).name || 'Prof' : 'Toi'}</span><span class="cap-text cap-lat"></span><span class="cap-text cap-ar" dir="rtl" lang="ar"></span></div>`);
        box.appendChild(cur[who]);
      }
      fill(cur[who], text);
      box.scrollTop = box.scrollHeight;
      if (who === 'tutor') {
        if (!sub.firstChild) sub.innerHTML = '<span class="cap-lat"></span><span class="cap-ar" dir="rtl" lang="ar"></span>';
        sub.classList.remove('revealed');
        fill(sub, tail(text));
        sub.hidden = false;
      }
      if (final) cur[who] = null;
    };
    box.onclick = e => { const c = e.target.closest('.cap'); if (c) c.classList.toggle('revealed'); };
    sub.onclick = () => sub.classList.toggle('revealed');

    const ui = {
      status: s => { status.textContent = s; },
      mode: m => {
        const label = { speaking: 'Il parle…', listening: t.turn === 'manual' ? 'À toi : appuie sur 🎙️ pour parler' : 'À toi, prends ton temps 🎙️', talking: 'Je t\'écoute… ré-appuie quand tu as fini', thinking: 'Il réfléchit…', idle: 'Prêt' }[m];
        if (m === 'talking') m = 'listening';
        avatar && avatar.setMode(m);
        if (label && status.dataset.m !== label) { status.textContent = label; status.dataset.m = label; }
      },
      speakLevel: v => avatar && avatar.setSpeakLevel(v),
      listenLevel: v => { meter.style.width = Math.min(100, v * 100) + '%'; avatar && avatar.setListenLevel(Math.min(1, v)); },
      tutorLine: (txt, fin) => line('tutor', txt, fin),
      userLine: (txt, fin) => line('user', txt, fin),
      result: (it, ok) => {
        const chip = document.querySelector(`[data-wid="${CSS.escape(it.id)}"]`);
        if (chip) { chip.classList.remove('ok', 'ko'); chip.classList.add(ok ? 'ok' : 'ko'); }
      },
      added: it => U.toast(`🃏 Ajouté à tes cartes : ${it.dz}`),
      talk: on => {
        const b = $('[data-a=talk]');
        b.classList.toggle('on', on);
        b.textContent = on ? '✅ J\'ai fini, à toi' : '🎙️ Appuie pour parler';
      },
      activity: a => {
        $('#prof-activity').hidden = !a;
        $('#activity-name').textContent = a ? `🎲 Jeu en cours : ${a.name}` : '';
      },
      ended: stats => showSummary(stats),
      stopped: stats => showSummary(stats),
      error: msg => { U.toast(msg, 5000); status.textContent = msg; endUi(); },
    };

    function endUi() {
      $('#prof-live').hidden = true;
      $('#prof-setup').hidden = false;
      $('#prof-activity').hidden = true;
      sub.hidden = true;
      ui.talk(false);
      avatar && avatar.setMode('idle');
      meter.style.width = '0%';
      session = null;
    }

    function showSummary(stats) {
      const res = Object.values(stats.results || {});
      const ko = res.filter(r => !r.ok);
      $('#prof-summary').innerHTML = `<section class="card prof-sum">
        <div class="eyebrow">Bilan de la séance</div>
        <div class="flash-stats">
          <div><b>${stats.minutes || Math.max(1, Math.round((Date.now() - stats.started) / 60000))}</b><span>minutes</span></div>
          <div><b>${stats.userTurns}</b><span>fois où tu as parlé</span></div>
          <div><b>${stats.ok}/${stats.tries}</b><span>mots du jour réussis</span></div>
          <div><b>${stats.added.length}</b><span>cartes ajoutées</span></div>
        </div>
        ${stats.bilan ? `<p>${U.esc(stats.bilan)}</p>` : ''}
        ${stats.phrases && stats.phrases.length ? `<div class="eyebrow">Phrases à retenir</div><ul>${stats.phrases.map(p => `<li><b>${U.esc(p)}</b></li>`).join('')}</ul>` : ''}
        ${ko.length ? `<p class="muted sm">À retravailler (déjà reprogrammés dans tes révisions) : ${ko.map(r => `<b>${U.esc(r.dz)}</b>`).join(', ')}</p>` : ''}
        <div class="row"><a class="btn primary" href="#/flash">🃏 Réviser en flashcards</a><button class="btn ghost" data-a="again">🔁 Nouvelle séance</button></div>
      </section>`;
      $('[data-a=again]').onclick = () => { $('#prof-summary').innerHTML = ''; };
      endUi();
      $('#prof-summary').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    $('[data-a=start]').onclick = async () => {
      if (!set.geminiKey) return;
      box.innerHTML = '';
      cur = { tutor: null, user: null };
      $('#prof-summary').innerHTML = '';
      $$('.word-chip').forEach(c => c.classList.remove('ok', 'ko'));
      sub.innerHTML = '';
      sub.hidden = true;
      session = Tutor.createSession({ key: set.geminiKey, mode: t.mode, voice: t.voice, headphones: t.headphones, turn: t.turn, scene: Tutor.ROLEPLAYS[+t.scene || 0] }, ui);
      $('#prof-setup').hidden = true;
      $('#prof-live').hidden = false;
      try { await session.start(); }
      catch (e) {
        const msg = e && e.name === 'NotAllowedError' ? 'Micro refusé : autorise-le dans le navigateur (icône 🔒 à gauche de l\'adresse).' : 'Impossible de démarrer : ' + (e.message || e);
        ui.error(msg);
      }
    };
    $$('[data-ask]').forEach(b => { b.onclick = () => { if (session && !session.ask(b.dataset.ask)) U.toast('Pas encore connecté…'); }; });
    $('[data-a=cut]').onclick = () => session && session.interrupt();
    $('[data-a=talk]').onclick = () => { if (session && !session.talk(!session.talking)) U.toast('Pas encore connecté…'); };
    let micOff = false;
    $('[data-a=mic]').onclick = e => {
      if (!session) return;
      micOff = !micOff;
      session.pauseMic(micOff);
      e.currentTarget.textContent = micOff ? '🎙️ Micro : coupé' : '🎙️ Micro : ouvert';
    };
    $('[data-a=stop]').onclick = () => {
      if (!session) return;
      // on lui laisse faire le bilan s'il est connecté, sinon on coupe directement
      if (session.ask('end')) {
        status.textContent = 'Il prépare ton bilan…';
        setTimeout(() => { if (session) session.stop(true); }, 12000);
      } else session.stop(true);
    };
  }

  /* ---------- Mode Flashcards ---------- */
  function flash() {
    const o = Object.assign({ scope: 'all', kinds: 'all', dir: 'p', newCount: '20', order: 'course' }, Store.s.settings.flash || {});
    const scopes = [['all', 'Tout'], ['A1', 'A1'], ['A2', 'A2'], ['B1', 'B1'], ['B2', 'B2'], ['seen', 'Déjà vus'], ['leech', 'Durs'], ['perso', 'Perso']];
    const draw = () => {
      const deck = C.deck(o);
      const seen = deck.filter(C.isIntroduced).length;
      const ids = new Set(deck.map(i => i.id));
      const dirs = o.dir === 'mix' ? ['p', 'r'] : [o.dir];
      const due = C.dueCards().filter(cid => ids.has(cid.slice(0, -2)) && dirs.includes(cid.slice(-1))).length;
      const fresh = deck.length - seen;
      const nNew = o.newCount === 'all' ? Math.min(150, fresh) : Math.min(+o.newCount, fresh);
      const chip = (key, val, label) => `<button class="chip ${String(o[key]) === String(val) ? 'on' : ''}" data-k="${key}" data-v="${val}">${label}</button>`;
      view().innerHTML = `<a class="back-link" href="#/cards">‹ Cartes</a>
        <h1 class="page-title">🃏 Flashcards</h1>
        <p class="muted">Recto : la question. Tu cherches, tu retournes, tu te notes. L'algorithme fait revenir chaque carte juste avant que tu l'oublies.</p>
        <section class="card flash-setup">
          <div class="eyebrow">Paquet</div>
          <div class="chips">${scopes.map(([v, l]) => chip('scope', v, l)).join('')}</div>
          <label class="field">Ou une unité précise
            <select data-k="unit"><option value="">—</option>${DZ.units.map(u => `<option value="unit:${u.id}" ${o.scope === 'unit:' + u.id ? 'selected' : ''}>${u.n}. ${U.esc(u.title)}</option>`).join('')}</select></label>
          <div class="eyebrow">Contenu</div>
          <div class="chips">${chip('kinds', 'all', 'Mots + phrases')}${chip('kinds', 'v', 'Mots')}${chip('kinds', 'p', 'Phrases')}</div>
          <div class="eyebrow">Sens</div>
          <div class="chips">${chip('dir', 'p', 'Français → Darija')}${chip('dir', 'r', 'Darija → Français')}${chip('dir', 'mix', 'Mélangé')}</div>
          <div class="eyebrow">Nouvelles cartes par série</div>
          <div class="chips">${chip('newCount', '0', '0')}${chip('newCount', '10', '10')}${chip('newCount', '20', '20')}${chip('newCount', '50', '50')}${chip('newCount', 'all', '🔥 Mode monstre')}</div>
          <div class="eyebrow">Ordre des nouvelles</div>
          <div class="chips">${chip('order', 'course', 'Ordre du parcours')}${chip('order', 'random', 'Au hasard')}</div>
          <div class="flash-stats">
            <div><b>${deck.length}</b><span>cartes</span></div>
            <div><b>${seen}</b><span>déjà vues</span></div>
            <div><b>${due}</b><span>à revoir</span></div>
            <div><b>${nNew}</b><span>nouvelles</span></div>
          </div>
          ${o.newCount === 'all' ? '<p class="callout warn sm">Mode monstre : beaucoup de nouvelles cartes d\'un coup. Ça marche si tu reviens <b>demain</b> pour les réviser, sinon elles s\'envolent. Les révisions passent toujours en premier.</p>' : ''}
          <label class="toggle"><input type="checkbox" data-k="audio" ${Store.s.settings.flashAudio ? 'checked' : ''}> 🎧 Son (lecture de la darija au verso)</label>
          <button class="btn primary huge" data-a="go" ${due + nNew ? '' : ''}>${due + nNew ? `▶︎ Lancer (${due} à revoir + ${nNew} nouvelles)` : '🏋️ Tout est à jour : entraînement libre'}</button>
        </section>
        <p class="muted sm">Raccourcis : <b>Espace</b> pour retourner, <b>1-4</b> pour noter. Sur téléphone : touche la carte, puis glisse → si tu savais, ← si tu as raté.</p>`;
      $$('[data-k][data-v]').forEach(b => { b.onclick = () => { o[b.dataset.k] = b.dataset.v; persist(); draw(); }; });
      $('[data-k=unit]').onchange = e => { if (e.target.value) { o.scope = e.target.value; persist(); draw(); } };
      $('[data-k=audio]').onchange = e => { Store.s.settings.flashAudio = e.target.checked; Store.save(); };
      $('[data-a=go]').onclick = () => Session.start('flash', { flash: { ...o }, audio: !!Store.s.settings.flashAudio });
    };
    const persist = () => { Store.s.settings.flash = { ...o }; Store.save(); };
    draw();
  }

  /* ---------- Profil / stats / réglages ---------- */
  function me() {
    const st = Store.s, set = st.settings;
    const s = C.stats();
    const streak = Store.currentStreak();
    // activité des 12 dernières semaines
    const today = U.dayIndex();
    const days = [];
    for (let d = today - 83; d <= today; d++) days.push({ d, x: (st.log[U.dayKey(d)] || {}).xp || 0 });
    const lvl = x => x === 0 ? 0 : x < 15 ? 1 : x < 40 ? 2 : x < 80 ? 3 : 4;
    let rev = 0, ok = 0;
    for (let d = today - 29; d <= today; d++) { const l = st.log[U.dayKey(d)]; if (l) { rev += l.rev; ok += l.ok; } }
    const voices = Speech.arabicVoices();

    view().innerHTML = `<h1 class="page-title">⚙️ Profil</h1>
      <div class="stat-row">
        <div><b>${streak}🔥</b><span>série</span></div>
        <div><b>${st.streak.best}</b><span>record</span></div>
        <div><b>${st.xp}</b><span>XP total</span></div>
        <div><b>${st.streak.freezes}🧊</b><span>gels</span></div>
      </div>
      <section class="card">
        <div class="eyebrow">Activité (12 semaines)</div>
        <div class="heat">${days.map(x => `<i class="h${lvl(x.x)}" title="${U.dayKey(x.d)} : ${x.x} XP"></i>`).join('')}</div>
        <p class="sm muted">Rétention réelle sur 30 jours : <b>${rev ? Math.round((ok / rev) * 100) + '%' : '—'}</b> (${rev} révisions). Objectif FSRS : ${Math.round(set.retention * 100)} %.</p>
        <p class="sm muted">${s.introduced} éléments vus · ${s.known} connus · ${s.mastered} maîtrisés sur ${s.items}. Niveau estimé : <b>${C.estimatedLevel()}</b>.</p>
      </section>

      <section class="card settings">
        <div class="eyebrow">Réglages</div>
        <label class="field">Écriture
          <select data-s="script"><option value="both">Latin + arabe</option><option value="latin">Latin (arabizi)</option><option value="arabic">Arabe</option></select></label>
        <label class="toggle"><input type="checkbox" data-s="harakat"> Voyelles sur l'arabe (فَتْحَة، كَسْرَة، ضَمَّة…)</label>
        <label class="field">Nouveautés par jour <input type="number" min="0" max="40" data-s="newPerDay"></label>
        <label class="field">Objectif XP quotidien <input type="number" min="10" max="300" step="5" data-s="goalXp"></label>
        <label class="field">Rétention visée <span class="muted sm">(plus haut = plus de révisions)</span>
          <select data-s="retention"><option value="0.85">85 % — moins de révisions</option><option value="0.9">90 % — recommandé</option><option value="0.93">93 %</option><option value="0.95">95 % — béton (beaucoup de révisions)</option></select></label>
        <label class="field">Voix arabe ${voices.length ? '' : '<span class="bad sm">(aucune voix arabe détectée — installe-en une dans Windows : Paramètres › Heure et langue › Voix, ou utilise Edge)</span>'}
          <select data-s="voice"><option value="">Automatique (Algérie si dispo)</option>${voices.map(v => `<option value="${U.esc(v.name)}">${U.esc(v.name)} (${v.lang})</option>`).join('')}</select></label>
        <div class="row"><button class="btn ghost sm" data-a="testvoice">▶︎ Tester la voix</button></div>
        <label class="field">Vitesse de la voix <input type="range" min="0.5" max="1.2" step="0.05" data-s="rate"></label>
        <label class="toggle"><input type="checkbox" data-s="autoplay"> Lecture audio automatique</label>
        <label class="toggle"><input type="checkbox" data-s="silent"> Mode silencieux (dans le métro : pas de son ni de micro)</label>
        <label class="field">Thème <select data-s="theme"><option value="auto">Automatique</option><option value="light">Clair</option><option value="dark">Sombre</option></select></label>
      </section>

      ${Account.enabled ? `<section class="card"><div class="eyebrow">☁️ Ton compte</div>
        <p class="sm">${Account.ready ? `Connecté : <b>${U.esc(Account.email)}</b>. ${Cloud.active ? (Cloud.failed ? '⚠️ La dernière synchro a échoué, elle sera retentée automatiquement.' : '✅ Progression et voix de la famille synchronisées sur tous tes appareils.') : 'Synchro en cours de démarrage…'}` : 'Hors ligne pour le moment : la synchro reprendra dès que possible.'}</p>
        ${Account.ready ? '<button class="btn ghost sm" data-a="logout">Se déconnecter</button>' : ''}</section>` : ''}
      ${Platform.artifact ? `<section class="card"><div class="eyebrow">☁️ Synchro & IA</div>
        <p class="sm">${Cloud.active ? (Cloud.failed ? '⚠️ La dernière synchro a échoué, elle sera retentée automatiquement.' : '✅ Ta progression est synchronisée avec ton compte Claude : ouvre cette page sur ton téléphone ou ton PC, tu retrouves tes cartes et ta série.') : 'La synchro en ligne n\'est pas disponible sur cet appareil (connecte-toi à claude.ai).'}</p>
        <p class="sm muted">Les voix de la famille restent sur l'appareil où tu les as enregistrées (exporte une sauvegarde pour les garder).</p>
        <p class="sm muted">La conversation IA utilise ton compte Claude : pas de clé à configurer.</p></section>` : ''}
      <section class="card settings" ${Platform.artifact ? 'hidden' : ''}>
        <div class="eyebrow">🧑‍🏫 Prof vocal (Gemini)</div>
        <p class="sm muted">Clé de <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. Elle reste dans ce navigateur, n'est envoyée qu'à Google, et n'est jamais incluse dans les sauvegardes ni la synchro.</p>
        <label class="field">Clé API Gemini <input type="password" data-s="geminiKey" placeholder="AIza…" autocomplete="off"></label>
      </section>
      <section class="card settings" ${Platform.artifact ? 'hidden' : ''}>
        <div class="eyebrow">🤖 Conversation IA (optionnel)</div>
        <p class="sm muted">Clé API de <a href="https://console.anthropic.com/" target="_blank" rel="noopener">console.anthropic.com</a>. Elle reste dans ce navigateur et n'est envoyée qu'à Anthropic. Elle n'est jamais incluse dans les sauvegardes.</p>
        <label class="field">Clé API <input type="password" data-s="apiKey" placeholder="sk-ant-..." autocomplete="off"></label>
        <label class="field">Modèle <select data-s="aiModel">${AI.MODELS.map(m => `<option value="${m.id}">${m.label}</option>`).join('')}</select></label>
      </section>

      <section class="card">
        <div class="eyebrow">💾 Sauvegarde</div>
        <p class="sm muted">Ta progression est stockée dans ce navigateur. Exporte-la de temps en temps (inclut les voix de tes parents).</p>
        <div class="row">
          <button class="btn ghost" data-a="export">⬇️ Exporter</button>
          <label class="btn ghost">⬆️ Importer<input type="file" accept="application/json" data-a="import" hidden></label>
          <button class="btn ghost bad" data-a="reset">🗑️ Tout effacer</button>
        </div>
      </section>

      <section class="card why-card">
        <div class="eyebrow">🧠 Pourquoi cette méthode marche</div>
        <details><summary>Répétition espacée (FSRS)</summary><p>La courbe de l'oubli (Ebbinghaus) : on perd l'essentiel d'un mot en quelques jours. Revoir un mot <b>juste avant</b> de l'oublier rend le souvenir plus stable à chaque fois — les intervalles s'allongent (1 j, 3 j, 9 j, 1 mois…). FSRS est l'algorithme le plus précis actuellement : il modélise ta mémoire mot par mot.</p></details>
        <details><summary>Rappel actif</summary><p>Chercher la réponse avant de la voir (même en échouant) renforce bien plus la mémoire que relire (« testing effect »). D'où les cartes français → darija : tu dois produire.</p></details>
        <details><summary>Effet de production</summary><p>Dire un mot à voix haute crée une trace motrice + auditive en plus de la trace visuelle. On s'en souvient nettement mieux que d'un mot lu en silence.</p></details>
        <details><summary>Entrelacement & difficultés désirables</summary><p>Mélanger les types d'exercices et les unités est plus dur sur le moment, mais donne une mémoire plus solide et plus flexible que des blocs répétitifs.</p></details>
        <details><summary>Charge cognitive limitée</summary><p>La mémoire de travail sature vite : 5 à 12 nouveautés par jour maximum, introduites une par une avec son, image et exemple (double codage).</p></details>
        <details><summary>Ancrage émotionnel & contexte réel</summary><p>Un mot utilisé avec ta mère, entendu avec la voix de ton père, associé à un moment vécu, est encodé bien plus profondément. Les missions et le studio famille exploitent ça.</p></details>
        <details><summary>Sommeil & consolidation</summary><p>Le cerveau consolide pendant le sommeil ce qu'il a appris dans la journée. Une petite révision le soir est idéale. Et la régularité (même 2 min) bat les grosses sessions rares.</p></details>
      </section>`;

    $$('[data-s]').forEach(inp => {
      const k = inp.dataset.s;
      if (inp.type === 'checkbox') inp.checked = !!set[k]; else inp.value = set[k];
      inp.onchange = () => {
        let v = inp.type === 'checkbox' ? inp.checked : inp.value;
        if (['newPerDay', 'goalXp', 'rate', 'retention'].includes(k)) v = +v;
        set[k] = v;
        Store.save();
        if (k === 'theme') App.applyTheme();
        if (k === 'apiKey' || k === 'geminiKey') U.toast('Clé enregistrée');
      };
    });
    const lo = $('[data-a=logout]');
    if (lo) lo.onclick = () => U.ask('Te déconnecter de ce navigateur ?', { yes: 'Se déconnecter' }).then(ok => { if (ok) Account.logout(); });
    $('[data-a=testvoice]').onclick = () => Speech.speak('واش راك؟ راني مليح، الحمد لله');
    $('[data-a=export]').onclick = () => Store.exportAll();
    $('[data-a=import]').onchange = async e => {
      try {
        const r = await Store.importAll(e.target.files[0]);
        await Store.loadAudioKeys();
        C.build();
        App.refresh();
        U.toast(r.failedAudio ? `Sauvegarde restaurée ✅ (${r.failedAudio} voix non importées)` : 'Sauvegarde restaurée ✅');
      } catch (err) { U.toast('Import impossible : ' + err.message + '. Rien n\'a été modifié.'); }
    };
    $('[data-a=reset]').onclick = async () => {
      if (!await U.ask('Effacer TOUTE ta progression ? Exporte-la d\'abord si tu veux la garder.', { yes: 'Continuer', danger: true })) return;
      if (!await U.ask('Vraiment sûr ? C\'est définitif.', { yes: 'Tout effacer', danger: true })) return;
      Store.reset(); C.build(); location.hash = '#/home'; App.refresh();
    };
  }

  return { home, units, unit, speak, cards, flash, prof, me, ai, lessonHtml, completeMission, recordModal, addCustomModal, roleplay, passive, shadow, studio, closeOverlay };
})();
