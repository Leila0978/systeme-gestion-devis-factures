import React, { useState, useEffect } from 'react';
import { PRODUITS } from '../utils/catalogue';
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
  

  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const token = localStorage.getItem('token');
  const config = { headers: { Authorization: `Bearer ${token}` } };
  // Étape 3 (B.1) : vue « interne » pour super-admin, admin et comptable ; actions selon la matrice.
  const isAdmin = user.role !== 'client';
  const peutModifier = peut('devis', 'M');
  const peutCreer = peut('devis', 'C');
  // Demande du prof : c'est le client qui accepte ou refuse son devis
  const peutRepondre = peut('reponse_devis', 'V');

  const produits = PRODUITS;   // catalogue partagé avec la page Produits (utils/catalogue.js)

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

  // Ligne libre : description et prix saisis à la main (admin) au lieu d'un produit du catalogue
  const estLibre = (l) => l.produit_id === 'libre';
  const prixDe = (l, p) => (estLibre(l) ? (parseFloat(l.prix) || 0) : (p?.prix || 0));

  const calculerTotaux = () => {
    const lignesHT = lignes.filter(l => l.produit_id).map(l => {
      const p = produits.find(x => x.id === parseInt(l.produit_id));
      return { taux: isAdmin ? tauxDe(l.id_taux || taux21()) : 21, base: parseFloat(l.quantite || 0) * prixDe(l, p) };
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
    if (lignes.some(l => estLibre(l) && !(l.description || '').trim())) return alert('Donnez une description à chaque ligne libre');
    if (isAdmin && !idClient) return alert('Choisissez le client du devis');
    try {
      const response = await axios.post(`${API_URL}/devis`, {
        ...formData,
        id_client: isAdmin ? idClient : undefined,
        lignes: lignes.filter(l => l.produit_id).map(l => {
          const p = produits.find(x => x.id === parseInt(l.produit_id));
          return { description_personnalisee: estLibre(l) ? l.description.trim() : p?.nom, prix_unitaire: prixDe(l, p), quantite: l.quantite,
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

  // Réponse du client à un devis envoyé par l'entreprise
  const repondre = async (id, decision) => {
    const question = decision === 'accepte'
      ? 'Accepter ce devis ? Il ne pourra plus être modifié.'
      : 'Refuser ce devis ?';
    if (!window.confirm(question)) return;
    try {
      const r = await axios.patch(`${API_URL}/devis/${id}/reponse`, { decision }, config);
      alert(r.data.message);
    } catch (err) {
      alert(messageErreur(err));
    }
    fetchDevis();
  };

  // ---- Facturation d'un devis accepté : acompte / avancement (%) ou solde ----------
  const [facturation, setFacturation] = useState(null);   // { devis, reste, type, pourcentage }
    const [envoiFacture, setEnvoiFacture] = useState(false);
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
        if (envoiFacture) return;
    setEnvoiFacture(true);
    const f = facturation;
    try {
      const res = await axios.post(`${API_URL}/devis/${f.devis.id_devis}/convertir-facture`,
        { type: f.type, pourcentage: f.type === 'solde' ? undefined : f.pourcentage }, config);
      alert(res.data.message);
      setFacturation(null);
    } catch (err) {
      alert(messageErreur(err));
    }
        setEnvoiFacture(false);
    fetchDevis();
  };
  const toggleDetails = (id) => {
    setExpandedDevis(expandedDevis === id ? null : id);
  };

  const getStatut = (s) => {
    const classes = { brouillon: 'attention', envoye: 'info', accepte: 'ok', refuse: 'erreur' };
    const labels = { brouillon: 'En attente', envoye: 'Envoyé', accepte: 'Accepté', refuse: 'Refusé' };
    return <span className={'badge ' + (classes[s] || 'neutre')}>{labels[s] || s}</span>;
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--fond)' }}>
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
          <section className="carte-section formulaire-devis">
            <h2 className="titre-section">{isAdmin ? 'Nouveau devis' : 'Nouvelle demande de devis'}</h2>
            <div className="formulaire-devis-client">
              {isAdmin ? (
                <label className="champ-ligne">Client
                  <select value={idClient} onChange={e => setIdClient(e.target.value)}>
                    <option value="">— Choisir un client —</option>
                    {clients.map(c => <option key={c.id_client} value={c.id_client}>{c.nom} {c.prenom || ''}{c.numero_tva ? ` (${c.numero_tva})` : ''}</option>)}
                  </select>
                </label>
              ) : (
                <span><span className="discret">Client</span> <strong>{user.prenom} {user.nom}</strong> <span className="discret">{user.email}</span></span>
              )}
            </div>
            {isAdmin && <p className="discret" style={{ margin: '0 0 12px' }}>Choisissez le taux de TVA de chaque ligne (21 %, 12 %, 6 % ou 0 %).</p>}
            <form onSubmit={handleSubmit}>
              <div className="defilement-x">
              <table className="tableau tableau-lignes tableau-saisie-devis">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="num">Prix unit. HT</th>
                    <th className="num">Qté</th>
                    {isAdmin && <th className="num">TVA</th>}
                    <th className="num">Total HT</th>
                    <th aria-label="Retirer"></th>
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l, i) => {
                    const p = produits.find(x => x.id === parseInt(l.produit_id));
                    return (
                      <tr key={i}>
                        <td>
                          <select className="champ-tableau" aria-label="Produit" value={l.produit_id} onChange={e => updateLigne(i, 'produit_id', e.target.value)}>
                            <option value="">— Choisir un produit —</option>
                            {isAdmin && <option value="libre">✏️ Ligne libre (description et prix à saisir)</option>}
                            {produits.map(pr => <option key={pr.id} value={pr.id}>{pr.nom}</option>)}
                          </select>
                          {estLibre(l) && (
                            <input className="champ-tableau" style={{ marginTop: 6 }} aria-label="Description de la ligne libre" placeholder="Description (ex : Main-d'œuvre supplémentaire)" value={l.description || ''} onChange={e => updateLigne(i, 'description', e.target.value)} />
                          )}
                        </td>
                        <td className="num">
                          {estLibre(l)
                            ? <input className="champ-tableau qte" aria-label="Prix unitaire HT" type="number" min="0" step="0.01" placeholder="0,00" value={l.prix || ''} onChange={e => updateLigne(i, 'prix', e.target.value)} />
                            : (p ? euro(p.prix) : '—')}
                        </td>
                        <td className="num">
                          <input className="champ-tableau qte" aria-label="Quantité" type="number" min="1" value={l.quantite} onChange={e => updateLigne(i, 'quantite', e.target.value)} />
                        </td>
                        {isAdmin && (
                          <td className="num">
                            <select className="champ-tableau" aria-label="Taux de TVA" value={l.id_taux || taux21()} onChange={e => updateLigne(i, 'id_taux', e.target.value)}>
                              {tauxListe.map(t => <option key={t.id_taux} value={t.id_taux}>{pct(t.taux)}</option>)}
                            </select>
                          </td>
                        )}
                        <td className="num fort">{(p || estLibre(l)) ? euro(prixDe(l, p) * l.quantite) : '—'}</td>
                        <td className="num">
                          {lignes.length > 1 && <button type="button" className="bouton petit danger" aria-label="Retirer la ligne" onClick={() => setLignes(lignes.filter((_, j) => j !== i))}>✕</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
              <button type="button" className="bouton petit secondaire" style={{ margin: '12px 0' }} onClick={() => setLignes([...lignes, { produit_id: '', quantite: 1, id_taux: '' }])}>+ Ajouter une ligne</button>

              <div className="resume-montants totaux-devis">
                <div><span>Total HT</span><strong>{euro(parseFloat(totaux.htva) || 0)}</strong></div>
                {totaux.parTaux.map(x => (
                  <div key={x.taux}><span>TVA {pct(x.taux)} sur {euro(x.base)}{!isAdmin && ' (taux confirmé par l\'entreprise)'}</span><strong>{euro(x.tva)}</strong></div>
                ))}
                <div className="accent"><span>Total TVAC</span><strong>{euro(parseFloat(totaux.tvac) || 0)}</strong></div>
              </div>

              <div className="fenetre-actions">
                <button type="button" className="bouton secondaire" onClick={() => setShowForm(false)}>Annuler</button>
                <button type="submit" className="bouton">{isAdmin ? 'Créer le devis' : 'Envoyer la demande'}</button>
              </div>
            </form>
          </section>
        )}

        {/* Liste des devis */}
        {devis.map(d => (
          <div key={d.id_devis} className="carte-devis">
            {/* En-tête du devis */}
            <div 
              className="carte-devis-entete"
              onClick={() => toggleDetails(d.id_devis)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
                    <span className="carte-devis-numero">{d.numero_devis}</span>
                    {getStatut(d.statut)}
                    {parseFloat(d.remise || 0) > 0 && (
                      <span className="badge attention">Remise −{d.remise} %</span>
                    )}
                  </div>
                  <div className="carte-devis-client">
                    <strong>{d.Client?.nom} {d.Client?.prenom}</strong> <span className="discret">{d.Client?.email}</span>
                  </div>
                  <div className="discret">
                    {new Date(d.date_creation).toLocaleDateString('fr-BE')} · {d.LigneDevis?.length || 0} article(s)
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="carte-devis-montant">{euro(d.montant_ttc || 0)}</div>
                  <div className="discret petit">TVAC</div>
                </div>
              </div>
              <div className="carte-devis-lien">
                {expandedDevis === d.id_devis ? 'Masquer le détail ▴' : 'Voir le détail ▾'}
              </div>
            </div>

            {/* Détail du devis (déplié) */}
            {expandedDevis === d.id_devis && (
              <div className="carte-devis-detail">
                <div className="defilement-x">
                <table className="tableau tableau-lignes">
                  <thead>
                    <tr>
                      <th>Article</th>
                      <th className="num">Prix unit. HT</th>
                      <th className="num">Quantité</th>
                      <th className="num">TVA</th>
                      <th className="num">Total HT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.LigneDevis && d.LigneDevis.length > 0 ? (
                      d.LigneDevis.map((ligne, idx) => (
                        <tr key={idx}>
                          <td className="fort">{ligne.description_personnalisee || ligne.Prestation?.nom || 'Article'}</td>
                          <td className="num">{euro(ligne.prix_unitaire || 0)}</td>
                          <td className="num">{parseFloat(ligne.quantite || 0).toLocaleString('fr-BE')}</td>
                          <td className="num">
                            {peutModifier && d.statut !== 'accepte' ? (
                              <select className="select-taux" value={ligne.id_taux || ''} onClick={e => e.stopPropagation()}
                                onChange={e => changerTaux(d.id_devis, ligne.id_ligne_devis, e.target.value)} aria-label="Taux de TVA">
                                {tauxListe.map(t => <option key={t.id_taux} value={t.id_taux}>{pct(t.taux)}</option>)}
                              </select>
                            ) : pct(ligne.tva || 21)}
                          </td>
                          <td className="num fort">{euro(parseFloat(ligne.prix_unitaire || 0) * parseFloat(ligne.quantite || 1))}</td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan="5" className="vide">Aucun article dans ce devis</td></tr>
                    )}
                  </tbody>
                </table>
                </div>
                {(() => {
                  const lignesD = d.LigneDevis || [];
                  const sousTotal = lignesD.reduce((s2, l) => s2 + parseFloat(l.prix_unitaire || 0) * parseFloat(l.quantite || 1), 0);
                  const remise = parseFloat(d.remise || 0);
                  const parTaux = tvaParTaux(lignesD.map(l => ({ taux: parseFloat(l.tva || 21), base: parseFloat(l.prix_unitaire || 0) * parseFloat(l.quantite || 1) })), remise);
                  return (
                    <div className="resume-montants totaux-devis">
                      <div><span>Sous-total HT</span><strong>{euro(sousTotal)}</strong></div>
                      {remise > 0 && (
                        <div className="remise"><span>Remise {d.remise} %{d.raison_remise ? ` · ${d.raison_remise}` : ''}</span><strong>−{euro(sousTotal - parseFloat(d.montant_ht || 0))}</strong></div>
                      )}
                      {parTaux.map(x => (
                        <div key={x.taux}><span>TVA {pct(x.taux)} sur {euro(x.base)}</span><strong>{euro(x.tva)}</strong></div>
                      ))}
                      <div className="accent"><span>Total TVAC</span><strong>{euro(d.montant_ttc || 0)}</strong></div>
                    </div>
                  );
                })()}

                {/* Actions admin (droit « modifier » sur les devis) */}
                {peutModifier && (
                  <div className="actions-devis" onClick={e => e.stopPropagation()}>
                    {/* L'admin envoie le devis ; c'est le client qui l'accepte ou le refuse */}
                    {d.statut === 'brouillon' && (
                      <button className="bouton" onClick={() => updateStatut(d.id_devis, 'envoye')}>Envoyer au client</button>
                    )}
                    {d.statut === 'envoye' && (
                      <span className="discret">En attente de la réponse du client</span>
                    )}
                    {(d.statut === 'accepte' || d.statut === 'refuse') && (
                      <span className="discret">Réponse du client : {getStatut(d.statut)}</span>
                    )}
                    <span className="espaceur" />
                    <button className="bouton danger" onClick={() => handleDelete(d.id_devis)}>Supprimer</button>
                    {d.statut === 'accepte' && (
                      <button className="bouton" onClick={() => convertir(d.id_devis)}>Facturer</button>
                    )}
                  </div>
                )}

                {/* Actions du client : accepter ou refuser un devis envoyé par l'entreprise */}
                {peutRepondre && d.statut === 'envoye' && (
                  <div className="actions-devis" onClick={e => e.stopPropagation()}>
                    <span className="discret">L'entreprise vous a envoyé ce devis.</span>
                    <span className="espaceur" />
                    <button className="bouton secondaire" onClick={() => repondre(d.id_devis, 'refuse')}>Refuser</button>
                    <button className="bouton" onClick={() => repondre(d.id_devis, 'accepte')}>Accepter le devis</button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {devis.length === 0 && (
          <div style={{ background: 'var(--carte)', padding: '50px', borderRadius: '12px', textAlign: 'center' }}>
            <div style={{ fontSize: '48px', marginBottom: '15px' }}>📄</div>
            <h3 style={{ color: 'var(--texte-2)', margin: '0 0 10px 0' }}>Aucun devis</h3>
            <p style={{ color: 'var(--texte-2)' }}>{isAdmin ? 'Aucune demande de devis pour le moment' : 'Vous n\'avez pas encore fait de demande de devis'}</p>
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
<button className="bouton" onClick={emettreFacture} disabled={envoiFacture}>{envoiFacture ? 'Émission en cours…' : 'Émettre et comptabiliser'}</button>           
              </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Devis;
