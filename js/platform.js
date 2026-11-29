/* Détection de l'environnement : version locale (PC) ou artefact claude.ai.
   Dans un artefact, le micro est bloqué, mais on gagne la synchro de la progression
   (capacité db) et la conversation IA sans clé API (capacité sample). */
window.Platform = (() => {
  const artifact = !!(window.claude && typeof window.claude.use === 'function');
  const caps = {};
  function cap(name) {
    if (!artifact) return Promise.resolve(null);
    if (!caps[name]) caps[name] = window.claude.use(name).catch(() => null);
    return caps[name];
  }
  return { artifact, cap };
})();
