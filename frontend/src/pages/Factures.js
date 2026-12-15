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
  const peutCrediter = isAdmin && peut('factures', 'C');
  // Note de crédit : facture choisie, ses lignes, montant HT à créditer par ligne, motif
  const [nc, setNc] = useState(null);
  // Paiement reçu : enregistré par l'admin, avec sa date (demande du prof) ; le comptable le consulte
  const peutEncaisser = peut('paiements', 'C');
  const [paiement, setPaiement] = useState(null);   // { facture, date, montant, mode, reference }
  // Date locale AAAA-MM-JJ (toISOString passe en UTC et recule d'un jour en Belgique)
  const jourLocal = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const ouvrirPaiement = (f) => setPaiement({ facture: f, date: [jourLocal(new Date()), f.date_emission ? jourLocal(f.date_emission) : ''].sort().pop(), // jamais avant la date de la facture
    montant: parseFloat(f.montant_restant || 0).toFixed(2), mode: 'virement', reference: '' });
  const enregistrerPaiement = async () => {
    const p = paiement;
    try {
      const res = await axios.post(`${API_URL}/factures/${p.facture.id_facture}/paiement`,
        { date: p.date, montant: p.montant, mode: p.mode, reference: p.reference }, config);
      alert(res.data.message);
      setPaiement(null);
      fetchFactures();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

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
      link.setAttribute('download', `${String(numero).startsWith('NC-') ? 'note-credit' : 'facture'}-${numero}.pdf`);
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
      if (err.response?.status === 422 && d.code === 'verification') {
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

  // ---- Note de crédit -------------------------------------------------------
  const ouvrirNoteCredit = async (f) => {
    try {
      const res = await axios.get(`${API_URL}/factures/${f.id_facture}/lignes`, config);
      const { lignes, deja_credite_ttc } = res.data.data;
      setNc({ facture: f, lignes, deja: parseFloat(deja_credite_ttc || 0), montants: {}, motif: '', envoi: false });
    } catch (err) {
      alert(err.response?.data?.message || 'Impossible de lire les lignes de la facture');
    }
  };
  const setMontant = (id, v) => setNc(prev => ({ ...prev, montants: { ...prev.montants, [id]: v } }));
  const toutCrediter = () => setNc(prev => ({
    ...prev, montants: Object.fromEntries(prev.lignes.map(l => [l.id_ligne_facture, String(l.total_ligne)]))
  }));
  // Même calcul que le serveur : base par taux, TVA arrondie par taux
  const totauxNc = () => {
    if (!nc) return { parTaux: [], ht: 0, tva: 0, ttc: 0 };
    const bases = {};
    nc.lignes.forEach(l => {
      const m = parseFloat(String(nc.montants[l.id_ligne_facture] || '').replace(',', '.')) || 0;
      if (m > 0) bases[parseFloat(l.taux)] = (bases[parseFloat(l.taux)] || 0) + m;
    });
    const parTaux = Object.keys(bases).map(Number).sort((a, b) => b - a)
      .map(taux => ({ taux, base: bases[taux], tva: Math.round(bases[taux] * taux) / 100 }));
    const ht = parTaux.reduce((x, p) => x + p.base, 0);
    const tva = parTaux.reduce((x, p) => x + p.tva, 0);
    return { parTaux, ht, tva, ttc: Math.round((ht + tva) * 100) / 100 };
  };
  const emettreNoteCredit = async () => {
    const tot = totauxNc();
    if (!nc.motif.trim()) return alert('Indiquez le motif de la note de crédit');
    if (tot.ttc <= 0) return alert('Indiquez au moins un montant à créditer');
    if (!window.confirm(`Émettre une note de crédit de ${euro(tot.ttc)} TVAC sur ${nc.facture.numero_facture} ? Elle sera comptabilisée et ne pourra plus être modifiée.`)) return;
    setNc(prev => ({ ...prev, envoi: true }));
    try {
      const res = await axios.post(`${API_URL}/factures/${nc.facture.id_facture}/note-credit`, {
        motif: nc.motif,
        lignes: nc.lignes.map(l => ({
          id_ligne_facture: l.id_ligne_facture,
          montant_ht: parseFloat(String(nc.montants[l.id_ligne_facture] || '').replace(',', '.')) || 0
        }))
      }, config);
      alert('✅ ' + res.data.message);
      setNc(null);
      fetchFactures();
    } catch (err) {
      alert('❌ ' + (err.response?.data?.message || 'Erreur lors de la note de crédit'));
      setNc(prev => ({ ...prev, envoi: false }));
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
  const etatPeppol = (id) => STATUTS_PEPPOL[peppolStatus[id]?.statut] || { label: 'Envoyer Peppol', bg: '#ff9800', bloque: false };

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
        {isAdmin && factures.some(f => f.integrite === 'alerte' || f.integrite === 'archive_alteree') && (
          <div className="alerte erreur" role="alert">
            ⚠️ Facture(s) modifiée(s) dans la base après leur émission : {factures.filter(f => f.integrite === 'alerte' || f.integrite === 'archive_alteree').map(f => f.numero_facture).join(', ')}.
            Le PDF téléchargé reste celui de l'émission (archive) : c'est lui qui fait foi.
          </div>
        )}
        <section className="carte-section sans-marge">
          <table className="tableau tableau-factures cartes-mobile">
            <thead>
              <tr>
                <th>N°</th>
                {isAdmin && <th>Client</th>}
                <th>Date</th>
                <th className="col-echeance">Échéance</th>
                <th className="num">Montant TVAC</th>
                {isAdmin && <th className="num">Reste à payer</th>}
                <th>Statut</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {triees.length === 0 ? (
                <tr><td colSpan={isAdmin ? 8 : 6} className="vide">{isAdmin ? 'Aucune facture.' : "Vous n'avez pas encore de factures."}</td></tr>
              ) : triees.map(f => (
                <tr key={f.id_facture}>
                  <td className="fort numero-doc">
                    <span className="numero">{f.numero_facture}</span>
                    {f.type_document === 'note_credit' && f.id_facture_corrigee && (
                      <div className="discret petit">corrige {factures.find(x => x.id_facture === f.id_facture_corrigee)?.numero_facture || 'une facture'}</div>
                    )}
                    {f.type_document === 'note_credit' && f.motif && (
                      <div className="discret petit" title="Motif de la note de crédit">Motif : {f.motif}</div>
                    )}
                  </td>
                  {isAdmin && (
                    <td data-label="Client" className="cellule-client">
                      <div>{f.Client?.nom} {f.Client?.prenom}</div>
                      <div className="discret petit">{f.Client?.email}</div>
                    </td>
                  )}
                  <td data-label="Date" className="date">{dateFr(f.date_emission)}</td>
                  <td data-label="Échéance" className="date col-echeance">{dateFr(f.date_echeance)}</td>
                  <td data-label="Montant TVAC" className="num fort">{f.type_document === 'note_credit' ? '−' : ''}{euro(f.montant_ttc || 0)}</td>
                  {isAdmin && (
                    <td data-label="Reste à payer" className="num">{f.type_document === 'facture' && f.statut_document === 'emise' ? euro(f.montant_restant || 0) : '—'}</td>
                  )}
                  <td data-label="Statut">
                    {getStatutBadge(f)}
                    {f.integrite === 'ok' && isAdmin && <div className="discret petit" title="PDF et XML figés à l'émission, empreinte SHA-256">🔒 Archivée</div>}
                    {(f.integrite === 'alerte' || f.integrite === 'archive_alteree') && (
                      <div className="petit" style={{ color: 'var(--erreur)', fontWeight: 600 }}
                        title="La base ne correspond plus à l'archive d'émission : c'est l'archive qui fait foi">⚠️ Modifiée en base</div>
                    )}
                  </td>
                  <td data-label="Actions" className="cellule-actions">
                    <div className="groupe-boutons">
                      <button className="bouton petit secondaire" onClick={() => downloadPDF(f.id_facture, f.numero_facture)}>PDF</button>
                      {isAdmin && (
                        <button className="bouton petit secondaire" onClick={() => downloadPeppolXML(f.id_facture, f.numero_facture)}
                          title="Télécharger le fichier XML UBL 2.1">XML</button>
                      )}
                      {peutEncaisser && f.type_document === 'facture' && f.statut_document === 'emise' && parseFloat(f.montant_restant || 0) > 0 && (
                        <button className="bouton petit" onClick={() => ouvrirPaiement(f)}
                          title="Enregistrer un paiement reçu (avec sa date)">Paiement</button>
                      )}
                      {peutCrediter && f.type_document === 'facture' && f.statut_document === 'emise' && (
                        <button className="bouton petit secondaire" onClick={() => ouvrirNoteCredit(f)}
                          title="Créer une note de crédit sur cette facture">Note de crédit</button>
                      )}
                      {isAdmin && f.statut_document === 'emise' && (<>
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
                      </>)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      {nc && (() => {
        const tot = totauxNc();
        const restant = parseFloat(nc.facture.montant_ttc) - nc.deja;
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div style={{ background: 'var(--carte)', borderRadius: '12px', padding: '28px', width: '760px', maxWidth: '95vw', maxHeight: '90vh', overflow: 'auto' }}>
              <h2 style={{ margin: '0 0 6px 0', color: 'var(--bleu)' }}>Note de crédit sur {nc.facture.numero_facture}</h2>
              <p className="discret" style={{ margin: '0 0 18px 0' }}>
                Facture de {euro(nc.facture.montant_ttc)} TVAC · déjà crédité {euro(nc.deja)} · reste {euro(restant)}.
                Indiquez le montant HT à créditer sur chaque ligne : le taux de TVA de la ligne est repris.
              </p>
              <table className="tableau">
                <thead>
                  <tr><th>Ligne</th><th className="num">Total HT</th><th className="num">TVA</th><th className="num">À créditer (HT)</th></tr>
                </thead>
                <tbody>
                  {nc.lignes.map(l => (
                    <tr key={l.id_ligne_facture}>
                      <td>{l.intitule}</td>
                      <td className="num">{euro(l.total_ligne)}</td>
                      <td className="num">{parseFloat(l.taux).toLocaleString('fr-BE')} %</td>
                      <td className="num">
                        <input type="number" min="0" step="0.01" max={l.total_ligne}
                          value={nc.montants[l.id_ligne_facture] || ''}
                          onChange={e => setMontant(l.id_ligne_facture, e.target.value)}
                          style={{ width: '110px', padding: '6px', border: '1px solid var(--bord)', borderRadius: '6px', textAlign: 'right' }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="bouton petit secondaire" style={{ marginTop: '10px' }} onClick={toutCrediter}>Tout créditer (annuler la facture)</button>
              <div style={{ marginTop: '16px' }}>
                <label><strong>Motif (obligatoire)</strong></label>
                <input type="text" value={nc.motif} onChange={e => setNc(prev => ({ ...prev, motif: e.target.value }))}
                  placeholder="Ex. : geste commercial, erreur de quantité…"
                  style={{ width: '100%', padding: '10px', border: '1px solid var(--bord)', borderRadius: '6px', marginTop: '6px', boxSizing: 'border-box' }} />
              </div>
              <div style={{ background: 'var(--fond)', borderRadius: '8px', padding: '14px 18px', marginTop: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Total HT crédité</span><span>{euro(tot.ht)}</span></div>
                {tot.parTaux.map(p => (
                  <div key={p.taux} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>TVA {p.taux.toLocaleString('fr-BE')} % sur {euro(p.base)}</span><span>{euro(p.tva)}</span>
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', marginTop: '6px' }}>
                  <span>Note de crédit TVAC</span><span>−{euro(tot.ttc)}</span>
                </div>
                {tot.ttc > restant + 0.001 && <div style={{ color: 'var(--erreur)', marginTop: '6px' }}>Montant supérieur au reste de la facture : la note sera refusée.</div>}
              </div>
              <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
                <button className="bouton" onClick={emettreNoteCredit} disabled={nc.envoi}>{nc.envoi ? 'Émission…' : 'Émettre la note de crédit'}</button>
                <button className="bouton secondaire" onClick={() => setNc(null)} disabled={nc.envoi}>Annuler</button>
              </div>
            </div>
          </div>
        );
      })()}

      {paiement && (
        <div className="fenetre-voile" onClick={() => setPaiement(null)}>
          <div className="fenetre" role="dialog" aria-label="Enregistrer un paiement" onClick={e => e.stopPropagation()}>
            <h2>Paiement reçu sur {paiement.facture.numero_facture}</h2>
            <p className="discret">{paiement.facture.Client?.nom} {paiement.facture.Client?.prenom}</p>
            <div className="resume-montants">
              <div><span>Facture TVAC</span><strong>{euro(paiement.facture.montant_ttc)}</strong></div>
              <div className="accent"><span>Reste à payer (notes de crédit déduites)</span><strong>{euro(paiement.facture.montant_restant)}</strong></div>
            </div>
            <label className="champ">Date du paiement (date réelle, sur le relevé)
              <input type="date" value={paiement.date} onChange={e => setPaiement({ ...paiement, date: e.target.value })} />
            </label>
            <label className="champ">Montant reçu (€)
              <input type="number" min="0.01" step="0.01" value={paiement.montant} onChange={e => setPaiement({ ...paiement, montant: e.target.value })} />
            </label>
            <label className="champ">Mode
              <select value={paiement.mode} onChange={e => setPaiement({ ...paiement, mode: e.target.value })}>
                <option value="virement">Virement</option><option value="carte">Carte</option>
                <option value="especes">Espèces</option><option value="cheque">Chèque</option>
              </select>
            </label>
            <label className="champ">Référence (facultatif)
              <input type="text" value={paiement.reference} placeholder="ex. communication du virement" onChange={e => setPaiement({ ...paiement, reference: e.target.value })} />
            </label>
            <p className="discret petit">L'écriture de banque (550 Banque au débit, 400 Clients au crédit) est créée à la date du paiement.</p>
            <div className="fenetre-actions">
              <button className="bouton secondaire" onClick={() => setPaiement(null)}>Annuler</button>
              <button className="bouton" onClick={enregistrerPaiement}>Enregistrer le paiement</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Factures;