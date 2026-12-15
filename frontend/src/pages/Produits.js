/**
 * Catalogue des produits (lecture). Même liste que le formulaire de devis : utils/catalogue.js.
 */
import React from 'react';
import { euro } from '../utils/format';
import { PRODUITS, CATEGORIES } from '../utils/catalogue';
import { peut } from '../permissions/droits';

// Petits pictogrammes dessinés (pas de photo de marque) : panneau, onduleur, batterie
const Picto = ({ categorie }) => {
  const commun = { width: 56, height: 56, viewBox: '0 0 56 56', fill: 'none', 'aria-hidden': true };
  if (categorie === 'onduleur') {
    return (
      <svg {...commun}>
        <rect x="10" y="8" width="36" height="40" rx="6" fill="#EAF3FC" stroke="#1A6AD6" strokeWidth="2.5" />
        <path d="M18 30c3-6 6-6 9 0s6 6 9 0" stroke="#1A6AD6" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="28" cy="18" r="3" fill="#FDC232" />
      </svg>
    );
  }
  if (categorie === 'batterie') {
    return (
      <svg {...commun}>
        <rect x="9" y="14" width="34" height="28" rx="5" fill="#EAF3FC" stroke="#1A6AD6" strokeWidth="2.5" />
        <rect x="43" y="23" width="5" height="10" rx="2" fill="#1A6AD6" />
        <path d="M27 19l-6 10h6l-2 9 8-12h-6l2-7z" fill="#FDC232" stroke="#B86A00" strokeWidth="1" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg {...commun}>
      <circle cx="44" cy="11" r="6" fill="#FDC232" />
      <path d="M8 44l6-24h30l-6 24z" fill="#1A6AD6" stroke="#0E2A4A" strokeWidth="2" strokeLinejoin="round" />
      <path d="M11 32h30M21.5 20l-4 24M31.5 20l-4 24" stroke="#B9DAF0" strokeWidth="1.6" />
      <path d="M26 44v6M19 50h14" stroke="#0E2A4A" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
};

const Produits = () => {
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  // L'appel à demander un devis ne concerne que le client (l'équipe crée les devis depuis la page Devis)
  const peutDemander = user.role === 'client' && peut('devis', 'C');

  return (
    <div>
      <div className="entete-page">
        <h1>Nos produits solaires</h1>
        <p>Catalogue indicatif · prix HTVA · un devis peut aussi contenir des postes sur mesure</p>
      </div>

      <div className="contenu-page" style={{ padding: '12px 28px 28px' }}>
        <div className="grille-produits">
          {PRODUITS.map((p) => (
            <article key={p.id} className="carte-produit">
              <div className="carte-produit-picto"><Picto categorie={p.categorie} /></div>
              <span className="badge info">{CATEGORIES[p.categorie]}</span>
              <h3>{p.nom}</h3>
              <p className="discret">{p.desc}</p>
              <div className="carte-produit-prix">
                {euro(p.prix)} <span className="discret petit">HTVA</span>
              </div>
            </article>
          ))}
        </div>

        {peutDemander && (
          <section className="appel-devis">
            <div>
              <h2>Un projet d'installation ?</h2>
              <p>Décrivez votre besoin dans une demande de devis : notre équipe revient vers vous avec une offre chiffrée.</p>
            </div>
            <a className="bouton" href="/devis">Demander un devis</a>
          </section>
        )}
      </div>
    </div>
  );
};

export default Produits;
