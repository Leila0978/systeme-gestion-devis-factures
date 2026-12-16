/**
 * Coquille commune à toutes les pages connectées :
 *  - ordinateur (≥ 900 px) : menu latéral fixe ;
 *  - téléphone / tablette : barre du haut + menu en tiroir (bouton ☰).
 * Les entrées du menu viennent de permissions/menu.js : chaque rôle ne voit que ses pages.
 */
import React, { useState, useEffect } from 'react';
import { NavLink, Link, Outlet, useLocation } from 'react-router-dom';
import { menuPour } from '../permissions/menu';
import { LIBELLES_ROLES, deconnecter } from '../permissions/droits';
import BasculeTheme from './BasculeTheme';
import LogoIcone from './LogoIcone';

// Icônes au trait (même épaisseur partout), à la place des emojis
const trait = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
const ICONES = {
  '/dashboard': <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  '/comptes': <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  '/clients': <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></>,
  '/collaborateurs': <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></>,
  '/devis': <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>,
  '/factures': <><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
  '/ecritures': <><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13 7l4 4" /></>,
  '/achats': <><path d="M3 4h2l2.4 11h10.2L20 8H6.2" /><circle cx="9" cy="19" r="1.5" /><circle cx="17" cy="19" r="1.5" /></>,
  '/tva': <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  '/comptabilite': <><path d="M4 4h16v16H4z" /><path d="M4 9h16M9 9v11" /></>,
  '/produits': <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
};
const Icone = ({ chemin }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...trait}>{ICONES[chemin] || <circle cx="12" cy="12" r="8" />}</svg>
);

export const Marque = () => (
  <Link to="/dashboard" className="menu-marque" aria-label="Anneessens & Co — tableau de bord">
    <LogoIcone taille={40} />
    <div>
      <div className="menu-marque-nom">ANNEESSENS</div>
      <div className="menu-marque-sous">&amp; Co · Solaire</div>
    </div>
  </Link>
);

export default function Coquille() {
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const [ouvert, setOuvert] = useState(false);
  const location = useLocation();
  useEffect(() => { setOuvert(false); }, [location.pathname]);   // le tiroir se ferme après un clic

  const nom = [user.prenom, user.nom].filter(Boolean).join(' ') || user.email || 'Utilisateur';

  return (
    <div className="coquille">
      <header className="barre-mobile">
        <Marque />
        <span className="espaceur-barre" />
        <BasculeTheme compact />
        <button className="bouton-menu" onClick={() => setOuvert(true)} aria-label="Ouvrir le menu">
          <svg viewBox="0 0 24 24" width="22" height="22" {...trait}><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
      </header>

      <div className={'voile' + (ouvert ? ' ouvert' : '')} onClick={() => setOuvert(false)} />

      <nav className={'menu-lateral' + (ouvert ? ' ouvert' : '')} aria-label="Menu principal">
        <Marque />
        <ul className="menu-liens">
          {menuPour(user).map((m) => (
            <li key={m.chemin}>
              <NavLink to={m.chemin} className={({ isActive }) => 'menu-lien' + (isActive ? ' actif' : '')}>
                <Icone chemin={m.chemin} />
                <span>{m.libelle}</span>
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="menu-utilisateur">
          <div className="menu-profil">
            <span className="menu-avatar">{nom.charAt(0).toUpperCase()}</span>
            <div style={{ minWidth: 0 }}>
              <div className="menu-nom">{nom}</div>
              <div className="menu-role">{LIBELLES_ROLES[user.role] || user.role}</div>
            </div>
          </div>
          <BasculeTheme />
          <button className="bouton-sortie" onClick={() => deconnecter()}>
            <svg viewBox="0 0 24 24" width="18" height="18" {...trait}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" /></svg>
            Déconnexion
          </button>
        </div>
      </nav>

      <main className="coquille-contenu">
        <Outlet />
      </main>
    </div>
  );
}
