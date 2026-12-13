import React, { useState, useEffect } from 'react';
import { euro } from '../utils/format';
import axios from 'axios';
import { peut } from '../permissions/droits';

const API_URL = '/api';

const Factures = () => {
  const [factures, setFactures] = useState([]);
  const [peppolLoading, setPeppolLoading] = useState({});
  const [peppolStatus, setPeppolStatus] = useState({});
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const token = localStorage.getItem('token');
  const config = { headers: { Authorization: `Bearer ${token}` } };
  // Étape 3 (B.1) : vue « interne » (super-admin, admin, comptable) ; PEPPOL selon la matrice.
  const isAdmin = user.role !== 'client';
  const peutEnvoyerPeppol = peut('peppol', 'C');

  useEffect(() => {
    fetchFactures();
  }, []);

  const fetchFactures = async () => {
    try {
      const res = await axios.get(`${API_URL}/factures`, config);
      let data = res.data.data || [];
      if (!isAdmin) {
        data = data.filter(f => f.Client?.email === user.email);
      }
      setFactures(data);
      
      // Vérifier le statut PEPPOL pour chaque facture
      if (peut('peppol', 'L')) data.forEach(f => checkPeppolStatus(f.id_facture));
    } catch (err) {
      console.error('Erreur:', err);
    }
  };

  // Étape 5 : statut réel de la transmission (en_attente, envoye, accepte, rejete, erreur)
  const checkPeppolStatus = async (id) => {
    try {
      const res = await axios.get(`${API_URL}/peppol/facture/${id}/status`, config);
      setPeppolStatus(prev => ({ ...prev, [id]: res.data.data.transmission }));
    } catch (err) {
      console.error('Erreur statut PEPPOL:', err);
    }
  };

  const downloadPDF = async (id, numero) => {
    try {
      const response = await axios.get(`${API_URL}/factures/${id}/pdf`, {
        ...config,
        responseType: 'blob'
      });
      
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `facture-${numero}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert('Erreur lors du téléchargement du PDF');
      console.error(err);
    }
  };

  const downloadPeppolXML = async (id, numero) => {
    try {
      const response = await axios.get(`${API_URL}/peppol/facture/${id}/xml`, {
        ...config,
        responseType: 'blob'
      });
      
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/xml' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `PEPPOL_${numero}.xml`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert('Erreur lors du téléchargement du XML PEPPOL');
      console.error(err);
    }
  };

  // Étape 5 : le serveur fait les contrôles C0 à C6 et renvoie un message clair, qu'on affiche tel quel.
  const sendPeppol = async (id, verificationFaite = false) => {
    if (!verificationFaite && !window.confirm('Envoyer cette facture via le réseau PEPPOL ?')) return;

    setPeppolLoading(prev => ({ ...prev, [id]: true }));

    try {
      const res = await axios.post(`${API_URL}/peppol/facture/${id}/send`, verificationFaite ? { verificationFaite: true } : {}, config);
      alert(`${res.status === 202 ? '📨' : '✅'} ${res.data.message}${res.data.avertissement ? `\n\n⚠️ ${res.data.avertissement}` : ''}`);
    } catch (err) {
      const d = err.response?.data || {};
      if (err.response?.status === 409 && d.code === 'verification') {
        if (window.confirm(`${d.message}\n\nAvez-vous vérifié sur la plateforme que la facture n'a pas été reçue ? (OK = renvoyer)`)) {
          setPeppolLoading(prev => ({ ...prev, [id]: false }));
          return sendPeppol(id, true);
        }
      } else {
        const details = Array.isArray(d.details) && d.details.length ? `\n\nDétail : ${d.details.join(' ; ')}` : '';
        alert(`❌ ${d.message || "Erreur lors de l'envoi PEPPOL"}${details}`);
      }
      console.error(err);
    } finally {
      setPeppolLoading(prev => ({ ...prev, [id]: false }));
      checkPeppolStatus(id);
    }
  };

  // Libellé et couleur du bouton selon le statut de la transmission
  const STATUTS_PEPPOL = {
    en_attente: { label: 'En cours', bg: '#9e9e9e', bloque: true },
    envoye: { label: 'Envoyée', bg: '#2196f3', bloque: true },
    accepte: { label: 'Transmise ✓', bg: '#4caf50', bloque: true },
    rejete: { label: 'Rejetée — renvoyer', bg: '#f44336', bloque: false },
    erreur: { label: 'Erreur — renvoyer', bg: '#9c27b0', bloque: false },
  };
  const etatPeppol = (id) => STATUTS_PEPPOL[peppolStatus[id]?.statut] || { label: 'Envoyer', bg: '#ff9800', bloque: false };

  const getStatutBadge = (f) => {
    if (f.statut_document === 'brouillon') return <span className="badge neutre">Brouillon</span>;
    if (f.type_document === 'note_credit') return <span className="badge info">Note de crédit</span>;
    const styles = {
      non_payee: { cls: 'attention', label: 'Non payée' },
      partielle: { cls: 'attention', label: 'Partielle' },
      payee: { cls: 'ok', label: 'Payée' },
      en_retard: { cls: 'erreur', label: 'En retard' }
    };
    const st = styles[f.statut_paiement] || styles.non_payee;
    return <span className={'badge ' + st.cls}>{st.label}</span>;
  };

  // Documents émis d'abord (les plus récents en haut), brouillons PEPPOL ensuite
  const triees = [...factures].sort((x, y) =>
    ((x.statut_document === 'brouillon') - (y.statut_document === 'brouillon'))
    || (new Date(y.date_emission) - new Date(x.date_emission)) || (y.id_facture - x.id_facture));
  const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-BE') : '—');

  return (
    <div>
      <div className="entete-page entete-avec-actions">
        <div>
          <h1>{isAdmin ? 'Factures' : 'Mes factures'}</h1>
          <p>{isAdmin ? 'Factures et notes de crédit · envoi PEPPOL (UBL 2.1, BIS 3.0)' : 'Téléchargez vos factures en PDF'}</p>
        </div>
      </div>

      <div className="contenu-page" style={{ padding: '12px 28px 28px' }}>
        <section className="carte-section sans-marge">
          <table className="tableau tableau-factures">
            <thead>
              <tr>
                <th>N°</th>
                {isAdmin && <th>Client</th>}
                <th>Date</th>
                <th>Échéance</th>
                <th className="num">Montant TVAC</th>
                <th>Statut</th>
                <th>Documents</th>
                {isAdmin && <th>PEPPOL</th>}
              </tr>
            </thead>
            <tbody>
              {triees.length === 0 ? (
                <tr><td colSpan={isAdmin ? 8 : 6} className="vide">{isAdmin ? 'Aucune facture.' : "Vous n'avez pas encore de factures."}</td></tr>
              ) : triees.map(f => (
                <tr key={f.id_facture}>
                  <td className="fort">{f.numero_facture}</td>
                  {isAdmin && (
                    <td>
                      <div>{f.Client?.nom} {f.Client?.prenom}</div>
                      <div className="discret petit">{f.Client?.email}</div>
                    </td>
                  )}
                  <td>{dateFr(f.date_emission)}</td>
                  <td>{dateFr(f.date_echeance)}</td>
                  <td className="num fort">{f.type_document === 'note_credit' ? '−' : ''}{euro(f.montant_ttc || 0)}</td>
                  <td>{getStatutBadge(f)}</td>
                  <td>
                    <div className="groupe-boutons">
                      <button className="bouton petit secondaire" onClick={() => downloadPDF(f.id_facture, f.numero_facture)}>PDF</button>
                      {isAdmin && (
                        <button className="bouton petit secondaire" onClick={() => downloadPeppolXML(f.id_facture, f.numero_facture)}
                          title="Télécharger le fichier XML UBL 2.1">XML</button>
                      )}
                    </div>
                  </td>
                  {isAdmin && (
                    <td>
                      {peutEnvoyerPeppol ? (
                        <button
                          className={'bouton petit ' + (etatPeppol(f.id_facture).bloque ? 'secondaire' : '')}
                          onClick={() => sendPeppol(f.id_facture)}
                          disabled={peppolLoading[f.id_facture] || etatPeppol(f.id_facture).bloque}
                          title={peppolStatus[f.id_facture]
                            ? `Statut PEPPOL : ${peppolStatus[f.id_facture].statut}${peppolStatus[f.id_facture].reference_plateforme ? ` — référence ${peppolStatus[f.id_facture].reference_plateforme}` : ''}${peppolStatus[f.id_facture].motif ? ` — ${peppolStatus[f.id_facture].motif}` : ''}`
                            : 'Envoyer via le réseau PEPPOL'}
                        >
                          {peppolLoading[f.id_facture] ? 'Envoi…' : etatPeppol(f.id_facture).label}
                        </button>
                      ) : (
                        peppolStatus[f.id_facture] && <span className="discret petit">{etatPeppol(f.id_facture).label.replace(' — renvoyer', '')}</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
};

export default Factures;
