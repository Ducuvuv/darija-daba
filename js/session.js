/* Moteur de session : construit une file d'exercices (révisions espacées + nouveautés
   + oral + mission) et l'affiche plein écran, une tâche à la fois. */
window.Session = (() => {
  let S = null; // session en cours
  const ov = () => document.getElementById('overlay');

  /* ---------- Construction ---------- */
  const today = () => U.dayIndex();

  /* Une seule carte par mot et par jour : si compréhension (|r) et production (|p) sont dues
     ensemble, on garde celle qu'on préfère et on repousse l'autre à demain (« enterrer »,
     comme Anki). Ça évite de revoir le même mot deux fois dans la même session. */
  function bury(list, prefer = 'p') {
    const set = new Set(list);
    return list.filter(cid => {
      const base = cid.slice(0, -2), dir = cid.slice(-1);
      if (dir !== prefer && set.has(base + '|' + prefer)) {
        const c = Store.s.cards[cid];
        if (c) c.due = Math.max(c.due, today() + 1);
        return false;
      }
      return true;
    });
  }

  /* Cartes déjà vues mais pas dues, les plus fragiles d'abord, jamais revues aujourd'hui :
     de l'entraînement libre qui ne modifie pas le planning (sauf en cas d'échec). */
  function practiceCards(filter, n) {
    const d = today();
    return Object.keys(Store.s.cards)
      .filter(cid => {
        const c = Store.s.cards[cid];
        return c.st !== 'new' && !c.susp && !c.grad && c.due > d && U.dayIndex(c.last) !== d && C.itemOfCard(cid) && (!filter || filter(cid));
      })
      .sort((a, b) => SRS.retrievability(C.card(a)) - SRS.retrievability(C.card(b)))
      .slice(0, n);
  }

  function build(mode, opts = {}) {
    if (mode === 'flash') return buildFlash(opts.flash || {});
    const st = Store.s.settings;
    const due = bury(C.dueCards());
    const q = [];
    let newItems = [];
    let reviews = [];
    let drills = 0;
    let unitLesson = null;
    let practice = [];

    const backlogFactor = due.length > 120 ? 0 : due.length > 70 ? 0.5 : 1; // on freine les nouveautés si le retard s'accumule
    const newLeft = Math.max(0, st.newPerDay - C.newToday());

    if (mode === 'daily') {
      reviews = due.slice(0, 60);
      newItems = C.nextNewItems(Math.round(newLeft * backlogFactor));
      drills = 3;
    } else if (mode === 'quick') {
      reviews = due.slice(0, 10);
      const cand = C.nextNewItems(Math.min(3, newLeft));
      newItems = cand.filter(it => Store.s.lessonsRead[it.uid]);
      drills = 1;
    } else if (mode === 'extra') {
      reviews = due.slice(0, 10);
      newItems = C.nextNewItems(5);
      drills = 1;
    } else if (mode === 'metro') {
      reviews = due.slice(0, 30);
      newItems = C.nextNewItems(Math.min(5, Math.round(newLeft * backlogFactor)));
      drills = 2;
      if (reviews.length < 8) {
        // presque rien à réviser : nouveautés + entraînement libre (sans gonfler le planning)
        if (!newItems.length) newItems = C.nextNewItems(3);
        practice = practiceCards(null, 12 - reviews.length);
      }
    } else if (mode === 'review') {
      reviews = due.slice(0, 100);
    } else if (mode === 'speak') {
      reviews = due.filter(c => c.endsWith('|p')).slice(0, 15);
      drills = 10;
    } else if (mode.startsWith('drills:')) {
      const uid = mode.slice(7);
      const u = C.unit(uid);
      U.shuffle(u.drills || []).forEach(d => q.push({ type: 'drill', drill: { ...d, key: `${uid}#${u.drills.indexOf(d)}`, uid } }));
      reviews = due.filter(cid => cid.startsWith(uid + ':') && cid.endsWith('|p')).slice(0, 10);
    } else if (mode.startsWith('unit:')) {
      const uid = mode.slice(5);
      Store.s.focusUnit = uid;
      newItems = C.itemsOf(uid).filter(it => !C.isIntroduced(it)).slice(0, Math.max(8, st.newPerDay));
      reviews = due.slice(0, 15);
      drills = newItems.length ? 2 : 6;
      if (!newItems.length) unitLesson = null;
    }

    const rq = reviews.map(cid => ({ type: 'card', cid })).concat(practice.map(cid => ({ type: 'card', cid, practice: true })));
    // échauffement : quelques révisions avant les nouveautés
    q.push(...rq.splice(0, Math.min(3, rq.length)));
    const lessonDone = new Set();
    for (const it of newItems) {
      const u = C.unit(it.uid);
      if (u && !Store.s.lessonsRead[u.id] && !lessonDone.has(u.id)) {
        q.push({ type: 'lesson', uid: u.id });
        lessonDone.add(u.id);
      }
      q.push({ type: 'learn', id: it.id });
      q.push(...rq.splice(0, 2)); // entrelacement
    }
    q.push(...rq);
    // l'oral réparti dans la session
    const ds = C.pickDrills(drills);
    ds.forEach((d, i) => {
      const pos = Math.round((0.35 + 0.65 * (i + 1) / (ds.length + 1)) * q.length) + i;
      q.splice(Math.max(1, pos), 0, { type: 'drill', drill: d });
    });
    if (unitLesson) q.unshift(unitLesson);
    return q;
  }

  /* Mode Flashcards pur : un paquet choisi (tout, un niveau, une unité…), un sens
     (français → darija, darija → français, mélangé), des cartes recto/verso notées
     avec la répétition espacée. Les nouvelles cartes passent par des « étapes
     d'apprentissage » : ratées, elles reviennent quelques cartes plus loin. */
  function buildFlash(o) {
    const deck = C.deck(o);
    const ids = new Set(deck.map(i => i.id));
    const dirs = o.dir === 'mix' ? ['p', 'r'] : [o.dir === 'r' ? 'r' : 'p'];
    let due = C.dueCards().filter(cid => ids.has(cid.slice(0, -2)) && dirs.includes(cid.slice(-1)));
    due = bury(due, o.dir === 'r' ? 'r' : 'p').slice(0, 300);
    const fresh = deck.filter(i => !C.isIntroduced(i));
    const nNew = o.newCount === 'all' ? 150 : Math.max(0, +o.newCount || 0);
    const news = (o.order === 'random' ? U.shuffle(fresh) : fresh).slice(0, nNew);
    const q = [];
    let di = 0, k = 0;
    const dueTasks = due.map(cid => ({ type: 'card', cid, mode: cid.endsWith('|r') ? 'flip-r' : 'flip-p' }));
    for (const it of news) {
      q.push(...dueTasks.slice(di, di + 2));
      di += 2;
      const dir = o.dir === 'mix' ? (k++ % 2 ? 'r' : 'p') : (o.dir === 'r' ? 'r' : 'p');
      q.push({ type: 'card', cid: it.id + '|' + dir, newItem: true, mode: 'flip-' + dir });
    }
    q.push(...dueTasks.slice(di));
    if (!q.length) {
      // tout est à jour dans ce paquet : entraînement libre sur les cartes les plus fragiles
      practiceCards(cid => ids.has(cid.slice(0, -2)) && dirs.includes(cid.slice(-1)), 25)
        .forEach(cid => q.push({ type: 'card', cid, practice: true, mode: cid.endsWith('|r') ? 'flip-r' : 'flip-p' }));
    }
    return q;
  }

  function start(mode = 'daily', opts = {}) {
    Speech.loadVoices();
    const queue = build(mode, opts);
    if (!queue.length) {
      U.toast(mode === 'review' ? 'Rien à réviser pour l\'instant 🎉' : mode === 'flash' ? 'Ce paquet est vide ou déjà tout revu aujourd\'hui 🎉' : 'Rien à faire ici pour l\'instant 🎉');
      return;
    }
    const m = (mode === 'daily' || mode === 'quick') && C.missionOfDay();
    S = { mode, queue, i: 0, done: 0, ok: 0, xp: 0, t0: Date.now(), again: {}, newCount: 0, mission: !!(m && !m.done), metro: mode === 'metro' || mode === 'flash', flash: mode === 'flash' ? (opts.flash || {}) : null, audio: !!opts.audio };
    ov().hidden = false;
    document.body.classList.add('in-session');
    render();
  }

  function close() {
    Speech.stop();
    Speech.stopListening();
    ov().hidden = true;
    ov().innerHTML = '';
    document.body.classList.remove('in-session');
    document.onkeydown = null;
    S = null;
    Store.save(true);
    App.refresh();
  }

  function insertLater(task, offset) {
    const pos = Math.min(S.queue.length, S.i + 1 + offset);
    S.queue.splice(pos, 0, task);
  }

  function next() {
    S.i++;
    // la mission « vie réelle » arrive toujours en dernier
    if (S.i >= S.queue.length && S.mission) { S.mission = false; S.queue.push({ type: 'mission' }); }
    if (S.i >= S.queue.length) return finish();
    render();
  }

  /* ---------- Rendu ---------- */
  function frame(inner, { tag = '' } = {}) {
    const pct = Math.round((S.i / S.queue.length) * 100);
    const silent = Store.s.settings.silent;
    const soundBtn = S.metro
      ? `<button class="icon-btn ${S.audio ? 'on' : ''}" data-act="audio" title="Écouteurs : son activé/désactivé">${S.audio ? '🎧' : '🔇'}</button>`
      : `<button class="icon-btn ${silent ? 'on' : ''}" data-act="silent" title="Mode silencieux (pas de son ni de micro)">${silent ? '🔇' : '🔊'}</button>`;
    ov().innerHTML = `<div class="session ${S.metro ? 'metro' : ''}">
      <div class="s-head">
        <button class="icon-btn" data-act="close" aria-label="Quitter">✕</button>
        <div class="s-prog"><div style="width:${pct}%"></div></div>
        ${S.metro ? '<span class="metro-badge">🚇</span>' : ''}${soundBtn}
      </div>
      ${tag ? `<div class="s-tag">${tag}</div>` : ''}
      <div class="s-body"></div>
    </div>`;
    const body = ov().querySelector('.s-body');
    if (typeof inner === 'string') body.innerHTML = inner; else body.appendChild(inner);
    ov().querySelector('[data-act=close]').onclick = () => {
      if (S.done < 3) return close();
      U.ask('Quitter la session ? Ta progression est déjà sauvegardée.', { yes: 'Quitter', no: 'Continuer' }).then(ok => { if (ok) close(); });
    };
    const sb = ov().querySelector('[data-act=silent]');
    if (sb) sb.onclick = () => {
      Store.s.settings.silent = !Store.s.settings.silent;
      Store.save();
      Speech.stop();
      render();
    };
    const ab = ov().querySelector('[data-act=audio]');
    if (ab) ab.onclick = () => {
      S.audio = !S.audio;
      Store.s.settings.metroAudio = S.audio;
      Store.save();
      Speech.stop();
      ab.classList.toggle('on', S.audio);
      ab.textContent = S.audio ? '🎧' : '🔇';
    };
    return body;
  }

  function render() {
    const t = S.queue[S.i];
    document.onkeydown = null;
    Speech.stop();
    Speech.stopListening();
    if (t.type === 'learn') return renderLearn(t);
    if (t.type === 'card') return renderCard(t);
    if (t.type === 'drill') return renderDrill(t);
    if (t.type === 'lesson') return renderLesson(t);
    if (t.type === 'mission') return renderMission(t);
    next();
  }

  function keys(map) {
    document.onkeydown = e => {
      if (e.target.matches('input, textarea, select') || document.querySelector('.modal-back')) return;
      const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '');
      const f = map[e.key] || map[e.code] || (m && map[m[1]]);
      if (f) { e.preventDefault(); f(); }
    };
  }

  // son : coupé en mode silencieux, et en mode métro sans écouteurs ; micro : jamais dans le métro
  const soundOn = () => !Store.s.settings.silent && (!S || !S.metro || S.audio);
  const micOn = () => !Store.s.settings.silent && !(S && S.metro);
  const isSilent = () => !soundOn();
  const autoplay = () => Store.s.settings.autoplay && !isSilent();

  function playBtns(x) {
    if (isSilent()) return '';
    const id = x.id ? `data-play-item="${U.esc(x.id)}"` : `data-say="${U.esc(x.ar || x.dz)}"`;
    return `<div class="play-row">
      <button class="btn ghost sm" ${id}>▶︎ Écouter</button>
      <button class="btn ghost sm" ${id} data-rate="0.6">🐢 Lent</button>
      ${x.id && Store.hasAudio(x.id) ? '<span class="pill">🎙️ voix de la famille</span>' : ''}
    </div>`;
  }

  function extras(it) {
    let h = '';
    if (it.note) h += `<div class="note">💡 ${U.md(it.note)}</div>`;
    if (it.mn) h += `<div class="note mn">🧠 <b>Astuce mémoire :</b> ${U.md(it.mn)}</div>`;
    if (it.ex) h += `<div class="ex-line"><button class="mini-play" data-say="${U.esc(it.ex.ar)}">▶︎</button><div>${C.dzHtml(it.ex, 'sm')}<div class="fr sm">${U.esc(it.ex.fr)}</div></div></div>`;
    return h;
  }

  /* --- Nouvel item --- */
  function renderLearn(t) {
    const it = C.item(t.id);
    if (!it) return next();
    const kindLabel = it.kind === 'p' ? 'Nouvelle phrase' : 'Nouveau mot';
    const body = frame(`<div class="task learn">
      ${it.emoji ? `<div class="big-emoji">${U.esc(it.emoji)}</div>` : ''}
      <div class="dz-big">${C.dzHtml(it)}</div>
      <div class="fr-big">${U.esc(it.fr)}</div>
      ${playBtns(it)}
      ${extras(it)}
      <div class="say-it">
        <div class="say-title">${micOn() ? '🗣️ Répète-le à voix haute <span class="muted">(le dire grave 2× mieux la mémoire que le lire)</span>' : '🤫 Articule-le 2 fois en silence <span class="muted">(bouger les lèvres garde une partie de l’effet « dire à voix haute »)</span>'}</div>
        <div class="mic-slot"></div>
      </div>
      <div class="actions"><button class="btn primary big" data-act="next">${micOn() ? 'Je l’ai dit ✓ Suivant' : 'Mémorisé ✓ Suivant'}</button></div>
    </div>`, { tag: `✨ ${kindLabel} · ${U.esc(C.unit(it.uid)?.title || 'Perso')}` });
    if (micOn()) body.querySelector('.mic-slot').appendChild(Speech.micWidget(C.forms(it), score => { if (score >= 0.5) gainXp(1); }));
    let went = false;
    const go = () => {
      if (went) return;
      went = true;
      introduce(it);
      // un seul rappel rapproché (production, ~4 cartes plus loin) ; la compréhension revient demain
      insertLater({ type: 'card', cid: it.id + '|p', first: true }, 4);
      next();
    };
    body.querySelector('[data-act=next]').onclick = go;
    keys({ Enter: go, Space: go });
    if (autoplay()) setTimeout(() => Speech.play(it), 250);
  }

  /* Crée les deux cartes d'un item. Celle qu'on étudie maintenant est due aujourd'hui,
     sa sœur demain (pas deux fois le même mot le même jour). */
  function introduce(it, study = 'p') {
    if (Store.s.introduced[it.id] !== undefined) return;
    Store.s.introduced[it.id] = U.dayIndex();
    const other = study === 'p' ? 'r' : 'p';
    Store.s.cards[it.id + '|' + study] = SRS.newCard();
    Store.s.cards[it.id + '|' + other] = { ...SRS.newCard(), due: U.dayIndex() + 1 };
    Store.today().neu++;
    S.newCount++;
    gainXp(2);
  }

  /* --- Carte (révision) --- */
  function chooseMode(t, it, card) {
    const dir = t.cid.endsWith('|r') ? 'r' : 'p';
    const words = it.dz.replace(/[?!.,…«»—–;:]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    const young = !card || card.st === 'new' || card.S < 3;
    if (dir === 'r') {
      if (t.first) return 'mcq-r';
      if (young && Math.random() < 0.4) return 'mcq-r';
      return 'flip-r';
    }
    if (!micOn()) {
      // sans micro : on varie les formes de rappel silencieux
      if (t.first || (young && Math.random() < 0.4)) return 'mcq-p';
      const r = Math.random();
      if (it.kind !== 'v' && words >= 3 && words <= 9 && r < 0.35) return 'build';
      if (r < 0.65 && it.dz.length <= 45) return 'type';
      return 'flip-p';
    }
    if (!t.first && it.kind !== 'v' && words >= 3 && words <= 9 && card && card.S >= 2 && Math.random() < 0.25) return 'build';
    return 'flip-p';
  }

  function renderCard(t) {
    const it = C.itemOfCard(t.cid);
    if (it && t.newItem && !Store.s.cards[t.cid]) introduce(it, t.cid.slice(-1));
    const card = Store.s.cards[t.cid];
    if (!it || !card) return next();
    const mode = t.mode || chooseMode(t, it, card);
    t.mode = mode;
    if (mode === 'flip-r') return flipR(t, it, card);
    if (mode === 'flip-p') return flipP(t, it, card);
    if (mode === 'mcq-r') return mcq(t, it, 'r');
    if (mode === 'mcq-p') return mcq(t, it, 'p');
    if (mode === 'build') return buildTask(t, it);
    if (mode === 'type') return typeTask(t, it);
  }

  function ratingBar(t, card, suggested) {
    const pv = SRS.preview(card, Store.s.settings.retention);
    const labels = ['Raté', 'Dur', 'Bien', 'Facile'];
    const cls = ['again', 'hard', 'good', 'easy'];
    return `<div class="rating">${labels.map((l, k) => `<button class="rate ${cls[k]} ${suggested === k + 1 ? 'sug' : ''}" data-g="${k + 1}">
      <span>${l}</span><small>${k === 0 ? 'à revoir' : U.fmtInterval(pv[k])}</small><kbd>${k + 1}</kbd></button>`).join('')}</div>`;
  }

  function tapToFlip(body, show) {
    if (!S.metro) return;
    body.onclick = e => { if (!e.target.closest('button, input, a, details')) show(); };
  }

  /* Glisser à droite = « Bien », à gauche = « Raté » (pratique d'une main dans le métro). */
  function swipe(onLeft, onRight) {
    const el = ov().querySelector('.s-body');
    let x0 = null, y0 = null;
    el.ontouchstart = e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; };
    el.ontouchend = e => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        const task = el.querySelector('.task');
        if (task) task.classList.add(dx > 0 ? 'fly-right' : 'fly-left');
        setTimeout(dx > 0 ? onRight : onLeft, 160);
      }
    };
  }

  function bindRating(body, t) {
    const rate = g => grade(t, g);
    swipe(() => rate(1), () => rate(3));
    if ('ontouchstart' in window) body.querySelector('.rating')?.insertAdjacentHTML('beforeend', '<div class="swipe-hint">← glisse : raté · su : glisse →</div>');
    body.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => rate(+b.dataset.g); });
    keys({ 1: () => rate(1), 2: () => rate(2), 3: () => rate(3), 4: () => rate(4), Space: () => rate(3), Enter: () => rate(3) });
  }

  function recordLink(it) {
    return `<button class="link-btn" data-record="${U.esc(it.id)}">🎙️ ${Store.hasAudio(it.id) ? 'Réenregistrer' : 'Faire enregistrer par Yemma/Baba'}</button>`;
  }

  function cardTag(t, base) {
    if (t.newItem && !t.seen) return '✨ Nouvelle carte' + (S.flash ? ' · ' + (t.cid.endsWith('|r') ? 'Darija → Français' : 'Français → Darija') : '');
    if (t.practice) return '🏋️ Entraînement libre';
    return S.flash ? '🃏 ' + (t.cid.endsWith('|r') ? 'Darija → Français' : 'Français → Darija') : base;
  }

  function flipR(t, it, card) {
    const body = frame(`<div class="task">
      <div class="prompt-label">Qu'est-ce que ça veut dire ?</div>
      <div class="dz-big">${C.dzHtml(it)}</div>
      ${playBtns(it)}
      <div class="back" hidden>
        ${it.emoji ? `<div class="big-emoji sm">${U.esc(it.emoji)}</div>` : ''}
        <div class="fr-big">${U.esc(it.fr)}</div>
        ${extras(it)}
        ${recordLink(it)}
      </div>
      <div class="actions front-act"><button class="btn primary big" data-act="show">Voir la réponse <kbd>espace</kbd></button></div>
      <div class="rate-slot"></div>
    </div>`, { tag: cardTag(t, '👂 Compréhension') });
    const show = () => {
      if (!body.querySelector('.front-act')) return;
      body.querySelector('.back').hidden = false;
      body.querySelector('.front-act').remove();
      body.querySelector('.rate-slot').innerHTML = ratingBar(t, card);
      bindRating(body, t);
    };
    body.querySelector('[data-act=show]').onclick = show;
    tapToFlip(body, show);
    keys({ Space: show, Enter: show });
    if (autoplay()) setTimeout(() => Speech.play(it), 200);
  }

  function flipP(t, it, card) {
    let suggested = 0;
    const body = frame(`<div class="task">
      <div class="prompt-label">${micOn() ? 'Dis-le en darija 🗣️' : S.flash ? 'Comment on dit en darija ? 🤔' : 'Dis-le dans ta tête (ou chuchote) 🤫'}</div>
      ${it.emoji ? `<div class="big-emoji">${U.esc(it.emoji)}</div>` : ''}
      <div class="fr-big">${U.esc(it.fr)}</div>
      ${it.kind === 'v' && it.note && /fém|masc/i.test(it.note) ? '' : ''}
      <div class="mic-slot"></div>
      <div class="back" hidden>
        <div class="dz-big">${C.dzHtml(it)}</div>
        ${playBtns(it)}
        ${extras(it)}
        ${recordLink(it)}
      </div>
      <div class="actions front-act"><button class="btn primary big" data-act="show">Voir la réponse <kbd>espace</kbd></button></div>
      <div class="rate-slot"></div>
    </div>`, { tag: cardTag(t, '🗣️ Production orale') });
    const show = () => {
      if (!body.querySelector('.front-act')) return;
      body.querySelector('.back').hidden = false;
      body.querySelector('.front-act').remove();
      body.querySelector('.rate-slot').innerHTML = ratingBar(t, card, suggested);
      bindRating(body, t);
      if (autoplay()) Speech.play(it);
    };
    if (micOn()) {
      body.querySelector('.mic-slot').appendChild(Speech.micWidget(C.forms(it), score => {
        suggested = score >= 0.75 ? 3 : score >= 0.5 ? 2 : 1;
        if (score >= 0.5) { Store.today().speak++; gainXp(1); }
        setTimeout(show, 600);
      }, { label: 'Appuie, dis-le, puis vérifie' }));
    }
    body.querySelector('[data-act=show]').onclick = show;
    tapToFlip(body, show);
    keys({ Space: show, Enter: show });
  }

  function distractors(it, field, n = 3) {
    const sameKind = C.items.filter(x => x.id !== it.id && x.kind === it.kind && x[field] && x[field] !== it[field]);
    const sameUnit = sameKind.filter(x => x.uid === it.uid);
    const any = C.items.filter(x => x.id !== it.id && x[field] && x[field] !== it[field]);
    const pool = U.shuffle(sameUnit).concat(U.shuffle(sameKind), U.sample(any, 40));
    const out = [];
    for (const x of pool) {
      if (out.length >= n) break;
      if (!out.some(o => o[field] === x[field])) out.push(x);
    }
    return out;
  }

  function mcq(t, it, dir) {
    const opts = U.shuffle([it, ...distractors(it, dir === 'r' ? 'fr' : 'dz')]);
    const listenOnly = dir === 'r' && !isSilent() && Store.s.settings.autoplay && Math.random() < 0.5 && !t.first;
    const body = frame(`<div class="task">
      <div class="prompt-label">${dir === 'r' ? (listenOnly ? 'Écoute : ça veut dire…' : 'Ça veut dire…') : 'Comment on dit…'}</div>
      ${dir === 'r'
        ? `${listenOnly ? '<div class="listen-hero"><button class="btn round" data-play-item="' + U.esc(it.id) + '">🔊</button></div>' : `<div class="dz-big">${C.dzHtml(it)}</div>${playBtns(it)}`}`
        : `${it.emoji ? `<div class="big-emoji">${U.esc(it.emoji)}</div>` : ''}<div class="fr-big">${U.esc(it.fr)}</div>`}
      <div class="choices">${opts.map((o, k) => `<button class="choice" data-k="${k}"><kbd>${k + 1}</kbd> ${dir === 'r' ? U.esc(o.fr) : C.dzHtml(o, 'sm')}</button>`).join('')}</div>
      <div class="feedback"></div>
    </div>`, { tag: dir === 'r' ? '👂 Compréhension' : '🧩 Choix' });
    let answered = false;
    const pick = k => {
      if (answered || k >= opts.length) return;
      answered = true;
      const right = opts[k] === it;
      body.querySelectorAll('.choice').forEach((b, j) => {
        b.disabled = true;
        if (opts[j] === it) b.classList.add('right');
        else if (j === k) b.classList.add('wrong');
      });
      const fb = body.querySelector('.feedback');
      fb.innerHTML = `${right ? '<div class="good big-fb">✅ Exact !</div>' : '<div class="bad big-fb">❌ Pas cette fois</div>'}
        <div class="reveal">${C.dzHtml(it)} <span class="fr">= ${U.esc(it.fr)}</span></div>
        <div class="actions"><button class="btn primary big" data-act="next">Continuer <kbd>espace</kbd></button></div>`;
      const cont = () => grade(t, right ? 3 : 1);
      fb.querySelector('[data-act=next]').onclick = cont;
      keys({ Space: cont, Enter: cont });
      if (!isSilent()) Speech.play(it);
    };
    body.querySelectorAll('.choice').forEach(b => { b.onclick = () => pick(+b.dataset.k); });
    keys({ 1: () => pick(0), 2: () => pick(1), 3: () => pick(2), 4: () => pick(3) });
    if (listenOnly || (dir === 'r' && autoplay())) setTimeout(() => Speech.play(it), 200);
  }

  function buildTask(t, it) {
    const words = it.dz.replace(/[?!.,…«»—–;:]/g, ' ').trim().split(/\s+/).filter(Boolean);
    let tiles = U.shuffle(words.map((w, i) => ({ w, i })));
    if (tiles.every((x, k) => x.i === k)) tiles = tiles.reverse();
    const chosen = [];
    const body = frame(`<div class="task">
      <div class="prompt-label">Remets dans l'ordre</div>
      <div class="fr-big">${U.esc(it.fr)}</div>
      <div class="build-answer"></div>
      <div class="build-tiles"></div>
      <div class="feedback"></div>
      <div class="actions check-act"><button class="btn primary big" data-act="check">Vérifier</button></div>
    </div>`, { tag: '🧱 Construis la phrase' });
    const ans = body.querySelector('.build-answer'), pool = body.querySelector('.build-tiles');
    const draw = () => {
      ans.innerHTML = chosen.map((x, k) => `<button class="tile in" data-c="${k}">${U.esc(x.w)}</button>`).join('') || '<span class="muted">Touche les mots dans l\'ordre…</span>';
      pool.innerHTML = tiles.map((x, k) => `<button class="tile" data-t="${k}">${U.esc(x.w)}</button>`).join('');
      ans.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => { tiles.push(chosen.splice(+b.dataset.c, 1)[0]); draw(); }; });
      pool.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => { chosen.push(tiles.splice(+b.dataset.t, 1)[0]); draw(); }; });
    };
    draw();
    const check = () => {
      if (tiles.length) return U.toast('Utilise tous les mots');
      const right = chosen.map(x => x.w).join(' ') === words.join(' ');
      body.querySelector('.check-act').remove();
      const fb = body.querySelector('.feedback');
      fb.innerHTML = `${right ? '<div class="good big-fb">✅ Parfait !</div>' : '<div class="bad big-fb">❌ Presque — voici l\'ordre :</div>'}
        <div class="reveal">${C.dzHtml(it)}</div>${playBtns(it)}
        <div class="actions"><button class="btn primary big" data-act="next">Continuer</button></div>`;
      const cont = () => grade(t, right ? 3 : 1);
      fb.querySelector('[data-act=next]').onclick = cont;
      keys({ Space: cont, Enter: cont });
      if (!isSilent()) Speech.play(it);
    };
    body.querySelector('[data-act=check]').onclick = check;
  }

  function typeTask(t, it) {
    const body = frame(`<div class="task">
      <div class="prompt-label">Écris-le en darija</div>
      ${it.emoji ? `<div class="big-emoji">${U.esc(it.emoji)}</div>` : ''}
      <div class="fr-big">${U.esc(it.fr)}</div>
      <input class="type-in" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="en lettres latines…" enterkeyhint="done">
      <div class="muted sm center">3 = ع · 7 = ح · 9 = ق · gh = غ · kh = خ · ch = ش</div>
      <div class="feedback"></div>
      <div class="actions check-act"><button class="btn ghost" data-act="idk">Je sèche</button><button class="btn primary big" data-act="check">Vérifier</button></div>
    </div>`, { tag: '⌨️ Écris-le' });
    const inp = body.querySelector('.type-in');
    setTimeout(() => inp.focus(), 50);
    // comparaison tolérante : ponctuation, « ou »/« u », schwa, 7/h, 9/q et lettres doublées ignorés
    const norm = x => U.normLatin(x).replace(/[^a-z0-9]/g, '').replace(/ou/g, 'u').replace(/e/g, '')
      .replace(/7/g, 'h').replace(/9/g, 'q').replace(/dj/g, 'j').replace(/(.)\1+/g, '$1');
    let done = false;
    const check = giveUp => {
      if (done) return;
      done = true;
      const typed = inp.value.trim();
      const answers = [it.dz, it.alt, ...it.dz.split(/\s*[\/]\s*/), (Store.s.variants || {})[it.id]].filter(Boolean);
      const score = giveUp || !typed ? 0 : Math.max(...answers.map(a => U.ratio(norm(typed), norm(a))));
      let g = score >= 0.92 ? 3 : score >= 0.7 ? 2 : 1;
      inp.disabled = true;
      body.querySelector('.check-act').remove();
      const fb = body.querySelector('.feedback');
      fb.innerHTML = `${g === 3 ? '<div class="good big-fb">✅ Exact !</div>' : g === 2 ? '<div class="meh big-fb">👌 Presque !</div>' : '<div class="bad big-fb">❌ La réponse :</div>'}
        <div class="reveal">${C.dzHtml(it)}</div>${playBtns(it)}${extras(it)}
        <div class="actions">${g < 3 ? '<button class="btn ghost" data-act="mine">C’était juste (faute de frappe)</button>' : ''}<button class="btn primary big" data-act="next">Continuer</button></div>`;
      if (soundOn()) Speech.play(it);
      const cont = () => grade(t, g);
      fb.querySelector('[data-act=next]').onclick = cont;
      const mine = fb.querySelector('[data-act=mine]');
      if (mine) mine.onclick = () => { g = 3; cont(); };
      setTimeout(() => keys({ Enter: cont }), 50);
    };
    body.querySelector('[data-act=check]').onclick = () => check(false);
    body.querySelector('[data-act=idk]').onclick = () => check(true);
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); check(false); } };
  }

  function grade(t, g) {
    if (!S || t.graded) return;
    t.graded = true;
    t.seen = true;
    const card = Store.s.cards[t.cid];
    if (!card) return next();
    // entraînement libre : un succès ne change pas le planning, un échec si
    if (!(t.practice && g > 1)) {
      const nc = SRS.schedule(card, g, Store.s.settings.retention);
      // la carte de compréhension « diplôme » une fois solide : la production l'entretient ensuite
      if (t.cid.endsWith('|r') && g >= 3 && nc.S >= 10 && Store.s.cards[t.cid.replace(/\|r$/, '|p')]) nc.grad = true;
      Store.s.cards[t.cid] = nc;
    }
    const log = Store.today();
    log.rev++;
    S.done++;
    if (g > 1) { log.ok++; S.ok++; }
    gainXp(g > 1 ? 2 : 1);
    // étapes d'apprentissage : une carte ratée (ou nouvelle jugée « Dur ») revient un peu plus loin
    const relearn = g === 1 || (S.flash && g === 2 && (card.st === 'new' || card.st === 'learning'));
    if (relearn) {
      S.again[t.cid] = (S.again[t.cid] || 0) + 1;
      const max = S.flash ? 4 : 2;
      if (S.again[t.cid] <= max) {
        const mode = S.flash ? t.mode : (t.mode === 'flip-p' || t.mode === 'build' || t.mode === 'type' ? 'flip-p' : null);
        insertLater({ type: 'card', cid: t.cid, mode, seenBefore: true }, S.flash ? 4 + (S.again[t.cid] % 3) : 4);
      }
    }
    Store.save();
    next();
  }

  function gainXp(n) {
    if (S) S.xp += n;
    Store.addXp(n);
  }

  /* --- Consigne orale (drill) --- */
  function renderDrill(t) {
    const d = t.drill;
    const u = C.unit(d.uid);
    let score = -1;
    const body = frame(`<div class="task">
      <div class="prompt-label">${micOn() ? 'Situation — dis-le en darija 🗣️' : 'Situation — formule-la dans ta tête 🤫'}</div>
      <div class="fr-big situation">${U.esc(d.fr)}</div>
      ${d.hint ? `<button class="link-btn" data-act="hint">💡 Un indice</button><div class="hint" hidden>${U.esc(d.hint)}</div>` : ''}
      <div class="mic-slot"></div>
      <div class="back" hidden>
        <div class="dz-big">${C.dzHtml({ dz: d.dz[0], ar: d.ar })}</div>
        ${d.dz.length > 1 ? `<div class="muted sm">Aussi accepté : ${d.dz.slice(1).map(U.esc).join(' · ')}</div>` : ''}
        ${playBtns({ dz: d.dz[0], ar: d.ar })}
      </div>
      <div class="actions front-act"><button class="btn primary big" data-act="show">Voir la réponse</button></div>
      <div class="actions after" hidden>
        <button class="btn bad-btn" data-ok="0">✗ À retravailler</button>
        <button class="btn good-btn" data-ok="1">✓ Je l'avais</button>
      </div>
    </div>`, { tag: `🎯 Oral · ${U.esc(u ? u.title : '')}` });
    const hb = body.querySelector('[data-act=hint]');
    if (hb) hb.onclick = () => { body.querySelector('.hint').hidden = false; hb.remove(); };
    const show = () => {
      if (!body.querySelector('.front-act')) return;
      body.querySelector('.front-act').remove();
      body.querySelector('.back').hidden = false;
      body.querySelector('.after').hidden = false;
      if (score >= 0.75) body.querySelector('[data-ok="1"]').classList.add('sug');
      if (!isSilent()) Speech.speak(d.ar);
    };
    let answered = false;
    const done = ok => {
      if (answered) return;
      answered = true;
      const st = Store.s.drills[d.key] || { ok: 0, n: 0, last: 0 };
      st.n++; if (ok) st.ok++;
      st.last = U.dayIndex();
      Store.s.drills[d.key] = st;
      Store.today().speak++;
      S.done++; if (ok) S.ok++;
      gainXp(ok ? 4 : 1);
      next();
    };
    if (micOn()) body.querySelector('.mic-slot').appendChild(Speech.micWidget([...d.dz, d.ar], s => { score = s; setTimeout(show, 600); }));
    body.querySelector('[data-act=show]').onclick = show;
    body.querySelectorAll('[data-ok]').forEach(b => { b.onclick = () => done(b.dataset.ok === '1'); });
    keys({ Space: show, Enter: show });
  }

  /* --- Leçon --- */
  function renderLesson(t) {
    const u = C.unit(t.uid);
    const body = frame(`<div class="task lesson-task">
      <div class="unit-hero"><span class="unit-emoji">${u.emoji}</span><div><div class="muted sm">Unité ${u.n} · ${u.level}</div><h2>${U.esc(u.title)}</h2><div class="goal">🎯 ${U.esc(u.goal)}</div></div></div>
      <div class="lesson">${Views.lessonHtml(u)}</div>
      <div class="actions sticky-act"><button class="btn primary big" data-act="next">J'ai capté, on pratique →</button></div>
    </div>`, { tag: '📖 Mini-cours' });
    body.querySelector('[data-act=next]').onclick = () => {
      Store.s.lessonsRead[u.id] = U.dayIndex();
      gainXp(3);
      next();
    };
  }

  /* --- Mission vie réelle --- */
  function renderMission() {
    const m = C.missionOfDay();
    const body = frame(`<div class="task mission-task">
      <div class="big-emoji">🏡</div>
      <div class="prompt-label">Ta mission du jour avec la famille</div>
      <div class="mission-text">${U.md(m.text)}</div>
      <p class="muted sm">Utiliser un mot en vrai, avec des émotions et des gens que tu aimes, l'ancre beaucoup plus fort que n'importe quelle carte.</p>
      <div class="actions col">
        <button class="btn primary big" data-act="later">👍 Je le fais aujourd'hui</button>
        <button class="btn good-btn" data-act="done">✅ C'est déjà fait</button>
        <button class="link-btn" data-act="other">🔄 Une autre mission</button>
      </div>
    </div>`, { tag: '🎯 Mission' });
    body.querySelector('[data-act=later]').onclick = next;
    body.querySelector('[data-act=done]').onclick = () => { Views.completeMission(); next(); };
    body.querySelector('[data-act=other]').onclick = () => { C.missionOfDay(true); renderMission(); };
  }

  /* --- Fin --- */
  function finish() {
    Speech.stop();
    Speech.stopListening();
    document.onkeydown = null;
    const mins = Math.max(1, Math.round((Date.now() - S.t0) / 60000));
    const acc = S.done ? Math.round((S.ok / S.done) * 100) : 100;
    const log = Store.today();
    log.min = (log.min || 0) + mins;
    Store.save(true);
    const tomorrow = Object.values(Store.s.cards).filter(c => c.due === U.dayIndex() + 1).length;
    const streak = Store.currentStreak();
    const msg = acc >= 90 ? 'Machi normal ! 🔥' : acc >= 70 ? 'Sa7a, c\'est du solide 💪' : 'C\'est en se trompant qu\'on retient le mieux 🧠';
    frame(`<div class="task finish">
      <div class="big-emoji">🎉</div>
      <h2>${msg}</h2>
      <div class="finish-grid">
        <div><b>${S.done}</b><span>exercices</span></div>
        <div><b>${acc}%</b><span>réussite</span></div>
        <div><b>+${S.xp}</b><span>XP</span></div>
        <div><b>${streak}🔥</b><span>jours de suite</span></div>
      </div>
      ${S.newCount ? `<p>✨ <b>${S.newCount}</b> nouveaux éléments dans ta mémoire.</p>` : ''}
      <p class="muted">${S.flash ? '🃏 Les cartes ratées reviendront plus tôt, les faciles plus tard : laisse faire l’algorithme. ' : S.metro ? '🚇 Ce soir à la maison, ressors à voix haute 2 ou 3 mots vus dans le métro : ça les fixe pour de bon. ' : ''}Demain : ~${tomorrow} révisions prévues. ${new Date().getHours() >= 19 ? '😴 Le sommeil de cette nuit va consolider ce que tu viens de voir.' : '🌙 Une mini-révision le soir avant de dormir booste la consolidation.'}</p>
      <div class="actions col">
        <button class="btn primary big" data-act="more">${S.flash ? '🃏 Série suivante' : S.metro ? '🚇 Encore une série' : '⚡ Encore 2 minutes'}</button>
        ${!Platform.artifact ? '<button class="btn ghost" data-act="prof">🧑‍🏫 5 min à l’oral avec ton prof</button>' : ''}
        <button class="btn ghost" data-act="close">Terminer</button>
      </div>
    </div>`, { tag: 'Session terminée' });
    const pb = ov().querySelector('[data-act=prof]');
    if (pb) pb.onclick = () => { close(); location.hash = '#/prof'; };
    S.i = S.queue.length;
    ov().querySelector('.s-prog div').style.width = '100%';
    ov().querySelector('[data-act=more]').onclick = () => {
      const m = S.flash ? 'flash' : S.metro ? 'metro' : 'quick', audio = S.audio, flash = S.flash;
      close();
      setTimeout(() => start(m, { audio, flash }), 50);
    };
    ov().querySelector('.task [data-act=close]').onclick = close;
    keys({ Enter: close });
  }

  function startMetro() {
    const last = !!Store.s.settings.metroAudio;
    const m = U.el(`<div class="modal-back"><div class="modal center">
      <div class="big-emoji">🚇</div>
      <h3>Mode métro</h3>
      <p class="muted">Zéro micro. Touche la carte pour la retourner, puis <b>glisse → si tu savais</b>, <b>← si tu as raté</b>. Réponses dans ta tête, à taper ou à remettre dans l’ordre.</p>
      <div class="actions col">
        <button class="btn ${last ? 'primary' : 'ghost'} big" data-a="1">🎧 J’ai des écouteurs (avec le son)</button>
        <button class="btn ${last ? 'ghost' : 'primary'} big" data-a="0">🔇 Tout en silence</button>
      </div>
    </div></div>`);
    document.body.appendChild(m);
    m.onclick = e => {
      if (e.target === m) return m.remove();
      const b = e.target.closest('[data-a]');
      if (!b) return;
      m.remove();
      Store.s.settings.metroAudio = b.dataset.a === '1';
      Store.save();
      start('metro', { audio: Store.s.settings.metroAudio });
    };
  }

  return { start, startMetro, close, get active() { return !!S; } };
})();
