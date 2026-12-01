/* Écrans des podcasts : liste des séries, une série, un épisode (lecteur + texte synchronisé). */
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const view = () => document.getElementById('view');
  const fmt = s => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const noTags = s => String(s || '').replace(/<[^>]*>/g, '').replace(/\s{2,}/g, ' ').trim();
  let offJob = null, offTick = null;
  const cleanup = () => { if (offJob) offJob(); if (offTick) offTick(); offJob = offTick = null; };

  function artifactNotice() {
    view().innerHTML = `<a class="back-link" href="#/home">‹ Accueil</a><h1 class="page-title">🎧 Podcasts</h1>
      <section class="card"><p>Les podcasts sont fabriqués par Gemini (texte et voix), et claude.ai bloque les connexions vers Google dans les artefacts.</p>
      <p>Ouvre ton site : <a href="https://ducuvuv.github.io/darija-daba/#/pods" target="_blank" rel="noopener">ducuvuv.github.io/darija-daba</a>.</p></section>`;
  }
  function keyNotice() {
    return Store.s.settings.geminiKey ? '' : `<section class="card"><p>Il faut ta clé Gemini (la même que pour le prof vocal).</p><a class="btn primary" href="#/prof">🔑 Ajouter ma clé</a></section>`;
  }

  /* bandeau de progression de la génération en cours */
  function errBox(sid) {
    const e = Pod.settings().lastErr;
    if (!e || (sid && e.sid !== sid)) return '';
    const ser = Pod.series(e.sid) || {};
    return `<div class="pod-err"><b>⚠️ ${U.esc(ser.title || 'Podcast')} : ça n'a pas marché</b><p>${U.esc(e.msg)}</p>
      ${e.detail ? `<details><summary class="sm">Détail technique (à m'envoyer si ça continue)</summary><code class="sm">${U.esc(e.detail)}</code></details>` : ''}
      <p class="muted sm">${e.id ? 'Le texte de l\'épisode est gardé : ouvre-le et appuie sur « Terminer l\'audio » pour reprendre là où ça s\'est arrêté.' : 'Rien n\'a été perdu, tu peux réessayer.'}</p>
      <div class="row">${e.id ? `<a class="btn primary sm" href="#/pods/${U.esc(e.sid)}/${U.esc(e.id)}">Ouvrir l'épisode</a>` : ''}<button class="btn ghost sm" data-a="diag">🩺 Tester ma clé</button><button class="link-btn sm" data-a="errok">OK</button></div></div>`;
  }
  function wireErr(rerender) {
    const ok = $('[data-a=errok]');
    if (ok) ok.onclick = () => { Pod.clearError(); rerender(); };
    $$('[data-a=diag]').forEach(b => { b.onclick = () => diagModal(); });
  }
  async function diagModal() {
    if (!Store.s.settings.geminiKey) return U.toast('Ajoute d\'abord ta clé Gemini (écran Prof vocal).');
    const ov = U.el(`<div class="modal-back"><div class="modal"><h2>🩺 Test de ta clé Gemini</h2>
      <p class="muted sm">Je teste chaque étape d'un podcast avec ta clé (quelques secondes, coût quasi nul).</p>
      <div id="diag-out"><p>⏳ Test en cours…</p></div>
      <div class="row"><button class="btn ghost" data-a="x">Fermer</button><button class="btn ghost" data-a="copy" hidden>📋 Copier le résultat</button></div></div></div>`);
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    $('[data-a=x]', ov).onclick = close;
    const res = await Pod.diagnose();
    const txt = res.map(r => `${r.ok ? '✅' : '❌'} ${r.name} : ${r.msg}`).join('\n');
    const okText = res[0] && res[0].ok, okVoice = res.slice(1, 3).some(r => r.ok);
    const verdict = okText && okVoice ? 'Tout fonctionne : tu peux créer des épisodes. Si un épisode bloque encore, c\'est le quota du moment : réessaie plus tard, l\'audio reprend où il s\'est arrêté.'
      : !okText ? 'La partie texte ne passe pas : regarde le message ci-dessus (clé, quota ou facturation).' : 'Le texte marche mais pas la voix : c\'est souvent le quota gratuit de la voix. Activer la facturation sur aistudio.google.com règle ça (tes crédits Google AI Pro la couvrent).';
    $('#diag-out', ov).innerHTML = `<ul class="diag">${res.map(r => `<li>${r.ok ? '✅' : '❌'} <b>${U.esc(r.name)}</b><div class="sm muted">${U.esc(r.msg)}</div></li>`).join('')}</ul><p><b>${U.esc(verdict)}</b></p>`;
    const cp = $('[data-a=copy]', ov);
    cp.hidden = false;
    cp.onclick = () => navigator.clipboard.writeText(txt).then(() => U.toast('Copié 👍'), () => U.toast('Copie impossible'));
  }

  function jobBox(sid) {
    const j = Pod.job;
    if (!j.active) return errBox(sid);
    if (sid && j.sid !== sid) return '';
    const ser = Pod.series(j.sid) || {};
    return `<div class="pod-job"><div class="row-between"><b>${U.esc(ser.emoji || '🎧')} ${U.esc(j.step || 'Préparation…')}</b><button class="link-btn sm" data-a="cancel">Annuler</button></div>
      <div class="bar"><i style="width:${Math.round((j.pct || 0) * 100)}%"></i></div><div class="muted sm">Ça prend 1 à 3 minutes. Tu peux faire autre chose dans l'appli, je te préviens quand c'est prêt.</div></div>`;
  }
  function watchJob(sid, rerender) {
    let was = Pod.job.active;
    offJob = Pod.onJob(j => {
      const box = $('#job-slot');
      if (box) box.innerHTML = jobBox(sid);
      const c = $('[data-a=cancel]');
      if (c) c.onclick = () => Pod.cancel();
      wireErr(rerender);
      if (was && !j.active) { if (j.error) U.toast(j.error, 6000); rerender(); }
      was = j.active;
    });
    const c = $('[data-a=cancel]');
    if (c) c.onclick = () => Pod.cancel();
    wireErr(rerender);
  }
  async function startGen(sid, opts) {
    try {
      const id = await Pod.generate(sid, opts);
      if (location.hash.startsWith('#/pods')) location.hash = `#/pods/${sid}/${id}`;
    } catch (e) { /* message affiché par watchJob */ }
  }

  /* ---------- Liste des séries ---------- */
  function pods() {
    cleanup();
    if (Platform.artifact) return artifactNotice();
    const set = Pod.settings();
    const card = s => {
      const eps = Pod.episodes(s.id);
      const next = eps.find(e => e.audio && !e.done);
      return `<a class="pod-card" href="#/pods/${s.id}"><span class="pod-emoji">${U.esc(s.emoji)}</span><div><b>${U.esc(s.title)}</b>
        <div class="muted sm">${U.esc(s.genre)}${eps.length ? ` · ${eps.length} épisode${eps.length > 1 ? 's' : ''}` : ''}</div>
        <div class="sm pod-pitch">${U.esc(s.pitch)}</div>${next ? `<div class="sm pod-next">▶︎ Reprendre : ${U.esc(next.title)}</div>` : ''}</div></a>`;
    };
    const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${U.esc(typeof v === 'string' ? v : v.label)}</option>`).join('');
    view().innerHTML = `<a class="back-link" href="#/home">‹ Accueil</a>
      <h1 class="page-title">🎧 Podcasts en darija</h1>
      <p class="muted">Des séries écrites pour toi : tu comprends ~90 % et tu découvres ~10 % de mots nouveaux, répétés dans l'histoire. Chaque épisode reste sur ton téléphone : écoute hors ligne, écran verrouillé, ou télécharge le MP3.</p>
      ${keyNotice()}
      <div id="job-slot">${jobBox()}</div>
      <div class="pod-grid">${Pod.allSeries().map(card).join('')}</div>
      <button class="btn ghost wide" data-a="create">✨ Crée ta propre série (n'importe quel thème)</button>
      <section class="card"><div class="eyebrow">Réglages des nouveaux épisodes</div>
        <div class="row wrap-row">
          <label class="field grow">Durée <select id="pod-len">${opt(Pod.LENGTHS, set.len)}</select></label>
          <label class="field grow">Vitesse des voix <select id="pod-speed">${opt(Pod.SPEEDS, set.speed)}</select></label>
          <label class="field grow">Ton niveau d'écoute <select id="pod-level">${opt(Pod.LEVELS, set.level)}</select></label>
        </div>
        ${Store.s.settings.geminiKey ? `<button class="btn ghost sm" data-a="diag">🩺 Tester ma clé Gemini</button>` : ''}
        <p class="muted sm">Tu comprends plus que ce que l'appli sait (grâce à tes parents) ? Monte le niveau d'écoute : les histoires seront plus riches. Coût indicatif avec une clé payante : ~0,10 $ pour 6 minutes (gratuit dans la limite du quota gratuit).</p>
      </section>`;
    $('#pod-len').onchange = e => { set.len = e.target.value; Store.save(); };
    $('#pod-speed').onchange = e => { set.speed = e.target.value; Store.save(); };
    $('#pod-level').onchange = e => { set.level = e.target.value; Store.save(); };
    $('[data-a=create]').onclick = createModal;
    watchJob(null, pods);
  }

  function createModal() {
    if (!Store.s.settings.geminiKey) return U.toast('Ajoute d\'abord ta clé Gemini (écran Prof vocal).');
    const ov = U.el(`<div class="modal-back"><div class="modal">
      <h2>✨ Ta série</h2>
      <p class="muted sm">Décris ce que tu veux écouter : un genre, une ambiance, un univers, un personnage… Exemples : « un manga de combat dans les rues d'Alger », « une série de braquage comme Casa de Papel mais à Oran », « la vie d'un joueur de l'équipe nationale ».</p>
      <textarea id="idea" rows="4" class="search" placeholder="Ton idée…"></textarea>
      <div class="row"><button class="btn ghost" data-a="x">Annuler</button><button class="btn primary" data-a="go">Créer la série</button></div>
    </div></div>`);
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    $('[data-a=x]', ov).onclick = close;
    $('#idea', ov).focus();
    $('[data-a=go]', ov).onclick = async e => {
      const idea = $('#idea', ov).value.trim();
      if (idea.length < 4) return U.toast('Décris un peu plus ton idée');
      e.target.disabled = true;
      e.target.textContent = 'Gemini invente ta série…';
      try {
        const ser = await Pod.createSeries(idea);
        close();
        location.hash = `#/pods/${ser.id}`;
      } catch (err) {
        U.toast(err.message || String(err), 5000);
        e.target.disabled = false;
        e.target.textContent = 'Créer la série';
      }
    };
  }

  /* ---------- Une série ---------- */
  async function podSeries(sid) {
    cleanup();
    if (Platform.artifact) return artifactNotice();
    const s = Pod.series(sid);
    if (!s) { location.hash = '#/pods'; return; }
    const eps = Pod.episodes(sid);
    const nextN = (eps.length ? Math.max(...eps.map(e => e.n)) : 0) + 1;
    const nextBeat = !s.talk && s.beats && s.beats[nextN - 1];
    view().innerHTML = `<a class="back-link" href="#/pods">‹ Podcasts</a>
      <div class="pod-head"><span class="pod-emoji big">${U.esc(s.emoji)}</span><div><h1 class="page-title">${U.esc(s.title)}</h1><div class="muted">${U.esc(s.genre)}</div></div></div>
      <p>${U.esc(s.pitch)}</p>
      <details class="card"><summary>Les personnages</summary><ul class="pod-cast">${s.cast.map(c => `<li><b>${U.esc(c.name)}</b> — ${U.esc(c.desc)}</li>`).join('')}</ul></details>
      ${keyNotice()}
      <div id="job-slot">${jobBox(sid)}</div>
      <section class="card">
        ${s.talk ? `<div class="eyebrow">Épisode ${nextN} : choisis le sujet</div>
          <input class="search" id="topic" placeholder="Ex. : le dernier match de l'Algérie, la série du moment, un clash de rappeurs… (vide = ils choisissent)">
          <div class="row wrap-row"><button class="btn ghost" data-a="buzz">🔥 Trouve-moi le buzz du moment</button></div><div id="buzz-list" class="chips"></div>`
          : `<div class="eyebrow">Épisode ${nextN}</div>${nextBeat && !s.episodic ? '<p class="muted sm">La suite de l\'histoire, avec tes mots du moment.</p>' : ''}
          <details><summary class="sm">Une idée pour cet épisode ? (facultatif)</summary><input class="search" id="topic" placeholder="Ex. : « un combat dans les ruines », « Rayan tombe amoureux »…"></details>`}
        <button class="btn primary huge" data-a="gen" ${Store.s.settings.geminiKey ? '' : 'disabled'}>✨ Créer l'épisode ${nextN}</button>
      </section>
      <div class="eyebrow">Épisodes</div>
      <div class="pod-eps">${eps.length ? eps.slice().reverse().map(e => `<div class="pod-ep" data-ep="${U.esc(e.id)}">
          <a href="#/pods/${sid}/${e.id}"><b>${e.n}. ${U.esc(e.title)}</b><div class="muted sm">${e.audio ? fmt(e.dur) : '⚠️ audio à terminer'} · ${e.cov ? `${e.cov} % de mots vus` : ''}${e.done ? ' · ✅ écouté' : e.pos ? ` · reprise à ${fmt(e.pos)}` : ''} <span class="off" data-off="${U.esc(e.id)}"></span></div></a>
          <button class="link-btn sm" data-del="${U.esc(e.id)}" aria-label="Supprimer">🗑</button></div>`).join('') : '<p class="muted">Aucun épisode pour l\'instant : crée le premier !</p>'}</div>
      ${eps.length ? `<button class="btn ghost wide" data-a="offline">⬇️ Tout garder sur cet appareil (hors ligne)</button>` : ''}
      ${s.custom ? `<p class="center"><button class="link-btn sm" data-a="delseries">Supprimer cette série</button></p>` : ''}`;

    // indique ce qui est déjà disponible hors ligne
    for (const e of eps) Pod.isOffline(e.id).then(ok => { const el = $(`[data-off="${CSS.escape(e.id)}"]`); if (el) el.textContent = ok ? '· 📥 hors ligne' : '· ☁️'; });

    $('[data-a=gen]').onclick = () => {
      const topic = ($('#topic') && $('#topic').value.trim()) || '';
      if (Pod.job.active) return U.toast('Un épisode est déjà en préparation.');
      startGen(sid, { topic });
      $('#job-slot').innerHTML = jobBox(sid);
      watchJobCancel();
    };
    const watchJobCancel = () => { const c = $('[data-a=cancel]'); if (c) c.onclick = () => Pod.cancel(); };
    const buzz = $('[data-a=buzz]');
    if (buzz) buzz.onclick = async () => {
      buzz.disabled = true; buzz.textContent = 'Recherche du buzz…';
      try {
        const list = await Pod.buzzTopics();
        $('#buzz-list').innerHTML = list.map(t => `<button class="chip" data-topic="${U.esc(t)}">${U.esc(t)}</button>`).join('') || '<span class="muted sm">Rien trouvé, écris ton sujet.</span>';
        $$('[data-topic]').forEach(b => { b.onclick = () => { $('#topic').value = b.dataset.topic; $$('[data-topic]').forEach(x => x.classList.toggle('on', x === b)); }; });
      } catch (e) { U.toast(e.message || String(e), 5000); }
      buzz.disabled = false; buzz.textContent = '🔥 Trouve-moi le buzz du moment';
    };
    $$('[data-del]').forEach(b => {
      b.onclick = () => U.ask('Supprimer cet épisode (sur tous tes appareils) ?', { yes: 'Supprimer', danger: true }).then(ok => { if (ok) Pod.removeEpisode(b.dataset.del).then(() => podSeries(sid)); });
    });
    const off = $('[data-a=offline]');
    if (off) off.onclick = async () => {
      off.disabled = true;
      try { await Pod.keepOffline(sid, (n, t) => { off.textContent = `⬇️ ${n}/${t}…`; }); U.toast('📥 Tout est disponible hors ligne'); }
      catch (e) { U.toast('Téléchargement impossible (connexion ?)'); }
      podSeries(sid);
    };
    const ds = $('[data-a=delseries]');
    if (ds) ds.onclick = () => U.ask('Supprimer la série et tous ses épisodes ?', { yes: 'Supprimer', danger: true }).then(ok => { if (ok) { Pod.removeSeries(sid); location.hash = '#/pods'; } });
    watchJob(sid, () => podSeries(sid));
  }

  /* ---------- Un épisode : lecteur + texte ---------- */
  async function podEp(sid, id) {
    cleanup();
    if (Platform.artifact) return artifactNotice();
    const s = Pod.series(sid), meta = Pod.st().eps[id];
    if (!s || !meta) { location.hash = sid ? `#/pods/${sid}` : '#/pods'; return; }
    view().innerHTML = `<a class="back-link" href="#/pods/${sid}">‹ ${U.esc(s.title)}</a><p class="muted">Chargement de l'épisode…</p>`;
    const script = await Pod.getScript(id);
    if (!script) { view().innerHTML = `<a class="back-link" href="#/pods/${sid}">‹ ${U.esc(s.title)}</a><section class="card"><p>Cet épisode n'est pas encore sur cet appareil et tu sembles hors ligne. Reconnecte-toi une fois pour le télécharger.</p></section>`; return; }
    if (location.hash !== `#/pods/${sid}/${id}`) return;
    const set = Store.s.settings;
    const scriptMode = set.script || 'both';
    const t = Pod.settings();
    t.view = Object.assign({ fr: false, blind: false }, t.view || {});
    const cov = script.coverage || Pod.coverage(script, s);

    view().innerHTML = `<a class="back-link" href="#/pods/${sid}">‹ ${U.esc(s.title)}</a>
      <div class="pod-head"><span class="pod-emoji big">${U.esc(s.emoji)}</span><div><div class="muted sm">Épisode ${meta.n}</div><h1 class="page-title">${U.esc(script.title)}</h1>${script.title_dz ? `<div class="muted">${U.esc(script.title_dz)}</div>` : ''}</div></div>
      <p class="muted">${U.esc(script.summary_fr)}</p>
      <div id="job-slot">${jobBox(sid)}</div>
      <section class="card pod-player" id="pod-player">
        ${meta.audio ? `<div class="pp-row">
          <button class="pp-btn" data-p="back">↺10</button>
          <button class="pp-btn pp-main" data-p="play">▶︎</button>
          <button class="pp-btn" data-p="fwd">10↻</button>
        </div>
        <input type="range" id="pp-seek" min="0" max="${meta.dur || 1}" step="0.1" value="0" aria-label="Position">
        <div class="row-between sm muted"><span id="pp-cur">0:00</span><span>${fmt(meta.dur)}</span></div>
        <div class="pp-row small">
          <label class="sm">Vitesse <select id="pp-rate">${[0.75, 0.9, 1, 1.15, 1.3].map(r => `<option value="${r}" ${Pod.player.rate === r ? 'selected' : ''}>×${r}</option>`).join('')}</select></label>
          <button class="btn ghost sm" data-p="dl">⬇️ MP3</button>
        </div>` : `<p>L'audio n'est pas terminé (coupure ou quota).</p><button class="btn primary" data-p="resume" ${Store.s.settings.geminiKey ? '' : 'disabled'}>🎙️ Terminer l'audio</button>`}
      </section>
      <div class="pod-tools">
        <label class="toggle sm"><input type="checkbox" id="v-blind" ${t.view.blind ? 'checked' : ''}> 🙈 Écoute à l'aveugle (texte flouté)</label>
        <label class="toggle sm"><input type="checkbox" id="v-fr" ${t.view.fr ? 'checked' : ''}> 🇫🇷 Traduction</label>
        <span class="muted sm">${cov.pct ? `📊 ${cov.pct} % des mots déjà vus dans l'appli` : ''}</span>
      </div>
      <section class="pod-script ${t.view.blind ? 'blind' : ''} ${t.view.fr ? 'show-fr' : ''}" id="pod-script">
        ${script.lines.map((l, i) => {
          const ar = noTags(l.ar);
          return `<div class="pl ${l.speaker === s.cast[0].name && /narrat|conteu/i.test(s.cast[0].role) ? 'narr' : ''}" data-i="${i}">
            <span class="pl-who">${U.esc(l.speaker)}<button class="pl-add" data-add="${i}" aria-label="Ajouter cette phrase à mes cartes" title="Ajouter cette phrase à mes cartes">＋</button></span>
            ${scriptMode !== 'arabic' ? `<span class="pl-dz">${U.esc(l.dz)}</span>` : ''}
            ${scriptMode !== 'latin' ? `<span class="pl-ar" dir="rtl" lang="ar">${U.esc(ar)}</span>` : ''}
            <span class="pl-fr">${U.esc(l.fr)}</span></div>`;
        }).join('')}
      </section>
      ${script.new_words && script.new_words.length ? `<section class="card"><div class="eyebrow">Les mots nouveaux de l'épisode</div>
        <div class="chips">${script.new_words.map(w => `<span class="chip word-chip">${U.esc(w.dz)}<small>${U.esc(w.fr)}</small></span>`).join('')}</div>
        <button class="btn primary" data-a="addwords">🃏 Les ajouter à mes cartes</button></section>` : ''}
      ${script.questions && script.questions.length ? `<section class="card"><div class="eyebrow">As-tu compris ?</div>
        ${script.questions.map((q, i) => `<div class="pod-q"><b>${U.esc(q.dz || q.fr)}</b>${q.dz ? `<div class="muted sm">${U.esc(q.fr)}</div>` : ''}
          <button class="link-btn sm" data-ans="${i}">Voir la réponse</button><div class="pod-ans" id="ans-${i}" hidden>${U.esc(q.answer_fr)}</div></div>`).join('')}</section>` : ''}
      <a class="btn ghost wide" href="#/pods/${sid}">✨ Épisode suivant</a>`;

    $('#v-blind').onchange = e => { t.view.blind = e.target.checked; Store.save(); $('#pod-script').classList.toggle('blind', t.view.blind); };
    $('#v-fr').onchange = e => { t.view.fr = e.target.checked; Store.save(); $('#pod-script').classList.toggle('show-fr', t.view.fr); };
    $$('[data-ans]').forEach(b => { b.onclick = () => { $('#ans-' + b.dataset.ans).hidden = false; b.remove(); }; });
    $$('[data-add]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        const l = script.lines[+b.dataset.add];
        const added = Pod.addWord({ dz: l.dz, fr: l.fr, ar: noTags(l.ar) }, script.title);
        U.toast(added ? '🃏 Phrase ajoutée à tes révisions' : 'Déjà dans tes cartes 👍');
        b.textContent = '✓';
        b.disabled = true;
      };
    });
    const aw = $('[data-a=addwords]');
    if (aw) aw.onclick = () => {
      let n = 0;
      script.new_words.forEach(w => { if (Pod.addWord(w, script.title)) n++; });
      U.toast(n ? `🃏 ${n} mot${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} à tes révisions` : 'Ils sont déjà dans tes cartes 👍');
      aw.disabled = true;
    };
    const resume = $('[data-p=resume]');
    if (resume) resume.onclick = () => { Pod.synthesize(id).catch(() => {}); $('#job-slot').innerHTML = jobBox(sid); };
    watchJob(sid, () => podEp(sid, id));
    if (!meta.audio) return;

    // lecteur
    const a = Pod.audio;
    const playBtn = $('[data-p=play]'), seekEl = $('#pp-seek'), cur = $('#pp-cur');
    const lines = $$('#pod-script .pl');
    const timing = script.timing || [];
    let activeI = -1, dragging = false;
    const mine = () => Pod.player.ep && Pod.player.ep.id === id;
    const paint = time => {
      if (!mine()) { playBtn.textContent = '▶︎'; return; }
      playBtn.textContent = a.paused ? '▶︎' : '⏸';
      if (!dragging) seekEl.value = time;
      cur.textContent = fmt(time);
      let i = timing.findIndex(tm => tm && time >= tm[0] && time < tm[1]);
      if (i < 0 && timing.length && time >= (timing[timing.length - 1] || [0, 0])[1]) i = timing.length - 1;
      if (i !== activeI) {
        if (lines[activeI]) lines[activeI].classList.remove('on');
        activeI = i;
        if (lines[i]) {
          lines[i].classList.add('on');
          const r = lines[i].getBoundingClientRect();
          if (r.top < 90 || r.bottom > window.innerHeight - 120) lines[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    };
    offTick = Pod.onTick(paint);
    if (mine()) paint(a.currentTime);
    else Pod.load(id, { autoplay: false }).then(ok => { if (!ok) U.toast('Audio introuvable sur cet appareil (hors ligne ?)'); else paint(a.currentTime); });

    playBtn.onclick = async () => {
      if (!mine()) { if (!(await Pod.load(id))) return U.toast('Audio introuvable'); return; }
      a.paused ? a.play() : a.pause();
    };
    $('[data-p=back]').onclick = () => mine() && Pod.seek(-10);
    $('[data-p=fwd]').onclick = () => mine() && Pod.seek(10);
    seekEl.oninput = () => { dragging = true; cur.textContent = fmt(+seekEl.value); };
    seekEl.onchange = () => { dragging = false; if (mine()) a.currentTime = +seekEl.value; };
    $('#pp-rate').onchange = e => Pod.setRate(+e.target.value);
    lines.forEach((el, i) => {
      el.onclick = () => {
        if (el.closest('.blind')) { el.classList.toggle('peek'); return; }
        if (mine() && timing[i]) { a.currentTime = timing[i][0]; if (a.paused) a.play(); }
      };
    });
    $('[data-p=dl]').onclick = async () => {
      const blob = await Pod.getAudio(id);
      if (!blob) return U.toast('Audio introuvable');
      const ext = /mpeg/.test(blob.type) ? 'mp3' : 'wav';
      const name = `${s.title} - ${meta.n} - ${script.title}`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 90) + '.' + ext;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = name;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
  }

  window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/pods')) cleanup(); });
  Object.assign(window.Views, { pods, podSeries, podEp });
})();
