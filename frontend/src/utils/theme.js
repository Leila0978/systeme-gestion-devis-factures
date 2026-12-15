/**
 * Mode jour / nuit. Le choix est gardé dans le navigateur (localStorage « theme » : clair | sombre).
 * Sans choix enregistré, on suit le réglage de l'appareil (prefers-color-scheme).
 * Toute la charte passe par des variables CSS (styles/theme.css) : le mode nuit ne fait que les redéfinir.
 */
const CLE = 'theme';

export function themeEnregistre() {
  try { return localStorage.getItem(CLE); } catch { return null; }
}

export function themeActuel() {
  const t = themeEnregistre();
  if (t === 'clair' || t === 'sombre') return t;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair';
}

export function appliquerTheme(t) {
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'sombre' ? '#0F1724' : '#F6F7F4');
}

export function changerTheme(t) {
  try { localStorage.setItem(CLE, t); } catch { /* navigation privée : le choix vaut pour la page */ }
  appliquerTheme(t);
}
