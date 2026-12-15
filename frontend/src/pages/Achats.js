/**
 * Achats : fiches fournisseurs et factures d'achat (sans devis).
 * Chaque facture d'achat enregistrée est comptabilisée par le serveur (journal ACH) :
 * 601 Achats au débit, 411 TVA à récupérer au débit (part déductible), 440 Fournisseurs au crédit.
 */
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { euro } from '../utils/format';
import { peut } from '../permissions/droits';

const API = '/api';
const ligneVide = (idTaux) => ({ libelle: '', base_ht: '', id_taux: idTaux || '', pourcentage_deductible: 100 });

export default function Achats() {
  const config = { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } };
  const peutCreer = peut('achats', 'C');
  const [achats, setAchats] = useState([]);
  const [fournisseurs, setFournisseurs] = useState([]);
  const [taux, setTaux] = useState([]);
  const [form, setForm] = useState(null);         // facture d'achat en cours de saisie
  const [nouveauF, setNouveauF] = useState(null); // fournisseur en cours de création
  const message = (e) => e.response?.data?.message || e.message;

  const charger = async () => {
    try {
      const [a, f] = await Promise.all([axios.get(`${API}/achats`, config), axios.get(`${API}/achats/fournisseurs`, config)]);
      setAchats(a.data.data || []); setFournisseurs(f.data.data || []);
    } catch (e) { alert(message(e)); }
  };
  useEffect(() => {
    charger();
    axios.get(`${API}/achats/taux`, config).then((r) => setTaux(r.data.data || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const taux21 = () => (taux.find((t) => parseFloat(t.taux) === 21) || {}).id_taux || '';

  const ouvrir = () => setForm({ id_fournisseur: '', numero_fournisseur: '', date_facture: new Date().toISOString().slice(0, 10),
    date_echeance: '', format_recu: 'papier', lignes: [ligneVide(taux21())] });
  const majLigne = (i, champ, v) => setForm({ ...form, lignes: form.lignes.map((l, j) => (j === i ? { ...l, [champ]: v } : l)) });

  // Aperçu des montants (le serveur refait le calcul, taux par taux)
  const apercu = () => {
    let ht = 0; let tva = 0; let ded = 0;
    (form?.lignes || []).forEach((l) => {
      const t = parseFloat((taux.find((x) => String(x.id_taux) === String(l.id_taux)) || {}).taux || 0);
      const b = parseFloat(l.base_ht) || 0; const v = Math.round(b * t) / 100;
      ht += b; tva += v; ded += Math.round(v * (parseFloat(l.pourcentage_deductible) || 0)) / 100;
    });
    return { ht, tva, ttc: ht + tva, ded };
  };

  const enregistrer = async () => {
    try {
      const r = await axios.post(`${API}/achats`, form, config);
      alert(r.data.message); setForm(null); charger();
    } catch (e) { alert(message(e)); }
  };
  const creerFournisseur = async () => {
    try {
      const r = await axios.post(`${API}/achats/fournisseurs`, nouveauF, config);
      await charger();
      if (form) setForm({ ...form, id_fournisseur: r.data.data.id_fournisseur });
      setNouveauF(null);
    } catch (e) { alert(message(e)); }
  };

  const a = form ? apercu() : null;
  return (
    <div>
      <div className="entete-page entete-avec-actions">
        <div>
          <h1>Achats</h1>
          <p>Factures des fournisseurs · chaque facture enregistrée crée son écriture d'achat (journal ACH)</p>
        </div>
        {peutCreer && <button className="bouton" onClick={ouvrir}>+ Facture d'achat</button>}
      </div>

      <div className="contenu-page" style={{ padding: '12px 28px 28px' }}>
        <section className="carte-section sans-marge">
          <table className="tableau">
            <thead>
              <tr><th>Date</th><th>Fournisseur</th><th>N° fournisseur</th><th className="num">HT</th><th className="num">TVA déductible</th><th className="num">TVAC</th><th>Écriture</th></tr>
            </thead>
            <tbody>
              {achats.length === 0 && <tr><td colSpan="7" className="vide">Aucune facture d'achat.</td></tr>}
              {achats.map((x) => (
                <tr key={x.id_facture_achat}>
                  <td>{new Date(x.date_facture + 'T00:00:00').toLocaleDateString('fr-BE')}</td>
                  <td>{x.fournisseur}</td>
                  <td className="code">{x.numero_fournisseur}</td>
                  <td className="num">{euro(x.montant_ht)}</td>
                  <td className="num">{euro(x.tva_deductible)}</td>
                  <td className="num fort">{euro(x.montant_ttc)}</td>
                  <td className="code">{x.numero_ecriture || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="carte-section" style={{ marginTop: 16 }}>
          <div className="entete-avec-actions" style={{ marginBottom: 10 }}>
            <h2 className="titre-section" style={{ margin: 0 }}>Fournisseurs</h2>
            {peutCreer && <button className="bouton petit secondaire" onClick={() => setNouveauF({ nom: '', numero_entreprise: '', numero_tva: '', email: '', adresse: '' })}>+ Fournisseur</button>}
          </div>
          <ul className="liste-simple" style={{ fontSize: 14 }}>
            {fournisseurs.map((f) => (
              <li key={f.id_fournisseur}><strong style={{ color: 'var(--marine)' }}>{f.nom}</strong>{f.numero_tva ? ` · ${f.numero_tva}` : ''} · {f.nb_factures} facture(s)</li>
            ))}
          </ul>
        </section>
      </div>

      {form && (
        <div className="fenetre-voile" onClick={() => setForm(null)}>
          <div className="fenetre" style={{ width: 'min(760px, 100%)' }} role="dialog" aria-label="Nouvelle facture d'achat" onClick={(e) => e.stopPropagation()}>
            <h2>Nouvelle facture d'achat</h2>
            <label className="champ">Fournisseur
              <div style={{ display: 'flex', gap: 8 }}>
                <select style={{ flex: 1 }} value={form.id_fournisseur} onChange={(e) => setForm({ ...form, id_fournisseur: e.target.value })}>
                  <option value="">— Choisir —</option>
                  {fournisseurs.map((f) => <option key={f.id_fournisseur} value={f.id_fournisseur}>{f.nom}</option>)}
                </select>
                <button className="bouton petit secondaire" type="button" onClick={() => setNouveauF({ nom: '', numero_entreprise: '', numero_tva: '', email: '', adresse: '' })}>+ Nouveau</button>
              </div>
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
              <label className="champ">N° de la facture du fournisseur
                <input value={form.numero_fournisseur} onChange={(e) => setForm({ ...form, numero_fournisseur: e.target.value })} />
              </label>
              <label className="champ">Date de la facture
                <input type="date" value={form.date_facture} onChange={(e) => setForm({ ...form, date_facture: e.target.value })} />
              </label>
              <label className="champ">Reçue en
                <select value={form.format_recu} onChange={(e) => setForm({ ...form, format_recu: e.target.value })}>
                  <option value="papier">Papier</option><option value="pdf">PDF</option><option value="peppol">Peppol</option>
                </select>
              </label>
            </div>

            <div className="lignes-saisie">
              <div className="ligne-saisie discret petit"><span>Libellé</span><span>Base HT (€)</span><span>Taux</span><span>% déd.</span><span></span></div>
              {form.lignes.map((l, i) => (
                <div key={i} className="ligne-saisie">
                  <input placeholder="ex. Peinture" value={l.libelle} onChange={(e) => majLigne(i, 'libelle', e.target.value)} />
                  <input type="number" min="0" step="0.01" placeholder="0,00" aria-label="Base HT" value={l.base_ht} onChange={(e) => majLigne(i, 'base_ht', e.target.value)} />
                  <select value={l.id_taux} onChange={(e) => majLigne(i, 'id_taux', e.target.value)}>
                    {taux.map((t) => <option key={t.id_taux} value={t.id_taux}>{parseFloat(t.taux)} %</option>)}
                  </select>
                  <input type="number" min="0" max="100" step="1" aria-label="Pourcentage déductible" value={l.pourcentage_deductible} onChange={(e) => majLigne(i, 'pourcentage_deductible', e.target.value)} title="ex. 50 % pour le carburant d'un véhicule mixte" />
                  <button className="bouton petit danger" type="button" disabled={form.lignes.length === 1}
                    onClick={() => setForm({ ...form, lignes: form.lignes.filter((_, j) => j !== i) })} aria-label="Retirer la ligne">✕</button>
                </div>
              ))}
              <button className="bouton petit secondaire" type="button" style={{ justifySelf: 'start' }}
                onClick={() => setForm({ ...form, lignes: [...form.lignes, ligneVide(taux21())] })}>+ Ligne</button>
            </div>

            <div className="resume-montants">
              <div><span>Total HT</span><strong>{euro(a.ht)}</strong></div>
              <div><span>TVA</span><strong>{euro(a.tva)}</strong></div>
              <div className="accent"><span>TVA déductible (compte 411)</span><strong>{euro(a.ded)}</strong></div>
              <div><span>Total TVAC (dû au fournisseur, compte 440)</span><strong>{euro(a.ttc)}</strong></div>
            </div>
            <div className="fenetre-actions">
              <button className="bouton secondaire" onClick={() => setForm(null)}>Annuler</button>
              <button className="bouton" onClick={enregistrer}>Enregistrer et comptabiliser</button>
            </div>
          </div>
        </div>
      )}

      {nouveauF && (
        <div className="fenetre-voile" style={{ zIndex: 70 }} onClick={() => setNouveauF(null)}>
          <div className="fenetre" role="dialog" aria-label="Nouveau fournisseur" onClick={(e) => e.stopPropagation()}>
            <h2>Nouveau fournisseur</h2>
            {[['nom', 'Nom *'], ['numero_entreprise', "N° d'entreprise (10 chiffres)"], ['numero_tva', 'N° de TVA (ex. BE0412345614)'], ['email', 'E-mail'], ['adresse', 'Adresse']].map(([k, l]) => (
              <label key={k} className="champ">{l}
                <input value={nouveauF[k]} onChange={(e) => setNouveauF({ ...nouveauF, [k]: e.target.value })} />
              </label>
            ))}
            <div className="fenetre-actions">
              <button className="bouton secondaire" onClick={() => setNouveauF(null)}>Annuler</button>
              <button className="bouton" onClick={creerFournisseur}>Créer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
