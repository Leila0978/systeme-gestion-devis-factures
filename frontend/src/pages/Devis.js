import React, { useState, useEffect } from 'react';
import { euro } from '../utils/format';
import axios from 'axios';
import { peut } from '../permissions/droits';

const API_URL = '/api';

const Devis = () => {
  const [devis, setDevis] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [lignes, setLignes] = useState([{ produit_id: '', quantite: 1, id_taux: '' }]);
  const [formData, setFormData] = useState({ notes: '' });
  const [totaux, setTotaux] = useState({ htva: 0, tva: 0, tvac: 0, parTaux: [] });
  // Taux de TVA proposés (21, 12, 6, 0 %) : l'admin choisit le taux de chaque ligne
  const [tauxListe, setTauxListe] = useState([]);
  const [clients, setClients] = useState([]);
  const [idClient, setIdClient] = useState('');
  const [expandedDevis, setExpandedDevis] = useState(null);
  
  // État pour la remise
  const [showRemiseModal, setShowRemiseModal] = useState(null);
  const [remiseData, setRemiseData] = useState({ pourcentage: 0, raison: '' });

  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const token = localStorage.getItem('token');
  const config = { headers: { Authorization: `Bearer ${token}` } };
  // Étape 3 (B.1) : vue « interne » pour super-admin, admin et comptable ; actions selon la matrice.
  const isAdmin = user.role !== 'client';
  const peutModifier = peut('devis', 'M');
  const peutCreer = peut('devis', 'C');

  const produits = [
    { id: 1, nom: 'Panneau Solaire Monocristallin 305W', prix: 224.95 },
    { id: 2, nom: 'Aiko 445Wp Lichtgewicht', prix: 139.63 },
    { id: 3, nom: 'Panneau Solaire Polycristallin 270W', prix: 164.95 },
    { id: 4, nom: 'Onduleur Phoenix 12V/500W', prix: 189.00 },
    { id: 5, nom: 'Batterie Lithium 12.8V 200Ah', prix: 1299.00 }
  ];

  useEffect(() => {
    fetchDevis();
    axios.get(`${API_URL}/devis/taux`, config)
      .then(r => setTauxListe(r.data.data || []))
      .catch(() => setTauxListe([]));
    if (isAdmin && peut('clients', 'L')) {
      axios.get(`${API_URL}/clients`, config)
        .then(r => setClients(r.data.data || []))
        .catch(() => setClients([]));
    }
  }, []);
  useEffect(() => { calculerTotaux(); }, [lignes, tauxListe]);

  // Taux de 21 % : valeur par défaut d'une nouvelle ligne
  const taux21 = () => (tauxListe.find(t => parseFloat(t.taux) === 21) || {}).id_taux || '';
  const tauxDe = (idTaux) => {
    const t = tauxListe.find(x => String(x.id_taux) === String(idTaux));
    return t ? parseFloat(t.taux) : 21;
  };
  const pct = (taux) => `${parseFloat(taux).toLocaleString('fr-BE')} %`;

  // TVA taux par taux : on additionne les bases de chaque taux, puis on arrondit la TVA de chaque taux
  const tvaParTaux = (lignesHT, remise = 0) => {
    const bases = {};
    lignesHT.forEach(({ taux, base }) => { bases[taux] = (bases[taux] || 0) + base; });
    return Object.keys(bases).map(Number).sort((a, b) => b - a).map(taux => {
      const baseR = Math.round(bases[taux] * (1 - remise / 100) * 100) / 100;
      return { taux, base: baseR, tva: Math.round(baseR * taux) / 100 };
    });
  };

  const calculerTotaux = () => {
    const lignesHT = lignes.filter(l => l.produit_id).map(l => {
      const p = produits.find(x => x.id === parseInt(l.produit_id));
      return { taux: isAdmin ? tauxDe(l.id_taux || taux21()) : 21, base: parseFloat(l.quantite || 0) * (p?.prix || 0) };
    });
    const parTaux = tvaParTaux(lignesHT);
    const htva = parTaux.reduce((s2, x) => s2 + x.base, 0);
    const tva = parTaux.reduce((s2, x) => s2 + x.tva, 0);
    setTotaux({ htva: htva.toFixed(2), tva: tva.toFixed(2), tvac: (htva + tva).toFixed(2), parTaux });
  };

  // L'admin change le taux d'une ligne d'un devis pas encore accepté
  const changerTaux = async (idDevis, idLigne, idTaux) => {
    try {
      await axios.patch(`${API_URL}/devis/${idDevis}/lignes/${idLigne}/taux`, { id_taux: idTaux }, config);
    } catch (err) {
      alert(messageErreur(err));
    }
    fetchDevis();
  };

  const fetchDevis = async () => {
    try {
      const res = await axios.get(`${API_URL}/devis`, config);
      let data = res.data.data || [];
      if (!isAdmin) data = data.filter(d => d.Client?.email === user.email);
      setDevis(data);
    } catch (err) { console.error(err); }
  };

  const updateLigne = (i, field, val) => {
    const newL = [...lignes];
    newL[i][field] = val;
    setLignes(newL);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (lignes.every(l => !l.produit_id)) return alert('Ajoutez au moins un produit');
    if (isAdmin && !idClient) return alert('Choisissez le client du devis');
    try {
      const response = await axios.post(`${API_URL}/devis`, {
        ...formData,
        id_client: isAdmin ? idClient : undefined,
        lignes: lignes.filter(l => l.produit_id).map(l => {
          const p = produits.find(x => x.id === parseInt(l.produit_id));
          return { description_personnalisee: p?.nom, prix_unitaire: p?.prix, quantite: l.quantite,
                   id_taux: isAdmin ? (l.id_taux || taux21()) : undefined };
        })
      }, config);
      if (response.data.success) {
        alert(isAdmin ? 'Devis créé !' : 'Demande envoyée !');
        setShowForm(false);
        setLignes([{ produit_id: '', quantite: 1, id_taux: '' }]);
        setIdClient('');
        fetchDevis();
      }
    } catch (err) { alert('Erreur: ' + (err.response?.data?.message || err.message)); }
  };

  // Message du serveur en cas de refus (422 refus d'une règle, 403 droits)
  const messageErreur = (err) =>
    (err.response && err.response.data && err.response.data.message) || err.message;

  const handleDelete = async (id) => {
    if (window.confirm('Supprimer ?')) {
      try {
        await axios.delete(`${API_URL}/devis/${id}`, config);
      } catch (err) {
        alert(messageErreur(err));
      }
      fetchDevis();
    }
  };

  const updateStatut = async (id, statut) => {
    try {
      await axios.patch(`${API_URL}/devis/${id}/statut`, { statut }, config);
    } catch (err) {
      alert(messageErreur(err));
    }
    fetchDevis();
  };

  // ---- Facturation d'un devis accepté : acompte / avancement (%) ou solde ----------
  const [facturation, setFacturation] = useState(null);   // { devis, reste, type, pourcentage }
  const convertir = async (id) => {
    const d = devis.find(x => x.id_devis === id);
    try {
      const r = await axios.get(`${API_URL}/devis/${id}/reste`, config);
      setFacturation({ devis: d, reste: r.data.data, type: r.data.data.factures.length ? 'solde' : 'acompte', pourcentage: 30 });
    } catch (err) {
      alert(messageErreur(err));
    }
  };
  const emettreFacture = async () => {
    const f = facturation;
    try {
      const res = await axios.post(`${API_URL}/devis/${f.devis.id_devis}/convertir-facture`,
        { type: f.type, pourcentage: f.type === 'solde' ? undefined : f.pourcentage }, config);
      alert(res.data.message);
      setFacturation(null);
    } catch (err) {
      alert(messageErreur(err));
    }
    fetchDevis();
  };

  const toggleDetails = (id) => {
    setExpandedDevis(expandedDevis === id ? null : id);
  };

  // Fonction pour appliquer la remise
  const appliquerRemise = async (id) => {
    if (!remiseData.pourcentage || remiseData.pourcentage <= 0) {
      return alert('Veuillez entrer un pourcentage de remise valide');
    }
    if (!remiseData.raison.trim()) {
      return alert('Veuillez indiquer la raison de la remise');
    }

    try {
      await axios.patch(`${API_URL}/devis/${id}/remise`, {
        remise: remiseData.pourcentage,
        raison_remise: remiseData.raison
      }, config);
      
      alert(`Remise de ${remiseData.pourcentage}% appliquée avec succès !`);
      setShowRemiseModal(null);
      setRemiseData({ pourcentage: 0, raison: '' });
      fetchDevis();
    } catch (err) {
      alert('Erreur: ' + (err.response?.data?.message || err.message));
    }
  };

  const getStatut = (s) => {
    const colors = { brouillon: '#ff9800', envoye: '#2196f3', accepte: '#4caf50', refuse: '#f44336' };
    const labels = { brouillon: 'En attente', envoye: 'Envoyé', accepte: 'Accepté', refuse: 'Refusé' };
    return <span style={{ background: colors[s] || '#999', color: '#fff', padding: '4px 12px', borderRadius: '15px', fontSize: '12px', fontWeight: 'bold' }}>{labels[s] || s}</span>;
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--fond)' }}>
      {/* Modal Remise */}
      {showRemiseModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'white', padding: '30px', borderRadius: '15px', width: '90%', maxWidth: '450px', boxShadow: '0 10px 40px rgba(0,0,0,0.3)' }}>
            <h2 style={{ margin: '0 0 20px 0', color: 'var(--bleu)', display: 'flex', alignItems: 'center', gap: '10px' }}>
              🏷️ Appliquer une Remise
            </h2>
            
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#333' }}>
                Pourcentage de remise (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={remiseData.pourcentage}
                onChange={(e) => setRemiseData({ ...remiseData, pourcentage: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', padding: '12px', border: '2px solid #ddd', borderRadius: '8px', fontSize: '18px', textAlign: 'center' }}
                placeholder="Ex: 10"
              />
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#333' }}>
                Raison de la remise
              </label>
              <textarea
                value={remiseData.raison}
                onChange={(e) => setRemiseData({ ...remiseData, raison: e.target.value })}
                style={{ width: '100%', padding: '12px', border: '2px solid #ddd', borderRadius: '8px', fontSize: '14px', minHeight: '80px', resize: 'vertical' }}
                placeholder="Ex: Fidélité client, Offre promotionnelle, Remise commerciale..."
              />
            </div>

            {remiseData.pourcentage > 0 && (
              <div style={{ background: '#e8f5e9', padding: '15px', borderRadius: '8px', marginBottom: '20px' }}>
                <div style={{ color: '#2e7d32', fontWeight: 'bold' }}>
                  Aperçu: -{remiseData.pourcentage}% de remise
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                onClick={() => appliquerRemise(showRemiseModal)}
                style={{ flex: 1, padding: '12px', background: '#4caf50', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '16px' }}
              >
                ✓ Appliquer
              </button>
              <button
                onClick={() => { setShowRemiseModal(null); setRemiseData({ pourcentage: 0, raison: '' }); }}
                style={{ flex: 1, padding: '12px', background: '#95a5a6', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' }}
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="entete-page entete-avec-actions">
        <div>
          <h1>{isAdmin ? 'Devis' : 'Mes demandes de devis'}</h1>
          <p>{devis.length} devis au total</p>
        </div>
        {!isAdmin && (
          <button className="bouton" onClick={() => setShowForm(true)}>+ Nouvelle demande</button>
        )}
        {isAdmin && peutCreer && (
          <button className="bouton" onClick={() => setShowForm(true)}>+ Nouveau devis</button>
        )}
      </div>

      <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '20px' }}>
        
        {showForm && (!isAdmin || peutCreer) && (
          <div style={{ background: '#fff', padding: '25px', borderRadius: '12px', marginBottom: '20px', boxShadow: '0 4px 15px rgba(0,0,0,0.1)' }}>
            <h2 style={{ color: 'var(--bleu)', margin: '0 0 20px 0' }}>📝 {isAdmin ? 'Nouveau devis' : 'Nouvelle Demande de Devis'}</h2>
            <div style={{ background: '#f0f7ff', padding: '15px', borderRadius: '8px', marginBottom: '20px' }}>
              {isAdmin ? (
                <label><strong>Client : </strong>
                  <select value={idClient} onChange={e => setIdClient(e.target.value)} style={{ padding: '8px', border: '1px solid #ddd', borderRadius: '6px', minWidth: '260px' }}>
                    <option value="">-- Choisir un client --</option>
                    {clients.map(c => <option key={c.id_client} value={c.id_client}>{c.nom} {c.prenom || ''}{c.numero_tva ? ` (${c.numero_tva})` : ''}</option>)}
                  </select>
                </label>
              ) : (
                <><strong>Client:</strong> {user.prenom} {user.nom} - {user.email}</>
              )}
            </div>
            {isAdmin && <p style={{ margin: '0 0 15px 0', color: '#666' }}>Choisissez le taux de TVA de chaque ligne (21 %, 12 %, 6 % ou 0 %).</p>}
            <form onSubmit={handleSubmit}>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px' }}>
                <thead>
                  <tr>
                    <th style={{ background: 'var(--bleu)', color: '#fff', padding: '12px', textAlign: 'left' }}>Produit</th>
                    <th style={{ background: 'var(--bleu)', color: '#fff', padding: '12px', textAlign: 'right', width: '100px' }}>Prix unit.</th>
                    <th style={{ background: 'var(--bleu)', color: '#fff', padding: '12px', textAlign: 'center', width: '80px' }}>Qté</th>
                    {isAdmin && <th style={{ background: 'var(--bleu)', color: '#fff', padding: '12px', textAlign: 'center', width: '110px' }}>TVA</th>}
                    <th style={{ background: 'var(--bleu)', color: '#fff', padding: '12px', textAlign: 'right', width: '100px' }}>Total HT</th>
                    <th style={{ background: 'var(--bleu)', color: '#fff', padding: '12px', width: '50px' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l, i) => {
                    const p = produits.find(x => x.id === parseInt(l.produit_id));
                    return (
                      <tr key={i}>
                        <td style={{ padding: '12px', borderBottom: '1px solid #eee' }}>
                          <select value={l.produit_id} onChange={e => updateLigne(i, 'produit_id', e.target.value)} style={{ width: '100%', padding: '10px', border: '1px solid #ddd', borderRadius: '6px' }}>
                            <option value="">-- Choisir un produit --</option>
                            {produits.map(pr => <option key={pr.id} value={pr.id}>{pr.nom}</option>)}
                          </select>
                        </td>
                        <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'right' }}>{p ? `${p.prix.toFixed(2)} €` : '-'}</td>
                        <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'center' }}>
                          <input type="number" min="1" value={l.quantite} onChange={e => updateLigne(i, 'quantite', e.target.value)} style={{ width: '60px', padding: '10px', border: '1px solid #ddd', borderRadius: '6px', textAlign: 'center' }} />
                        </td>
                        {isAdmin && (
                          <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'center' }}>
                            <select value={l.id_taux || taux21()} onChange={e => updateLigne(i, 'id_taux', e.target.value)} style={{ padding: '8px', border: '1px solid #ddd', borderRadius: '6px' }}>
                              {tauxListe.map(t => <option key={t.id_taux} value={t.id_taux}>{pct(t.taux)}</option>)}
                            </select>
                          </td>
                        )}
                        <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'right', fontWeight: 'bold' }}>{p ? `${(p.prix * l.quantite).toFixed(2)} €` : '-'}</td>
                        <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'center' }}>
                          {lignes.length > 1 && <button type="button" onClick={() => setLignes(lignes.filter((_, j) => j !== i))} style={{ padding: '8px 12px', background: '#f44336', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>×</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button type="button" onClick={() => setLignes([...lignes, { produit_id: '', quantite: 1, id_taux: '' }])} style={{ padding: '10px 20px', background: 'var(--bleu)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', marginBottom: '20px' }}>+ Ajouter un produit</button>
              
              <div style={{ background: '#f8f9fa', padding: '20px', borderRadius: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}><span>Total HTVA:</span><span>{totaux.htva} €</span></div>
                {totaux.parTaux.map(x => (
                  <div key={x.taux} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
                    <span>TVA {pct(x.taux)} sur {x.base.toFixed(2)} €{!isAdmin && ' (taux confirmé par l\'entreprise)'}:</span><span>{x.tva.toFixed(2)} €</span>
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', fontSize: '1.2rem', fontWeight: 'bold', borderTop: '2px solid var(--bleu)', marginTop: '10px' }}><span>Total TVAC:</span><span style={{ color: 'var(--bleu)' }}>{totaux.tvac} €</span></div>
              </div>
              
              <div style={{ display: 'flex', gap: '15px', marginTop: '20px' }}>
                <button type="submit" style={{ flex: 1, padding: '15px', background: '#4caf50', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '16px' }}>✓ {isAdmin ? 'Créer le devis' : 'Envoyer la demande'}</button>
                <button type="button" onClick={() => setShowForm(false)} style={{ flex: 1, padding: '15px', background: '#95a5a6', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' }}>Annuler</button>
              </div>
            </form>
          </div>
        )}

        {/* Liste des devis */}
        {devis.map(d => (
          <div key={d.id_devis} style={{ background: 'white', borderRadius: '12px', marginBottom: '15px', boxShadow: '0 2px 10px rgba(0,0,0,0.08)', overflow: 'hidden' }}>
            {/* En-tête du devis */}
            <div 
              style={{ padding: '20px', cursor: 'pointer', borderBottom: expandedDevis === d.id_devis ? '1px solid #eee' : 'none' }}
              onClick={() => toggleDetails(d.id_devis)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 'bold', color: 'var(--bleu)', fontSize: '18px' }}>{d.numero_devis}</span>
                    {getStatut(d.statut)}
                    {parseFloat(d.remise || 0) > 0 && (
                      <span style={{ background: '#ff9800', color: 'white', padding: '4px 10px', borderRadius: '15px', fontSize: '12px', fontWeight: 'bold' }}>
                        🏷️ -{d.remise}%
                      </span>
                    )}
                  </div>
                  <div style={{ color: '#666', marginBottom: '5px' }}>
                    👤 <strong>{d.Client?.nom} {d.Client?.prenom}</strong> - {d.Client?.email}
                  </div>
                  <div style={{ display: 'flex', gap: '20px', color: '#888', fontSize: '14px' }}>
                    <span>📅 {new Date(d.date_creation).toLocaleDateString('fr-FR')}</span>
                    <span>📦 {d.LigneDevis?.length || 0} article(s)</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '24px', fontWeight: 'bold', color: 'var(--bleu)' }}>{euro(d.montant_ttc || 0)}</div>
                  <div style={{ fontSize: '12px', color: '#888' }}>TTC</div>
                </div>
              </div>
              <div style={{ marginTop: '10px', color: 'var(--bleu)', fontSize: '14px' }}>
                {expandedDevis === d.id_devis ? '▲ Masquer les détails' : '▼ Voir les détails des articles'}
              </div>
            </div>

            {/* Détails des articles (expandable) */}
            {expandedDevis === d.id_devis && (
              <div style={{ padding: '20px', background: '#f8f9fa' }}>
                <h4 style={{ margin: '0 0 15px 0', color: '#333' }}>📦 Détail des articles commandés</h4>
                <table style={{ width: '100%', borderCollapse: 'collapse', background: 'white', borderRadius: '8px', overflow: 'hidden' }}>
                  <thead>
                    <tr>
                      <th style={{ background: 'var(--bleu)', color: 'white', padding: '12px', textAlign: 'left' }}>Article</th>
                      <th style={{ background: 'var(--bleu)', color: 'white', padding: '12px', textAlign: 'right', width: '100px' }}>Prix unit.</th>
                      <th style={{ background: 'var(--bleu)', color: 'white', padding: '12px', textAlign: 'center', width: '80px' }}>Quantité</th>
                      <th style={{ background: 'var(--bleu)', color: 'white', padding: '12px', textAlign: 'center', width: '110px' }}>TVA</th>
                      <th style={{ background: 'var(--bleu)', color: 'white', padding: '12px', textAlign: 'right', width: '120px' }}>Total HT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.LigneDevis && d.LigneDevis.length > 0 ? (
                      d.LigneDevis.map((ligne, idx) => (
                        <tr key={idx}>
                          <td style={{ padding: '12px', borderBottom: '1px solid #eee' }}>
                            <strong>{ligne.description_personnalisee || ligne.Prestation?.nom || 'Article'}</strong>
                          </td>
                          <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'right' }}>
                            {euro(ligne.prix_unitaire || 0)}
                          </td>
                          <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'center' }}>
                            <span style={{ background: 'var(--bleu)', color: 'white', padding: '4px 12px', borderRadius: '20px', fontWeight: 'bold' }}>
                              {ligne.quantite}
                            </span>
                          </td>
                          <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'center' }}>
                            {peutModifier && d.statut !== 'accepte' ? (
                              <select value={ligne.id_taux || ''} onClick={e => e.stopPropagation()}
                                onChange={e => changerTaux(d.id_devis, ligne.id_ligne_devis, e.target.value)}
                                style={{ padding: '6px', border: '1px solid #ddd', borderRadius: '6px' }}>
                                {tauxListe.map(t => <option key={t.id_taux} value={t.id_taux}>{pct(t.taux)}</option>)}
                              </select>
                            ) : pct(ligne.tva || 21)}
                          </td>
                          <td style={{ padding: '12px', borderBottom: '1px solid #eee', textAlign: 'right', fontWeight: 'bold' }}>
                            {(parseFloat(ligne.prix_unitaire || 0) * parseFloat(ligne.quantite || 1)).toFixed(2)} €
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="5" style={{ padding: '20px', textAlign: 'center', color: '#999' }}>
                          Aucun détail disponible pour ce devis
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    {(() => {
                      const lignesD = d.LigneDevis || [];
                      const sousTotal = lignesD.reduce((s2, l) => s2 + parseFloat(l.prix_unitaire || 0) * parseFloat(l.quantite || 1), 0);
                      const remise = parseFloat(d.remise || 0);
                      const parTaux = tvaParTaux(lignesD.map(l => ({ taux: parseFloat(l.tva || 21), base: parseFloat(l.prix_unitaire || 0) * parseFloat(l.quantite || 1) })), remise);
                      return (
                        <>
                          <tr style={{ background: '#f0f0f0' }}>
                            <td colSpan="4" style={{ padding: '12px', textAlign: 'right', fontWeight: 'bold' }}>Sous-total HTVA:</td>
                            <td style={{ padding: '12px', textAlign: 'right', fontWeight: 'bold' }}>{euro(sousTotal)}</td>
                          </tr>
                          {remise > 0 && (
                            <tr style={{ background: '#fff3e0' }}>
                              <td colSpan="4" style={{ padding: '12px', textAlign: 'right', color: '#e65100' }}>
                                <strong>🏷️ Remise ({d.remise}%)</strong>
                                {d.raison_remise && <div style={{ fontSize: '12px', fontStyle: 'italic' }}>Raison: {d.raison_remise}</div>}
                              </td>
                              <td style={{ padding: '12px', textAlign: 'right', color: '#e65100', fontWeight: 'bold' }}>
                                -{euro(sousTotal - parseFloat(d.montant_ht || 0))}
                              </td>
                            </tr>
                          )}
                          {parTaux.map(x => (
                            <tr key={x.taux} style={{ background: '#f0f0f0' }}>
                              <td colSpan="4" style={{ padding: '12px', textAlign: 'right' }}>TVA {pct(x.taux)} sur {euro(x.base)} :</td>
                              <td style={{ padding: '12px', textAlign: 'right' }}>{euro(x.tva)}</td>
                            </tr>
                          ))}
                          <tr style={{ background: 'var(--bleu)', color: 'white' }}>
                            <td colSpan="4" style={{ padding: '15px', textAlign: 'right', fontWeight: 'bold', fontSize: '16px' }}>Total TVAC:</td>
                            <td style={{ padding: '15px', textAlign: 'right', fontWeight: 'bold', fontSize: '18px' }}>{euro(d.montant_ttc || 0)}</td>
                          </tr>
                        </>
                      );
                    })()}
                  </tfoot>
                </table>

                {/* Actions admin (droit « modifier » sur les devis) */}
                {peutModifier && (
                  <div style={{ display: 'flex', gap: '10px', marginTop: '20px', flexWrap: 'wrap' }}>
                    <button 
                      onClick={(e) => { e.stopPropagation(); setShowRemiseModal(d.id_devis); setRemiseData({ pourcentage: parseFloat(d.remise) || 0, raison: d.raison_remise || '' }); }} 
                      style={{ padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', background: '#ff9800', color: 'white', fontWeight: 'bold' }}
                    >
                      🏷️ {parseFloat(d.remise || 0) > 0 ? 'Modifier remise' : 'Appliquer remise'}
                    </button>
                    <select 
                      value={d.statut} 
                      onChange={e => updateStatut(d.id_devis, e.target.value)} 
                      style={{ padding: '10px 15px', border: '2px solid var(--bleu)', borderRadius: '6px', fontSize: '14px', cursor: 'pointer' }}
                      onClick={e => e.stopPropagation()}
                    >
                      <option value="brouillon">⏳ En attente</option>
                      <option value="accepte">✓ Accepter</option>
                      <option value="refuse">✗ Refuser</option>
                    </select>
                    {d.statut === 'accepte' && (
                      <button 
                        onClick={(e) => { e.stopPropagation(); convertir(d.id_devis); }} 
                        style={{ padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', background: '#4caf50', color: 'white', fontWeight: 'bold' }}
                      >
                        📑 Facturer
                      </button>
                    )}
                    <button 
                      onClick={(e) => { e.stopPropagation(); handleDelete(d.id_devis); }} 
                      style={{ padding: '10px 20px', border: 'none', borderRadius: '6px', cursor: 'pointer', background: '#f44336', color: 'white' }}
                    >
                      🗑️ Supprimer
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {devis.length === 0 && (
          <div style={{ background: '#fff', padding: '50px', borderRadius: '12px', textAlign: 'center' }}>
            <div style={{ fontSize: '48px', marginBottom: '15px' }}>📄</div>
            <h3 style={{ color: '#666', margin: '0 0 10px 0' }}>Aucun devis</h3>
            <p style={{ color: '#999' }}>{isAdmin ? 'Aucune demande de devis pour le moment' : 'Vous n\'avez pas encore fait de demande de devis'}</p>
          </div>
        )}
      </div>

      {facturation && (
        <div className="fenetre-voile" onClick={() => setFacturation(null)}>
          <div className="fenetre" role="dialog" aria-label="Facturer le devis" onClick={e => e.stopPropagation()}>
            <h2>Facturer {facturation.devis.numero_devis}</h2>
            <p className="discret">{facturation.devis.Client?.nom} {facturation.devis.Client?.prenom}</p>
            <div className="resume-montants">
              <div><span>Devis TVAC</span><strong>{euro(facturation.reste.devis_ttc)}</strong></div>
              <div><span>Déjà facturé (net des notes de crédit)</span><strong>{euro(facturation.reste.net_facture)}</strong></div>
              <div className="accent"><span>Reste à facturer</span><strong>{euro(facturation.reste.reste)}</strong></div>
            </div>
            {facturation.reste.factures.length > 0 && (
              <ul className="liste-simple">
                {facturation.reste.factures.map(f => (
                  <li key={f.numero_facture}>
                    {f.numero_facture} · {f.type_document === 'note_credit' ? 'note de crédit' : f.type_facture}{f.pourcentage ? ` ${parseFloat(f.pourcentage)} %` : ''} · {euro(f.montant_ttc)}
                    {f.type_document === 'facture' && <> · reste à payer {euro(f.montant_restant)}</>}
                  </li>
                ))}
              </ul>
            )}
            <fieldset className="choix-type">
              <legend>Type de facture</legend>
              {[['acompte', 'Acompte (un % du devis, avant les travaux)'], ['avancement', 'Avancement (un % du devis, pendant les travaux)'], ['solde', 'Solde (tout le reste à facturer)']].map(([v, l]) => (
                <label key={v}><input type="radio" name="type" value={v} checked={facturation.type === v}
                  onChange={() => setFacturation({ ...facturation, type: v })} /> {l}</label>
              ))}
            </fieldset>
            {facturation.type !== 'solde' && (
              <label className="champ">Pourcentage du devis
                <input type="number" min="1" max="99" step="1" value={facturation.pourcentage}
                  onChange={e => setFacturation({ ...facturation, pourcentage: e.target.value })} />
                <span className="discret">≈ {euro(parseFloat(facturation.reste.devis_ttc) * (parseFloat(facturation.pourcentage) || 0) / 100)} TVAC (calcul exact taux par taux par le serveur)</span>
              </label>
            )}
            <div className="fenetre-actions">
              <button className="bouton secondaire" onClick={() => setFacturation(null)}>Annuler</button>
              <button className="bouton" onClick={emettreFacture}>Émettre et comptabiliser</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Devis;
