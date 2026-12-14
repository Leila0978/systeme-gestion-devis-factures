/**
 * Saisie manuelle d'écritures (journal OD — opérations diverses, ou BAN).
 * Exemple du cours : amortissement annuel 6302 Dotations (débit) / 2419 Amortissements actés (crédit).
 * Une écriture validée est figée ; la base refuse de valider si débit ≠ crédit (partie double).
 */
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { euro } from '../utils/format';
import { peut } from '../permissions/droits';

const API = '/api/ecritures';
const ligneVide = () => ({ compte: '', libelle: '', debit: '', credit: '' });
const n = (v) => parseFloat(String(v).replace(',', '.')) || 0;
const dateFr = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('fr-BE') : '');
const jourLocal = () => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

export default function Ecritures() {
  const config = { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } };
  const peutCreer = peut('ecritures', 'C');
  const peutValider = peut('ecritures', 'V');
  const [comptes, setComptes] = useState([]);
  const [ecritures, setEcritures] = useState([]);
  const [form, setForm] = useState(null);
  const message = (e) => e.response?.data?.message || e.message;

  const charger = () => axios.get(API, config).then((r) => setEcritures(r.data.data || [])).catch((e) => alert(message(e)));
  useEffect(() => {
    charger();
    axios.get(`${API}/comptes`, config).then((r) => setComptes(r.data.data || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ouvrir = () => setForm({ date: jourLocal(), journal: 'OD', libelle: '', lignes: [ligneVide(), ligneVide()] });
  const majLigne = (i, champ, v) => setForm({ ...form, lignes: form.lignes.map((l, j) => {
    if (j !== i) return l;
    const x = { ...l, [champ]: v };
    if (champ === 'debit' && v !== '') x.credit = '';     // une ligne : débit OU crédit
    if (champ === 'credit' && v !== '') x.debit = '';
    return x;
  }) });
  const totD = form ? form.lignes.reduce((s, l) => s + n(l.debit), 0) : 0;
  const totC = form ? form.lignes.reduce((s, l) => s + n(l.credit), 0) : 0;
  const ecart = Math.round((totD - totC) * 100) / 100;

  const enregistrer = async (valider) => {
    try {
      const lignes = form.lignes.filter((l) => l.compte || n(l.debit) || n(l.credit))
        .map((l) => ({ compte: l.compte, libelle: l.libelle, debit: n(l.debit), credit: n(l.credit) }));
      const r = await axios.post(API, { ...form, lignes, valider }, config);
      alert(r.data.message); setForm(null); charger();
    } catch (e) { alert(message(e)); }
  };
  const action = async (e, verbe) => {
    try {
      const r = verbe === 'valider'
        ? await axios.post(`${API}/${e.id_ecriture}/valider`, {}, config)
        : await axios.delete(`${API}/${e.id_ecriture}`, config);
      alert(r.data.message); charger();
    } catch (err) { alert(message(err)); }
  };

  return (
    <div>
      <div className="entete-page entete-avec-actions">
        <div>
          <h1>Écritures manuelles</h1>
          <p>Opérations diverses (OD) et banque · amortissements, corrections · une écriture validée est figée</p>
        </div>
        {peutCreer && <button className="bouton" onClick={ouvrir}>+ Nouvelle écriture</button>}
      </div>

      <div className="contenu-page" style={{ padding: '12px 28px 28px', display: 'grid', gap: 14 }}>
        {ecritures.length === 0 && <section className="carte-section"><p className="vide">Aucune écriture saisie à la main.</p></section>}
        {ecritures.map((e) => (
          <section key={e.id_ecriture} className="carte-section sans-marge">
            <div className="entete-avec-actions" style={{ padding: '12px 16px', gap: 10 }}>
              <div>
                <strong className="code">{e.numero}</strong> · {dateFr(e.date_ecriture)} · {e.libelle}{' '}
                <span className={'badge ' + (e.statut === 'validee' ? 'ok' : 'neutre')}>{e.statut === 'validee' ? 'Validée' : 'Brouillon'}</span>
                <div className="discret petit">
                  Saisie par {e.saisie_par}{e.validee_par ? ` · validée par ${e.validee_par} le ${e.date_validation}` : ''}
                </div>
              </div>
              {e.statut === 'brouillon' && (
                <div style={{ display: 'flex', gap: 8 }}>
                  {peutValider && <button className="bouton petit" onClick={() => action(e, 'valider')}>Valider</button>}
                  {peutCreer && <button className="bouton petit danger" onClick={() => window.confirm(`Supprimer le brouillon ${e.numero} ?`) && action(e, 'supprimer')}>Supprimer</button>}
                </div>
              )}
            </div>
            <table className="tableau">
              <thead><tr><th>Compte</th><th>Libellé</th><th className="num">Débit</th><th className="num">Crédit</th></tr></thead>
              <tbody>
                {e.lignes.map((l, i) => (
                  <tr key={i}>
                    <td style={{ whiteSpace: 'nowrap' }}><span className="code">{l.compte}</span> {l.nom_compte}</td>
                    <td>{l.libelle || ''}</td>
                    <td className="num">{parseFloat(l.debit) ? euro(l.debit) : ''}</td>
                    <td className="num">{parseFloat(l.credit) ? euro(l.credit) : ''}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan="2" className="fort">Total{e.total_debit !== e.total_credit && <span style={{ color: 'var(--erreur)' }}> · déséquilibrée</span>}</td>
                  <td className="num fort">{euro(e.total_debit)}</td><td className="num fort">{euro(e.total_credit)}</td>
                </tr>
              </tbody>
            </table>
          </section>
        ))}
      </div>

      {form && (
        <div className="fenetre-voile" onClick={() => setForm(null)}>
          <div className="fenetre" style={{ width: 'min(820px, 100%)' }} role="dialog" aria-label="Nouvelle écriture" onClick={(ev) => ev.stopPropagation()}>
            <h2>Nouvelle écriture</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
              <label className="champ">Date
                <input type="date" value={form.date} onChange={(ev) => setForm({ ...form, date: ev.target.value })} />
              </label>
              <label className="champ">Journal
                <select value={form.journal} onChange={(ev) => setForm({ ...form, journal: ev.target.value })}>
                  <option value="OD">Opérations diverses (OD)</option><option value="BAN">Banque (BAN)</option>
                </select>
              </label>
            </div>
            <label className="champ">Libellé
              <input placeholder="ex. Amortissement annuel du véhicule" value={form.libelle} onChange={(ev) => setForm({ ...form, libelle: ev.target.value })} />
            </label>

            <div className="lignes-saisie">
              <div className="ligne-saisie lignes-ecriture discret petit"><span>Compte</span><span>Libellé (facultatif)</span><span>Débit (€)</span><span>Crédit (€)</span><span></span></div>
              {form.lignes.map((l, i) => (
                <div key={i} className="ligne-saisie lignes-ecriture">
                  <select aria-label="Compte" value={l.compte} onChange={(ev) => majLigne(i, 'compte', ev.target.value)}>
                    <option value="">— Compte —</option>
                    {comptes.map((c) => <option key={c.numero} value={c.numero}>{c.numero} {c.libelle}</option>)}
                  </select>
                  <input aria-label="Libellé de la ligne" placeholder="Libellé (facultatif)" value={l.libelle} onChange={(ev) => majLigne(i, 'libelle', ev.target.value)} />
                  <input aria-label="Débit" type="number" min="0" step="0.01" placeholder="Débit" value={l.debit} onChange={(ev) => majLigne(i, 'debit', ev.target.value)} />
                  <input aria-label="Crédit" type="number" min="0" step="0.01" placeholder="Crédit" value={l.credit} onChange={(ev) => majLigne(i, 'credit', ev.target.value)} />
                  <button className="bouton petit danger" type="button" disabled={form.lignes.length <= 2}
                    onClick={() => setForm({ ...form, lignes: form.lignes.filter((_, j) => j !== i) })} aria-label="Retirer la ligne">✕</button>
                </div>
              ))}
              <button className="bouton petit secondaire" type="button" style={{ justifySelf: 'start' }}
                onClick={() => setForm({ ...form, lignes: [...form.lignes, ligneVide()] })}>+ Ligne</button>
            </div>

            <div className="resume-montants">
              <div><span>Total débit</span><strong>{euro(totD)}</strong></div>
              <div><span>Total crédit</span><strong>{euro(totC)}</strong></div>
              <div className="accent"><span>{ecart === 0 ? 'Équilibrée ✓' : 'Écart (débit − crédit)'}</span><strong>{euro(ecart)}</strong></div>
            </div>
            <div className="fenetre-actions">
              <button className="bouton secondaire" onClick={() => setForm(null)}>Annuler</button>
              <button className="bouton secondaire" onClick={() => enregistrer(false)}>Enregistrer en brouillon</button>
              {peutValider && <button className="bouton" onClick={() => enregistrer(true)}>Enregistrer et valider</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
