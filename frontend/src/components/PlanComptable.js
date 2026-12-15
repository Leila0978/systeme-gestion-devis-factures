/** Onglet « Plan comptable » : tous les comptes du PCMN, par classe, avec recherche. */
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { CLASSES_PCMN, chercherComptes, parClasse } from '../utils/pcmn';

const TYPES = { actif: 'Actif', passif: 'Passif', charge: 'Charge', produit: 'Produit' };

export default function PlanComptable() {
  const [comptes, setComptes] = useState(null);
  const [texte, setTexte] = useState('');
  const [classe, setClasse] = useState('');
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    axios.get('/api/ecritures/comptes', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
      .then((r) => setComptes(r.data.data || []))
      .catch((e) => setErreur(e.response?.data?.message || e.message));
  }, []);

  if (erreur) return <div className="alerte erreur">{erreur}</div>;
  if (!comptes) return <div className="alerte">Chargement…</div>;
  const trouves = chercherComptes(comptes, texte).filter((c) => !classe || String(c.classe) === classe);

  return (
    <>
      <div className="filtres masquer-impression">
        <label>Rechercher
          <input type="search" placeholder="Numéro ou nom du compte" value={texte} onChange={(e) => setTexte(e.target.value)} />
        </label>
        <label>Classe
          <select value={classe} onChange={(e) => setClasse(e.target.value)}>
            <option value="">Toutes les classes</option>
            {Object.keys(CLASSES_PCMN).map((k) => <option key={k} value={k}>Classe {k}</option>)}
          </select>
        </label>
        <span className="discret">{trouves.length} compte{trouves.length > 1 ? 's' : ''} sur {comptes.length}</span>
      </div>
      {trouves.length === 0 && <section className="carte-section"><p className="vide">Aucun compte trouvé.</p></section>}
      {parClasse(trouves).map(([k, cs]) => (
        <section key={k} className="carte-section sans-marge">
          <h3 className="titre-section">Classe {k} · {CLASSES_PCMN[k]}</h3>
          <table className="tableau">
            <thead><tr><th style={{ width: 90 }}>Compte</th><th>Libellé</th><th style={{ width: 90 }}>Type</th></tr></thead>
            <tbody>
              {cs.map((c) => (
                <tr key={c.numero}><td className="code">{c.numero}</td><td>{c.libelle}</td><td>{TYPES[c.type] || c.type}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
