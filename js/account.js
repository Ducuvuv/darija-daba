/* Compte en ligne (Supabase) : connexion par e-mail + mot de passe, progression sauvegardée
   dans la table « progress » et voix de la famille dans le stockage « voices ». Actif seulement
   si js/config.js est rempli (et jamais dans l'artefact claude.ai, qui a sa propre synchro). */
window.Account = (() => {
  const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js';
  const cfg = window.DZ_CONFIG || {};
  const enabled = !Platform.artifact && !!(cfg.supabaseUrl && cfg.supabaseKey);
  let client = null, session = null, offline = false;

  function loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = LIB;
      s.onload = res;
      s.onerror = () => rej(new Error('bibliothèque injoignable'));
      document.head.appendChild(s);
    });
  }

  /* Prépare le client et récupère la session mémorisée. Hors ligne : on continue sans synchro. */
  async function init() {
    if (!enabled) return;
    try {
      await loadLib();
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
      session = (await client.auth.getSession()).data.session;
      client.auth.onAuthStateChange((_e, s) => { session = s; });
    } catch (e) {
      offline = true;
    }
  }

  const uid = () => session && session.user && session.user.id;

  /* ---------- écran de connexion ---------- */
  function loginScreen(onDone) {
    const view = document.getElementById('view');
    document.getElementById('tabbar').hidden = true;
    view.innerHTML = `<section class="card login">
      <div class="big-emoji">🔐</div>
      <h1>Connexion</h1>
      <p class="muted">Connecte-toi pour retrouver ta progression, tes cartes et les voix de ta famille sur tous tes appareils.</p>
      <form id="login-form" novalidate>
        <label class="field">E-mail<input type="email" id="login-email" autocomplete="username" required></label>
        <label class="field">Mot de passe<input type="password" id="login-pass" autocomplete="current-password" required></label>
        <label class="toggle"><input type="checkbox" id="login-show"> Afficher le mot de passe</label>
        <button class="btn primary huge" type="submit">Se connecter</button>
        <p class="bad sm" id="login-err" hidden></p>
      </form>
    </section>`;
    const pass = document.getElementById('login-pass');
    document.getElementById('login-show').onchange = e => { pass.type = e.target.checked ? 'text' : 'password'; };
    document.getElementById('login-form').onsubmit = async e => {
      e.preventDefault();
      const err = document.getElementById('login-err');
      const btn = e.target.querySelector('button');
      err.hidden = true;
      btn.disabled = true;
      btn.textContent = 'Connexion…';
      const { data, error } = await client.auth.signInWithPassword({
        email: document.getElementById('login-email').value.trim(),
        password: pass.value,
      });
      btn.disabled = false;
      btn.textContent = 'Se connecter';
      if (error) {
        err.textContent = /invalid/i.test(error.message) ? 'E-mail ou mot de passe incorrect.' : 'Connexion impossible : ' + error.message;
        err.hidden = false;
        return;
      }
      session = data.session;
      document.getElementById('tabbar').hidden = false;
      onDone();
    };
  }

  async function logout() {
    if (client) await client.auth.signOut();
    session = null;
    location.reload();
  }

  /* ---------- progression (table progress) ---------- */
  const backend = {
    id: () => 'sb:' + uid(),
    async getRev() {
      const { data, error } = await client.from('progress').select('rev').eq('user_id', uid()).maybeSingle();
      if (error) throw { code: error.code || 'erreur', message: error.message };
      return data ? data.rev || 'sans-rev' : null;
    },
    async read() {
      const { data, error } = await client.from('progress').select('state').eq('user_id', uid()).maybeSingle();
      if (error) throw { code: error.code || 'erreur', message: error.message };
      return data ? data.state : null;
    },
    async write(state, rev) {
      const { error } = await client.from('progress').upsert({ user_id: uid(), state, rev, updated_at: new Date().toISOString() });
      if (error) throw { code: error.code || 'erreur', message: error.message };
    },
  };

  /* ---------- voix de la famille (stockage voices/<compte>/<item>) ---------- */
  const key = id => uid() + '/' + btoa(unescape(encodeURIComponent(id))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const idOf = name => decodeURIComponent(escape(atob(name.replace(/-/g, '+').replace(/_/g, '/'))));

  async function uploadVoice(id, blob) {
    if (!ready()) return;
    await client.storage.from('voices').upload(key(id), blob, { upsert: true, contentType: blob.type || 'audio/webm' });
  }
  async function deleteVoice(id) {
    if (!ready()) return;
    await client.storage.from('voices').remove([key(id)]);
  }
  /* Récupère les voix enregistrées sur un autre appareil, et envoie celles qui n'existent qu'ici. */
  async function syncVoices() {
    if (!ready()) return;
    const { data, error } = await client.storage.from('voices').list(uid(), { limit: 1000 });
    if (error) return;
    const remote = new Set();
    for (const f of data || []) {
      if (!f.id) continue; // dossier (ex. pod/ pour les podcasts), pas une voix
      let id;
      try { id = idOf(f.name); } catch (e) { continue; }
      remote.add(id);
      if (!Store.hasAudio(id)) {
        const r = await client.storage.from('voices').download(uid() + '/' + f.name);
        if (r.data) await Store.putAudio(id, r.data, { local: true });
      }
    }
    for (const id of Store.audioIds()) {
      if (!remote.has(id)) {
        const b = await Store.getAudio(id);
        if (b) await uploadVoice(id, b).catch(() => {});
      }
    }
  }

  /* ---------- podcasts (stockage voices/<compte>/pod/<épisode>.mp3|.json) ---------- */
  const podKey = name => uid() + '/pod/' + name;
  async function putPod(name, blob) {
    if (!ready()) return;
    const { error } = await client.storage.from('voices').upload(podKey(name), blob, { upsert: true, contentType: blob.type || 'application/octet-stream' });
    if (error) throw error;
  }
  async function getPod(name) {
    if (!ready()) return null;
    const { data } = await client.storage.from('voices').download(podKey(name));
    return data || null;
  }
  async function delPod(names) {
    if (!ready()) return;
    await client.storage.from('voices').remove(names.map(podKey));
  }

  const ready = () => enabled && !offline && !!client && !!uid();

  return {
    enabled, init, loginScreen, logout, backend, uploadVoice, deleteVoice, syncVoices, putPod, getPod, delPod,
    get ready() { return ready(); },
    get offline() { return offline; },
    get needsLogin() { return enabled && !offline && !!client && !uid(); },
    get email() { return session && session.user ? session.user.email : ''; },
  };
})();
