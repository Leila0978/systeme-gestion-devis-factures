import React from 'react';
import { LIBELLES_ROLES, utilisateurCourant } from './droits';

const AccesRefuse = () => {
  const user = utilisateurCourant();
  return (
    <div style={{ minHeight: '100vh', background: 'var(--fond)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: 'var(--carte)', padding: '40px', borderRadius: '16px', boxShadow: '0 2px 12px rgba(0,0,0,0.1)', maxWidth: '460px', textAlign: 'center' }}>
        <div style={{ fontSize: '56px' }}>⛔</div>
        <h1 style={{ margin: '10px 0', color: 'var(--erreur)' }}>Accès refusé</h1>
        <p style={{ color: 'var(--texte-2)' }}>
          Votre rôle ({LIBELLES_ROLES[user.role] || user.role || 'inconnu'}) ne donne pas accès à cette page.
        </p>
        <a href="/dashboard" style={{ display: 'inline-block', marginTop: '15px', padding: '10px 20px', background: 'var(--bleu)', color: 'white', borderRadius: '8px', textDecoration: 'none' }}>
          ← Retour au tableau de bord
        </a>
      </div>
    </div>
  );
};

export default AccesRefuse;
