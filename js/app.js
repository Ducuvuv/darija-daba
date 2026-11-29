/* Démarrage, routeur et gestionnaires globaux. */
window.App = (() => {
  function applyTheme() {
    // attribut propre à l'appli : on ne touche pas au data-theme posé par claude.ai
    const t = Store.s.settings.theme;
    if (t === 'auto') document.documentElement.removeAttribute('data-app-theme');
    else document.documentElement.setAttribute('data-app-theme', t);
  }

  function topbar() {
    const t = Store.today();
    const due = C.dueCards().length;
    document.getElementById('topbar-stats').innerHTML =
      `<span title="Jours de suite">🔥 ${Store.currentStreak()}</span><span title="XP aujourd'hui">⚡ ${t.xp}</span><span title="À réviser">🃏 ${due}</span>`;
  }

  function route() {
    if (Session.active) return;
    const parts = (location.hash || '#/home').slice(2).split('/');
    const [name, a, b] = parts;
    const tab = ({ unit: 'units', ai: 'speak', prof: 'speak', flash: 'cards' })[name] || name || 'home';
    document.querySelectorAll('#tabbar a').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
    const v = document.getElementById('view');
    switch (name) {
      case 'units': Views.units(); break;
      case 'unit': Views.unit(a, b); break;
      case 'speak': Views.speak(); break;
      case 'ai': Views.ai(a); break;
      case 'cards': Views.cards(); break;
      case 'flash': Views.flash(); break;
      case 'prof': Views.prof(); break;
      case 'pods': if (b) Views.podEp(a, b); else if (a) Views.podSeries(a); else Views.pods(); break;
      case 'me': Views.me(); break;
      default: Views.home();
    }
    topbar();
    v.focus({ preventScroll: true });
  }

  function refresh() {
    applyTheme();
    const y = window.scrollY;
    route();
    window.scrollTo(0, y);
    if (window.Cloud) Cloud.idle();
  }

  function globalClicks() {
    document.addEventListener('click', e => {
      const say = e.target.closest('[data-say]');
      if (say) { e.preventDefault(); Speech.speak(say.dataset.say, 'ar', say.dataset.rate ? +say.dataset.rate : undefined); return; }
      const pi = e.target.closest('[data-play-item]');
      if (pi) { e.preventDefault(); Speech.play(C.item(pi.dataset.playItem), pi.dataset.rate ? +pi.dataset.rate : undefined); return; }
      const rec = e.target.closest('[data-record]');
      if (rec) { e.preventDefault(); Views.recordModal(rec.dataset.record); }
    });
  }

  async function init() {
    Store.load();
    applyTheme();
    await Store.loadAudioKeys();
    C.build();
    globalClicks();
    window.addEventListener('hashchange', () => { window.scrollTo(0, 0); if (!Account.needsLogin) route(); });
    // compte en ligne (GitHub Pages / PC) : connexion d'abord, puis l'appli et la synchro
    const start = () => { route(); Cloud.init(); };
    if (Account.enabled) {
      await Account.init();
      if (Account.offline) U.toast('Hors ligne : ta progression se synchronisera plus tard');
    }
    if (Account.needsLogin) Account.loginScreen(start);
    else start();
    if (!Platform.artifact && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(() => {});
      // nouvelle version installée : on recharge une fois pour l'utiliser (jamais pendant une session)
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded || Session.active) return;
        reloaded = true;
        Store.save(true);
        location.reload();
      });
    }
    // sauvegarde immédiate quand on quitte / met en arrière-plan
    document.addEventListener('visibilitychange', () => { if (document.hidden) Store.save(true); });
    window.addEventListener('pagehide', () => Store.save(true));
  }

  return { init, refresh, applyTheme, route };
})();

App.init();
