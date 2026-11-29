/* Voix : synthèse (TTS), reconnaissance vocale (micro → texte), enregistrements. */
window.Speech = (() => {
  const synth = window.speechSynthesis;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let voices = [];
  let current = null; // audio en cours

  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices();
  }
  if (synth) {
    loadVoices();
    synth.onvoiceschanged = loadVoices;
  }

  function arabicVoices() {
    return voices.filter(v => /^ar([-_]|$)/i.test(v.lang));
  }
  function pickVoice(langPrefix) {
    if (langPrefix === 'ar') {
      const name = Store.s.settings.voice;
      const ar = arabicVoices();
      if (name) { const v = ar.find(v => v.name === name); if (v) return v; }
      const rank = v => {
        const l = v.lang.toLowerCase().replace('_', '-');
        let r = l === 'ar-dz' ? 0 : l === 'ar-ma' ? 1 : l === 'ar-tn' ? 2 : l === 'ar-ly' ? 3 : 5;
        if (/natural|online|neural/i.test(v.name)) r -= 0.5;
        return r;
      };
      return ar.sort((a, b) => rank(a) - rank(b))[0] || null;
    }
    const fr = voices.filter(v => /^fr/i.test(v.lang));
    return fr.find(v => /natural|online|neural/i.test(v.name)) || fr[0] || null;
  }

  let currentDone = null; // fin de la lecture audio en cours (résolue aussi quand on l'interrompt)
  function stop() {
    if (synth) synth.cancel();
    if (current) { current.pause(); current = null; }
    if (currentDone) { const d = currentDone; currentDone = null; d(); }
  }

  function speak(text, lang = 'ar', rate) {
    return new Promise(resolve => {
      if (!synth || !text || Store.s.settings.silent) return resolve();
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(lang);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang === 'ar' ? 'ar-DZ' : 'fr-FR';
      u.rate = rate || (lang === 'ar' ? Store.s.settings.rate : 1);
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      u.onend = fin;
      u.onerror = fin;
      // sécurité : certains navigateurs n'émettent pas onend
      setTimeout(fin, 1500 + text.length * 180);
      synth.speak(u);
    });
  }

  function playBlob(blob) {
    return new Promise(resolve => {
      stop();
      const a = new Audio(URL.createObjectURL(blob));
      current = a;
      let ended = false;
      const fin = () => {
        if (ended) return;
        ended = true;
        if (currentDone === fin) currentDone = null;
        if (current === a) current = null;
        URL.revokeObjectURL(a.src);
        resolve();
      };
      currentDone = fin;
      a.onended = a.onerror = fin;
      a.play().catch(fin);
    });
  }

  /* Joue un item : l'enregistrement des parents s'il existe, sinon la synthèse. */
  async function play(x, rate) {
    if (!x || Store.s.settings.silent) return;
    if (x.id && Store.hasAudio(x.id)) {
      const b = await Store.getAudio(x.id);
      if (b) return playBlob(b);
    }
    return speak(x.ar || x.dz, 'ar', rate);
  }

  /* ---------- Reconnaissance vocale ---------- */
  /* Dans l'artefact claude.ai, pas d'accès direct au micro : on passe par la dictée de la
     plateforme (capacité « dictation », Chrome/Edge sur claude.ai), qui renvoie du texte. */
  let dict = null;
  if (Platform.artifact) Platform.cap('dictation').then(d => { dict = d; if (d && window.App) App.refresh(); });
  const sttOk = () => (Platform.artifact ? !!dict : !!SR);
  const canRecord = !!(navigator.mediaDevices && window.MediaRecorder) && !Platform.artifact;

  /* Une phrase dictée (artefact) : on écoute jusqu'à la première phrase complète.
     start() est appelé tout de suite, dans le clic, comme l'exige la plateforme. */
  function listenDictation({ onInterim } = {}) {
    return new Promise((resolve, reject) => {
      let text = '', done = false;
      const offs = [];
      const finish = () => { if (done) return; done = true; offs.forEach(f => f()); resolve({ alts: text.trim() ? [text.trim()] : [] }); };
      offs.push(dict.onPartial(e => { if (onInterim) onInterim((text + ' ' + e.text).trim(), false); }));
      offs.push(dict.onFinal(e => { text += e.text; if (onInterim) onInterim(text.trim(), true); dict.stop().catch(() => {}); }));
      offs.push(dict.onState(e => { if (e.state === 'idle') finish(); }));
      dict.start({ language: 'ar' }).catch(err => {
        if (done) return;
        done = true;
        offs.forEach(f => f());
        if (err && err.code === 'stopped') return resolve({ alts: text.trim() ? [text.trim()] : [] });
        reject(new Error(err && err.code === 'not_granted' ? 'not-allowed' : (err && err.code) || 'erreur'));
      });
    });
  }

  function listen({ lang = 'ar-DZ', onInterim } = {}) {
    if (Platform.artifact) {
      if (!dict) return Promise.reject(new Error('unsupported'));
      return listenDictation({ onInterim });
    }
    return new Promise((resolve, reject) => {
      if (!SR) return reject(new Error('unsupported'));
      stop();
      const r = new SR();
      r.lang = lang;
      r.interimResults = true;
      r.maxAlternatives = 5;
      r.continuous = false;
      let alts = [];
      let delegated = false;
      r.onresult = e => {
        const res = e.results[e.results.length - 1];
        alts = Array.from(res).map(a => a.transcript);
        if (onInterim) onInterim(alts[0], res.isFinal);
      };
      r.onerror = e => {
        if (e.error === 'no-speech') resolve({ alts: [], stop: () => {} });
        else if (e.error === 'language-not-supported' && lang !== 'ar') { delegated = true; listen({ lang: 'ar', onInterim }).then(resolve, reject); }
        else reject(new Error(e.error));
      };
      r.onend = () => { if (!delegated) resolve({ alts }); };
      r.start();
      listen.active = r;
    });
  }
  function stopListening() {
    if (dict && dict.active()) dict.stop().catch(() => {});
    if (listen.active) try { listen.active.stop(); } catch (e) { /* déjà arrêté */ }
  }

  /* Composant micro réutilisable.
     expected : liste de réponses (arabe et/ou arabizi). cb(score, heardText). */
  function micWidget(expected, cb, { label = 'Appuie et parle' } = {}) {
    const box = U.el(`<div class="mic-box">
      <button class="mic-btn" type="button" aria-label="Parler"><span class="mic-ic">🎤</span></button>
      <div class="mic-status">${U.esc(label)}</div>
      <div class="mic-heard" dir="auto"></div>
    </div>`);
    if (!sttOk()) {
      box.innerHTML = Platform.artifact
        ? `<div class="mic-status muted">🗣️ Dis-le à voix haute, puis compare avec la réponse.</div>`
        : `<div class="mic-status muted">La reconnaissance vocale n'est pas dispo sur ce navigateur (utilise Chrome ou Edge). Dis-le quand même à voix haute 😉</div>`;
      if (Platform.artifact) box.innerHTML = `<div class="mic-status muted">🗣️ Dis-le à voix haute, puis compare avec la réponse. (Pour que le micro vérifie ta prononciation ici, ouvre claude.ai dans Chrome ou Edge.)</div>`;
      return box;
    }
    const btn = box.querySelector('.mic-btn');
    const status = box.querySelector('.mic-status');
    const heard = box.querySelector('.mic-heard');
    let busy = false;
    btn.onclick = async () => {
      if (busy) { stopListening(); return; }
      busy = true;
      btn.classList.add('on');
      status.textContent = 'Je t\'écoute…';
      heard.textContent = '';
      try {
        const { alts } = await listen({ onInterim: t => { heard.textContent = t; } });
        btn.classList.remove('on');
        busy = false;
        if (!alts.length) { status.textContent = 'Je n\'ai rien entendu. Réessaie 🙂'; return; }
        const score = U.speechScore(alts, expected);
        heard.textContent = alts[0];
        status.innerHTML = score >= 0.75 ? '<b class="good">Parfait ! 🔥</b>' : score >= 0.5 ? '<b class="meh">Presque ! 👌</b>' : '<b class="bad">Pas tout à fait — réécoute et réessaie</b>';
        cb && cb(score, alts[0]);
      } catch (e) {
        btn.classList.remove('on');
        busy = false;
        status.textContent = e.message === 'not-allowed' ? 'Micro refusé : autorise-le dans le navigateur.' : 'Micro indisponible (' + e.message + ').';
      }
    };
    return box;
  }

  /* ---------- Enregistrement (parents / shadowing) ---------- */
  /* Un seul enregistrement à la fois ; cancelRecording() coupe le micro quoi qu'il arrive. */
  let liveRec = null;
  async function startRecording() {
    cancelRecording();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.start();
    const release = () => { stream.getTracks().forEach(t => t.stop()); if (liveRec === handle) liveRec = null; };
    const handle = {
      stop: () => new Promise(res => {
        const done = () => { release(); res(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); };
        if (rec.state === 'inactive') return done();
        rec.onstop = done;
        try { rec.stop(); } catch (e) { done(); }
      }),
      cancel: () => { try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { /* déjà arrêté */ } release(); },
    };
    liveRec = handle;
    return handle;
  }
  function cancelRecording() { if (liveRec) liveRec.cancel(); }

  return { speak, play, playBlob, stop, arabicVoices, pickVoice, loadVoices, listen, stopListening, micWidget, startRecording, cancelRecording, canRecord, get sttSupported() { return sttOk(); }, get voices() { return voices; } };
})();
