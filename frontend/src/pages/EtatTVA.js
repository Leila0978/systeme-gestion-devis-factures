// Étape 3 — partie 3 : écran « État préparatoire de TVA »
// Accès : Comptable, Admin, Super-admin (lecture) ; seul le Comptable modifie la périodicité.
import React, { useState, useEffect } from 'react';
import axios from 'axios';

const API_URL = '/api';
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const euro = (n) => (n ?? 0).toLocaleString('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const pct = (n) => `${Number(n).toLocaleString('fr-BE')} %`;

const EtatTVA = () => {
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const token = localStorage.getItem('token');
  const config = { headers: { Authorization: `Bearer ${token}` } };
  const peutLire = ['comptable', 'admin', 'super_admin'].includes(user.role);
  const estComptable = user.role === 'comptable';

  const maintenant = new Date();
  const [periodicite, setPeriodicite] = useState('trimestrielle');
  const [parametre, setParametre] = useState('trimestrielle');
  const [annee, setAnnee] = useState(maintenant.getFullYear());
  const [numero, setNumero] = useState(Math.floor(maintenant.getMonth() / 3) + 1);
  const [resultat, setResultat] = useState(null);
  const [erreur, setErreur] = useState('');
  const [chargement, setChargement] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!peutLire) return;
    axios.get(`${API_URL}/tva/parametres`, config)
      .then((r) => {
        const p = r.data.data.periodicite_tva;
        setParametre(p);
        setPeriodicite(p);
        setNumero(p === 'mensuelle' ? maintenant.getMonth() + 1 : Math.floor(maintenant.getMonth() / 3) + 1);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const calculer = async () => {
    setChargement(true); setErreur(''); setResultat(null);
    try {
      const r = await axios.get(`${API_URL}/tva/etat`, { ...config, params: { annee, numero, periodicite } });
      setResultat(r.data.data);
    } catch (e) {
      setErreur(e.response?.data?.message || 'Erreur lors du calcul');
    } finally {
      setChargement(false);
    }
  };

  // L'état se recalcule tout seul quand on change l'année, la périodicité ou la période
  useEffect(() => {
    if (!peutLire || !/^\d{4}$/.test(String(annee))) return;
    calculer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annee, numero, periodicite]);

  const exporterCSV = async () => {
    try {
      const r = await axios.get(`${API_URL}/tva/etat`, { ...config, params: { annee, numero, periodicite, format: 'csv' }, responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([r.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `etat_tva_${resultat.periode.debut}_${resultat.periode.fin}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setErreur('Erreur lors de l\'export');
    }
  };

  const enregistrerParametre = async (valeur) => {
    try {
      await axios.put(`${API_URL}/tva/parametres`, { periodicite_tva: valeur }, config);
      setParametre(valeur);
      setPeriodicite(valeur);
      setNumero(1);
      setResultat(null);
      setMessage(`Périodicité de l'entreprise : ${valeur}`);
      setTimeout(() => setMessage(''), 3000);
    } catch (e) {
      setErreur(e.response?.data?.message || 'Erreur lors de l\'enregistrement');
    }
  };

  if (!peutLire) {
    return (
      <div style={s.page}>
        <div style={s.carte}><h2>Accès refusé</h2><p>L'état de TVA est réservé au comptable et à l'administration.</p>
          <a href="/dashboard">← Retour au tableau de bord</a></div>
      </div>
    );
  }

  const options = periodicite === 'mensuelle'
    ? MOIS.map((m, i) => ({ v: i + 1, l: m }))
    : [1, 2, 3, 4].map((t) => ({ v: t, l: `Trimestre ${t}` }));
  const e = resultat?.etat;
  const c = resultat?.concordance;

  return (
    <div style={s.page}>
      <div style={s.entete}>
        <div>
          <h1 style={s.titre}>État préparatoire de TVA</h1>
          <p style={s.sousTitre}>TVA due sur les ventes, TVA déductible sur les achats, et contrôle avec la comptabilité</p>
        </div>
        <div style={s.parametre}>
          <span>Périodicité de l'entreprise : <b>{parametre}</b></span>
          {estComptable && (
            <button style={s.lien} onClick={() => enregistrerParametre(parametre === 'trimestrielle' ? 'mensuelle' : 'trimestrielle')}>
              Passer en {parametre === 'trimestrielle' ? 'mensuel' : 'trimestriel'}
            </button>
          )}
        </div>
      </div>

      {message && <div style={s.info}>{message}</div>}

      <div style={s.carte}>
        <div style={s.filtres}>
          <label style={s.champ}>Année
            <input type="number" value={annee} onChange={(ev) => setAnnee(ev.target.value)} style={s.input} min="2000" max="2100" />
          </label>
          <label style={s.champ}>Périodicité
            <select value={periodicite} onChange={(ev) => { setPeriodicite(ev.target.value); setNumero(1); setResultat(null); }} style={s.input}>
              <option value="trimestrielle">Trimestrielle</option>
              <option value="mensuelle">Mensuelle</option>
            </select>
          </label>
          <label style={s.champ}>Période
            <select value={numero} onChange={(ev) => setNumero(Number(ev.target.value))} style={s.input}>
              {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
            </select>
          </label>
          <button onClick={calculer} style={s.bouton} disabled={chargement}>{chargement ? 'Calcul…' : 'Calculer l\'état'}</button>
          {resultat && <button onClick={exporterCSV} style={s.boutonSecondaire}>Exporter (CSV)</button>}
        </div>
        {erreur && <div style={s.erreur}>{erreur}</div>}
      </div>

      {resultat && (
        <>
          <div style={{ ...s.bandeau, ...(c.statut === 'concordant' ? s.ok : s.ko) }}>
            {c.statut === 'concordant'
              ? <>✅ <b>Concordant</b> : la TVA des factures correspond aux écritures comptables (comptes 451 et 411).</>
              : <>⚠️ <b>Écart détecté</b> : l'état ne peut pas être présenté comme juste tant que les anomalies ci-dessous ne sont pas corrigées.</>}
          </div>

          <div style={s.grille}>
            <div style={s.kpi}><div style={s.kpiLabel}>TVA due (ventes)</div><div style={s.kpiValeur}>{euro(e.totaux.tva_due)}</div></div>
            <div style={s.kpi}><div style={s.kpiLabel}>TVA déductible (achats)</div><div style={s.kpiValeur}>{euro(e.totaux.tva_deductible)}</div></div>
            <div style={{ ...s.kpi, ...(e.totaux.solde > 0 ? s.kpiPayer : s.kpiRecuperer) }}>
              <div style={s.kpiLabel}>Solde {e.totaux.sens}</div><div style={s.kpiValeur}>{euro(Math.abs(e.totaux.solde))}</div>
            </div>
          </div>

          <div style={s.carte}>
            <h3 style={s.h3}>{resultat.periode.libelle} — du {resultat.periode.debut} au {resultat.periode.fin}
              <span style={s.compte}> · {resultat.documents.factures_vente} document(s) de vente, {resultat.documents.factures_achat} facture(s) d'achat</span></h3>
            <div style={s.deuxColonnes}>
              <div>
                <h4 style={s.h4}>TVA due — ventes (compte 451)</h4>
                <table style={s.table}>
                  <thead><tr><th style={s.th}>Taux</th><th style={s.thD}>Base HT</th><th style={s.thD}>TVA</th></tr></thead>
                  <tbody>
                    {e.ventes.map((v) => <tr key={v.taux}><td style={s.td}>{pct(v.taux)}</td><td style={s.tdD}>{euro(v.base)}</td><td style={s.tdD}>{euro(v.tva)}</td></tr>)}
                    <tr style={s.total}><td style={s.td}>Total</td><td style={s.tdD}>{euro(e.totaux.base_ventes)}</td><td style={s.tdD}>{euro(e.totaux.tva_due)}</td></tr>
                  </tbody>
                </table>
              </div>
              <div>
                <h4 style={s.h4}>TVA déductible — achats (compte 411)</h4>
                <table style={s.table}>
                  <thead><tr><th style={s.th}>Taux</th><th style={s.thD}>Base HT</th><th style={s.thD}>TVA</th><th style={s.thD}>Déductible</th></tr></thead>
                  <tbody>
                    {e.achats.map((a) => <tr key={a.taux}><td style={s.td}>{pct(a.taux)}</td><td style={s.tdD}>{euro(a.base)}</td><td style={s.tdD}>{euro(a.tva)}</td><td style={s.tdD}>{euro(a.tva_deductible)}</td></tr>)}
                    <tr style={s.total}><td style={s.td}>Total</td><td style={s.tdD}>{euro(e.totaux.base_achats)}</td><td style={s.tdD}></td><td style={s.tdD}>{euro(e.totaux.tva_deductible)}</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div style={s.carte}>
            <h3 style={s.h3}>Contrôle de concordance factures ↔ écritures</h3>
            <table style={s.table}>
              <thead><tr><th style={s.th}></th><th style={s.thD}>Selon les factures</th><th style={s.thD}>Selon les écritures</th><th style={s.thD}>Écart</th></tr></thead>
              <tbody>
                <tr><td style={s.td}>TVA due (451)</td><td style={s.tdD}>{euro(c.totaux.tva_due_factures)}</td><td style={s.tdD}>{euro(c.totaux.tva_due_ecritures_451)}</td>
                  <td style={{ ...s.tdD, color: c.totaux.ecart_ventes ? 'var(--erreur)' : 'var(--succes)', fontWeight: 600 }}>{euro(c.totaux.ecart_ventes)}</td></tr>
                <tr><td style={s.td}>TVA déductible (411)</td><td style={s.tdD}>{euro(c.totaux.tva_deductible_factures)}</td><td style={s.tdD}>{euro(c.totaux.tva_deductible_ecritures_411)}</td>
                  <td style={{ ...s.tdD, color: c.totaux.ecart_achats ? 'var(--erreur)' : 'var(--succes)', fontWeight: 600 }}>{euro(c.totaux.ecart_achats)}</td></tr>
              </tbody>
            </table>
            {c.anomalies.length > 0 && (
              <>
                <h4 style={s.h4}>Anomalies à corriger</h4>
                <ul style={s.liste}>
                  {c.anomalies.map((a, i) => <li key={i}><b>{a.document}</b> — {a.message} (écart {euro(a.ecart)})</li>)}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};

const s = {
  page: { minHeight: '100vh', background: 'var(--fond)', padding: '30px', fontFamily: 'Segoe UI, Arial, sans-serif', color: 'var(--marine)' },
  entete: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '20px', gap: '20px', flexWrap: 'wrap' },
  retour: { color: 'var(--bleu)', textDecoration: 'none', fontSize: '14px' },
  titre: { margin: '6px 0 4px', fontSize: '28px' },
  sousTitre: { margin: 0, color: 'var(--texte-2)' },
  parametre: { maxWidth: '460px', background: 'var(--carte)', padding: '10px 16px', borderRadius: '10px', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', display: 'flex', gap: '12px', alignItems: 'center', fontSize: '14px' },
  lien: { width: 'auto', background: 'none', border: '1px solid var(--bleu)', color: 'var(--bleu)', borderRadius: '6px', padding: '6px 10px', cursor: 'pointer' },
  carte: { background: 'var(--carte)', borderRadius: '12px', padding: '20px', marginBottom: '20px', boxShadow: '0 2px 10px rgba(0,0,0,0.06)' },
  filtres: { display: 'flex', gap: '16px', alignItems: 'flex-end', flexWrap: 'wrap' },
  champ: { display: 'flex', flexDirection: 'column', fontSize: '13px', color: 'var(--texte-2)', gap: '6px' },
  input: { padding: '9px 12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', minWidth: '140px' },
  bouton: { width: 'auto', padding: '10px 20px', background: 'var(--bleu)', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 },
  boutonSecondaire: { width: 'auto', padding: '10px 18px', background: 'var(--carte)', color: 'var(--bleu)', border: '1px solid var(--bleu)', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 },
  erreur: { marginTop: '14px', background: 'var(--erreur-pale)', color: 'var(--erreur)', padding: '10px 14px', borderRadius: '8px' },
  info: { marginBottom: '14px', background: 'var(--succes-pale)', color: 'var(--succes)', padding: '10px 14px', borderRadius: '8px' },
  bandeau: { padding: '14px 18px', borderRadius: '10px', marginBottom: '20px', fontSize: '15px' },
  ok: { background: 'var(--succes-pale)', color: 'var(--succes)', border: '1px solid #a5d6a7' },
  ko: { background: 'var(--attention-pale)', color: 'var(--attention)', border: '1px solid #ffcc80' },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '20px' },
  kpi: { background: 'var(--carte)', borderRadius: '12px', padding: '18px', boxShadow: '0 2px 10px rgba(0,0,0,0.06)' },
  kpiPayer: { borderLeft: '5px solid #e53935' },
  kpiRecuperer: { borderLeft: '5px solid #43a047' },
  kpiLabel: { fontSize: '13px', color: 'var(--texte-2)', textTransform: 'uppercase', letterSpacing: '0.5px' },
  kpiValeur: { fontSize: '26px', fontWeight: 700, marginTop: '6px' },
  h3: { margin: '0 0 14px', fontSize: '18px' },
  h4: { margin: '10px 0 8px', fontSize: '15px', color: 'var(--texte-2)' },
  compte: { fontWeight: 400, fontSize: '14px', color: 'var(--texte-2)' },
  deuxColonnes: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: '14px' },
  th: { textAlign: 'left', padding: '8px 10px', background: 'var(--bleu-pale)', borderBottom: '1px solid var(--bord)' },
  thD: { textAlign: 'right', padding: '8px 10px', background: 'var(--bleu-pale)', borderBottom: '1px solid var(--bord)' },
  td: { padding: '8px 10px', borderBottom: '1px solid var(--bord)' },
  tdD: { padding: '8px 10px', borderBottom: '1px solid var(--bord)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  total: { fontWeight: 700, background: 'var(--fond)' },
  liste: { margin: '6px 0 0', paddingLeft: '20px', lineHeight: 1.7 },
};

export default EtatTVA;
