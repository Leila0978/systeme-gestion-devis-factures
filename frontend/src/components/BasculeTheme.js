/**
 * Bouton mode jour / nuit. « flottant » : en haut à droite des pages de connexion et d'inscription.
 */
import React, { useState } from 'react';
import { themeActuel, changerTheme } from '../utils/theme';

const trait = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };

export default function BasculeTheme({ flottant = false, compact = false }) {
  const [theme, setTheme] = useState(themeActuel);
  const sombre = theme === 'sombre';
  const basculer = () => { const t = sombre ? 'clair' : 'sombre'; changerTheme(t); setTheme(t); };
  const libelle = sombre ? 'Passer en mode jour' : 'Passer en mode nuit';
  return (
    <button type="button" className={'bascule-theme' + (flottant ? ' flottant' : '') + (compact ? ' compact' : '')} onClick={basculer}
      aria-label={libelle} title={libelle} aria-pressed={sombre}>
      {sombre ? (
        <svg viewBox="0 0 24 24" width="18" height="18" {...trait} aria-hidden="true">
          <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="18" height="18" {...trait} aria-hidden="true">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
        </svg>
      )}
      {!flottant && !compact && <span>{sombre ? 'Mode jour' : 'Mode nuit'}</span>}
    </button>
  );
}
