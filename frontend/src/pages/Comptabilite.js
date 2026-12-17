/**
 * Écrans comptables (étape 4) : journaux, grand livre, balance, bilan, compte de résultats.
 * Lecture seule : les écritures viennent des factures, notes de crédit et achats.
 * Données : /api/comptabilite (vues SQL de la partie 4).
 */
import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { euro } from '../utils/format';
import { peut } from '../permissions/droits';
import PlanComptable from '../components/PlanComptable';

const ONGLETS = [
  { id: 'journaux', libelle: 'Journaux' },
  { id: 'grand-livre', libelle: 'Grand livre' },
  { id: 'balance', libelle: 'Balance' },
  { id: 'bilan', libelle: 'Bilan' },
  { id: 'resultats', libelle: 'Compte de résultats' },
  { id: 'plan', libelle: 'Plan comptable' }
];
const JOURNAUX = { '': 'Tous les journaux', VEN: 'Ventes (VEN)', ACH: 'Achats (ACH)', BAN: 'Banque (BAN)', OD: 'Opérations diverses (OD)', NCV: 'Notes de crédit ventes (NCV)', NCA: 'Notes de crédit achats (NCA)' };

const dateFr = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('fr-BE') : '');
const n = (v) => parseFloat(v || 0);
const montant = (v) => (n(v) === 0 ? '' : euro(v));

export default function Comptabilite() {
  const [onglet, setOnglet] = useState('journaux');
  const [exercices, setExercices] = useState([]);
  const [exercice, setExercice] = useState('');
  const [date, setDate] = useState('');
  const [dateDebut, setDateDebut] = useState('');
  const [dateFin, setDateFin] = useState('');
  const [resultatPeriode, setResultatPeriode] = useState(null);
  const [comptesPeriode, setComptesPeriode] = useState([]);
  const [chargementResultat, setChargementResultat] = useState(false);
  const [erreurResultat, setErreurResultat] = useState('');
  const [journal, setJournal] = useState('');
  const [lignes, setLignes] = useState([]);       // lignes d'écriture de l'exercice
  const [etats, setEtats] = useState(null);       // { comptes, bilan }
  const [compte, setCompte] = useState('');
  const [erreur, setErreur] = useState('');
  const [chargement, setChargement] = useState(false);

  const config = { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } };
  const ex = exercices.find((e) => String(e.id_exercice) === String(exercice));

  // Nouvel exercice à date de début libre (point 7 du prof) : réservé au comptable
  const peutCreerExercice = peut('comptabilite', 'C');
  const [nouvelExercice, setNouvelExercice] = useState(null);   // { date_debut, date_fin } ou null
  const unAnPlusTard = (d) => {
    const x = new Date(d + 'T00:00:00');
    x.setFullYear(x.getFullYear() + 1);
    x.setDate(x.getDate() - 1);
    return x.toLocaleDateString('sv-SE');
  };
  const ouvrirNouvelExercice = () => {
    const dernier = [...exercices].sort((a, b) => (a.date_fin < b.date_fin ? 1 : -1))[0];
    let debut = new Date().toLocaleDateString('sv-SE');
    if (dernier) {
      const x = new Date(dernier.date_fin.slice(0, 10) + 'T00:00:00');
      x.setDate(x.getDate() + 1);
      debut = x.toLocaleDateString('sv-SE');
    }
    setNouvelExercice({ date_debut: debut, date_fin: unAnPlusTard(debut) });
  };
  const creerExercice = async () => {
    try {
      const r = await axios.post('/api/comptabilite/exercices', nouvelExercice, config);
      alert(r.data.message);
      setNouvelExercice(null);
      const liste = (await axios.get('/api/comptabilite/exercices', config)).data.data || [];
      setExercices(liste);
    } catch (e) {
      alert(e.response?.data?.message || e.message);
    }
  };
  const libelleExercice = (e) => {
    const d = e.date_debut.slice(0, 10);
    const f = e.date_fin.slice(0, 10);
    return d.slice(5) === '01-01' && f.slice(5) === '12-31' ? d.slice(0, 4) : `${dateFr(d)} → ${dateFr(f)}`;
  };

  useEffect(() => {
    axios.get('/api/comptabilite/exercices', config).then((r) => {
      const liste = r.data.data || [];
      setExercices(liste);
      // Exercice en cours par défaut (celui qui contient aujourd'hui), sinon le plus récent
      const auj = new Date().toISOString().slice(0, 10);
      const enCours = liste.find((e) => e.date_debut <= auj && auj <= e.date_fin) || liste[0];
      if (enCours) {
        setExercice(String(enCours.id_exercice));
        setDate(enCours.date_fin);
        setDateDebut(enCours.date_debut);
        setDateFin(enCours.date_fin);
      }
    }).catch((e) => setErreur(e.response?.data?.message || e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ex || !date) return;
    // Début de période choisi (par défaut : début de l'exercice)
    const du = dateDebut && dateDebut >= ex.date_debut && dateDebut <= date ? dateDebut : ex.date_debut;
    setChargement(true); setErreur('');
    Promise.all([
      axios.get('/api/comptabilite/journaux', { ...config, params: { du, au: date } }),
      axios.get('/api/comptabilite/etats', { ...config, params: { exercice, date, du } })
    ]).then(([j, e]) => { setLignes(j.data.data || []); setEtats(e.data.data); })
      .catch((e) => setErreur(e.response?.data?.message || e.message))
      .finally(() => setChargement(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercice, date, dateDebut]);
  useEffect(() => {
    if (onglet !== 'resultats') return;

    setResultatPeriode(null);
    setComptesPeriode([]);
    setErreurResultat('');

    if (!dateDebut || !dateFin || dateDebut > dateFin) {
      setErreurResultat('Veuillez indiquer une période valide.');
      setChargementResultat(false);
      return;
    }

    let actif = true;
    setChargementResultat(true);

    Promise.all([
      axios.get('/api/comptabilite/resultat', {
        ...config,
        params: { du: dateDebut, au: dateFin }
      }),
      axios.get('/api/comptabilite/journaux', {
        ...config,
        params: { du: dateDebut, au: dateFin }
      })
    ]).then(([r, j]) => {
      if (!actif) return;

      setResultatPeriode(r.data.data);
      setComptesPeriode(j.data.data || []);
    }).catch((e) => {
      if (actif) {
        setErreurResultat(e.response?.data?.message || e.message);
      }
    }).finally(() => {
      if (actif) setChargementResultat(false);
    });

    return () => { actif = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onglet, dateDebut, dateFin]);
  // Journaux : lignes regroupées par écriture
  const ecritures = useMemo(() => {
    const parId = new Map();
    lignes.filter((l) => !journal || l.journal === journal).forEach((l) => {
      if (!parId.has(l.id_ecriture)) parId.set(l.id_ecriture, { ...l, lignes: [] });
      parId.get(l.id_ecriture).lignes.push(l);
    });
    return [...parId.values()];
  }, [lignes, journal]);
  const detailResultat = useMemo(() => {
    const parCompte = new Map();

    comptesPeriode.forEach((l) => {
      const numero = String(l.numero_compte);
      const classe = numero.charAt(0);

      if (classe !== '6' && classe !== '7') return;

      if (!parCompte.has(numero)) {
        parCompte.set(numero, {
          numero_compte: numero,
          nom_compte: l.nom_compte,
          classe: classe,
          solde: 0
        });
      }

      parCompte.get(numero).solde += n(l.debit) - n(l.credit);
    });

    return [...parCompte.values()].sort((a, b) =>
      a.numero_compte.localeCompare(b.numero_compte)
    );
  }, [comptesPeriode]);
  const comptes = etats?.comptes || [];
  const comptesGrandLivre = etats?.comptesGrandLivre || [];
  const comptesBilan = etats?.comptesBilan || [];
  const totalDebit = comptes.reduce((s, c) => s + n(c.total_debit), 0);
  const totalCredit = comptes.reduce((s, c) => s + n(c.total_credit), 0);
  const equilibre = Math.abs(totalDebit - totalCredit) < 0.005;

  return (
    <div>
      <div className="entete-page entete-avec-actions">
        <div>
          <h1>Comptabilité</h1>
          <p>Écritures validées, générées depuis les factures, notes de crédit et achats</p>
        </div>
        <div className="masquer-impression" style={{ display: 'flex', gap: 8 }}>
          {peutCreerExercice && (
            <button className="bouton secondaire" onClick={ouvrirNouvelExercice}>+ Nouvel exercice</button>
          )}
          <button className="bouton secondaire" onClick={() => window.print()}>Imprimer / PDF</button>
        </div>
      </div>

      {nouvelExercice && (
        <div className="fenetre-voile" onClick={() => setNouvelExercice(null)}>
          <div className="fenetre" role="dialog" aria-label="Nouvel exercice" onClick={(e) => e.stopPropagation()}>
            <h2>Nouvel exercice comptable</h2>
            <p>L'exercice peut commencer n'importe quel jour (par exemple le 27 février). Les trimestres sont créés automatiquement.
              Un premier exercice peut durer jusqu'à 24 mois.</p>
            <div className="filtres">
              <label>Début
                <input type="date" value={nouvelExercice.date_debut}
                  onChange={(e) => setNouvelExercice({ date_debut: e.target.value, date_fin: e.target.value ? unAnPlusTard(e.target.value) : '' })} />
              </label>
              <label>Fin
                <input type="date" value={nouvelExercice.date_fin} min={nouvelExercice.date_debut}
                  onChange={(e) => setNouvelExercice({ ...nouvelExercice, date_fin: e.target.value })} />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="bouton secondaire" onClick={() => setNouvelExercice(null)}>Annuler</button>
              <button className="bouton" onClick={creerExercice}>Créer l'exercice</button>
            </div>
          </div>
        </div>
      )}

      <div className="contenu-page" style={{ padding: '12px 28px 28px' }}>
        {onglet !== 'plan' && <div className="filtres masquer-impression">
          <label>Exercice
            <select value={exercice} onChange={(e) => {
              setExercice(e.target.value);
              const x = exercices.find((y) => String(y.id_exercice) === e.target.value);
              if (x) {
                setDate(x.date_fin);
                setDateDebut(x.date_debut);
                setDateFin(x.date_fin);
              }
            }}>
              {exercices.map((e) => (
                <option key={e.id_exercice} value={e.id_exercice}>{libelleExercice(e)}</option>
              ))}
            </select>
          </label>
          {onglet === 'resultats' ? (
            <>
              <label>Du
                <input
                  type="date"
                  value={dateDebut}
                  min={ex?.date_debut}
                  max={ex?.date_fin}
                  onChange={(e) => setDateDebut(e.target.value)}
                />
              </label>
              <label>Au
                <input
                  type="date"
                  value={dateFin}
                  min={ex?.date_debut}
                  max={ex?.date_fin}
                  onChange={(e) => setDateFin(e.target.value)}
                />
              </label>
            </>
          ) : (
            <>
              {(onglet === 'journaux' || onglet === 'grand-livre') && (
                <label>Du
                  <input
                    type="date"
                    value={dateDebut}
                    min={ex?.date_debut}
                    max={date || ex?.date_fin}
                    onChange={(e) => setDateDebut(e.target.value)}
                  />
                </label>
              )}
              <label>Jusqu'au
                <input
                  type="date"
                  value={date}
                  min={ex?.date_debut}
                  max={ex?.date_fin}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            </>
          )}
          {onglet === 'journaux' && (
            <label>Journal
              <select value={journal} onChange={(e) => setJournal(e.target.value)}>
                {Object.entries(JOURNAUX).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          )}
          {onglet === 'grand-livre' && (
            <label>Compte
              <select value={compte} onChange={(e) => setCompte(e.target.value)}>
                <option value="">Tous les comptes</option>
                {comptesGrandLivre.map((c) => <option key={c.numero_compte} value={c.numero_compte}>{c.numero_compte} · {c.nom_compte}</option>)}
              </select>
            </label>
          )}
        </div>}

        <div className="onglets masquer-impression" role="tablist">
          {ONGLETS.map((o) => (
            <button key={o.id} role="tab" aria-selected={onglet === o.id}
              className={'onglet' + (onglet === o.id ? ' actif' : '')} onClick={() => setOnglet(o.id)}>
              {o.libelle}
            </button>
          ))}
        </div>

        <h2 className="titre-impression">
          {ONGLETS.find((o) => o.id === onglet).libelle}
          {onglet === 'plan' ? '' : onglet === 'resultats'
            ? ` du ${dateFr(dateDebut)} au ${dateFr(dateFin)}`
            : ` au ${dateFr(date)}`}
        </h2>

        {erreur && <div className="alerte erreur">{erreur}</div>}
        {chargement && <div className="alerte">Chargement…</div>}

        {onglet === 'plan' && <PlanComptable />}

        {!chargement && onglet === 'journaux' && (
          <section className="carte-section sans-marge">
            {ecritures.length === 0 && <p className="vide">Aucune écriture sur cette période.</p>}
            {ecritures.map((e) => (
              <div key={e.id_ecriture} className="ecriture">
                <div className="ecriture-entete">
                  <span className="pastille">{e.journal}</span>
                  <strong>{e.numero_ecriture}</strong>
                  <span className="discret">{dateFr(e.date_ecriture)}</span>
                  <span className="ecriture-libelle">{e.libelle}</span>
                </div>
                <table className="tableau">
                  <thead><tr><th>Compte</th><th>Libellé du compte</th><th className="num">Débit</th><th className="num">Crédit</th></tr></thead>
                  <tbody>
                    {e.lignes.map((l, i) => (
                      <tr key={i}>
                        <td className="code">{l.numero_compte}</td><td>{l.nom_compte}</td>
                        <td className="num">{montant(l.debit)}</td><td className="num">{montant(l.credit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </section>
        )}

        {!chargement && onglet === 'grand-livre' && (
          <div className="pile">
            {comptesGrandLivre.filter((c) => !compte || c.numero_compte === compte).map((c) => {
              let solde = n(c.solde_ouverture);
              const mouvements = lignes.filter((l) => l.numero_compte === c.numero_compte);
              return (
                <section key={c.numero_compte} className="carte-section sans-marge">
                  <h3 className="titre-compte"><span className="code">{c.numero_compte}</span> {c.nom_compte}</h3>
                  <table className="tableau">
                    <thead><tr><th>Date</th><th>Écriture</th><th>Libellé</th><th className="num">Débit</th><th className="num">Crédit</th><th className="num">Solde</th></tr></thead>
                    <tbody>
                      {n(c.solde_ouverture) !== 0 && (
                        <tr>
                          <td>—</td>
                          <td>—</td>
                          <td><strong>Solde d'ouverture</strong></td>
                          <td></td>
                          <td></td>
                          <td className="num fort">
                            {euro(Math.abs(n(c.solde_ouverture)))}
                            {' '}
                            {n(c.solde_ouverture) >= 0 ? 'D' : 'C'}
                          </td>
                        </tr>
                      )}
                      {mouvements.map((l, i) => {
                        solde += n(l.debit) - n(l.credit);
                        return (
                          <tr key={i}>
                            <td>{dateFr(l.date_ecriture)}</td><td className="code">{l.numero_ecriture}</td><td>{l.libelle}</td>
                            <td className="num">{montant(l.debit)}</td><td className="num">{montant(l.credit)}</td>
                            <td className="num fort">{euro(Math.abs(solde))} {solde >= 0 ? 'D' : 'C'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </div>
        )}

        {!chargement && onglet === 'balance' && (
          <section className="carte-section sans-marge">
            <table className="tableau">
              <thead><tr><th>Compte</th><th>Libellé</th><th className="num">Total débit</th><th className="num">Total crédit</th><th className="num">Solde débiteur</th><th className="num">Solde créditeur</th></tr></thead>
              <tbody>
                {comptes.map((c) => (
                  <tr key={c.numero_compte}>
                    <td className="code">{c.numero_compte}</td><td>{c.nom_compte}</td>
                    <td className="num">{euro(c.total_debit)}</td><td className="num">{euro(c.total_credit)}</td>
                    <td className="num">{n(c.solde) > 0 ? euro(c.solde) : ''}</td><td className="num">{n(c.solde) < 0 ? euro(-n(c.solde)) : ''}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan="2">Total</td><td className="num">{euro(totalDebit)}</td><td className="num">{euro(totalCredit)}</td><td colSpan="2"></td></tr>
              </tfoot>
            </table>
            <p className={'controle ' + (equilibre ? 'ok' : 'ko')}>
              {equilibre ? '✓ Balance équilibrée : total débit = total crédit' : '✗ Balance déséquilibrée : à vérifier'}
            </p>
          </section>
        )}

        {!chargement && onglet === 'bilan' && etats?.bilan && (
          <div className="deux-colonnes">
            <section className="carte-section sans-marge">
              <h3 className="titre-section">Actif</h3>
              <table className="tableau">
                <tbody>
                  {comptesBilan.filter((c) => c.type === 'actif').map((c) => (
                    <tr key={c.numero_compte}>
                      <td className="code">{c.numero_compte}</td>
                      <td>{c.nom_compte}</td>
                      <td className="num">{euro(c.solde)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan="2">Total actif</td>
                    <td className="num">{euro(etats.bilan.total_actif)}</td>
                  </tr>
                </tfoot>
              </table>
            </section>
            <section className="carte-section sans-marge">
              <h3 className="titre-section">Passif</h3>
              <table className="tableau">
                <tbody>
                  {comptesBilan.filter((c) => c.type === 'passif').map((c) => (
                    <tr key={c.numero_compte}>
                      <td className="code">{c.numero_compte}</td>
                      <td>{c.nom_compte}</td>
                      <td className="num">{euro(-n(c.solde))}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan="3"><strong>Capitaux propres</strong></td>
                  </tr>
                  <tr>
                    <td>—</td>
                    <td>Résultat antérieur reporté</td>
                    <td className="num">
                      {euro(etats.bilan.resultat_anterieur)}
                    </td>
                  </tr>
                  <tr>
                    <td>—</td>
                    <td>Résultat de l'exercice</td>
                    <td className="num">
                      {euro(etats.bilan.resultat_exercice)}
                    </td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan="2">Total passif</td>
                    <td className="num">
                      {euro(etats.bilan.total_passif)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </section>
            <p className={'controle pleine-largeur ' + (Math.abs(n(etats.bilan.total_actif) - n(etats.bilan.total_passif)) < 0.005 ? 'ok' : 'ko')}>
              {Math.abs(n(etats.bilan.total_actif) - n(etats.bilan.total_passif)) < 0.005
                ? 'Bilan équilibré : total actif = total passif'
                : 'Bilan déséquilibré : à vérifier'}
            </p>
          </div>
        )}
        {onglet === 'resultats' && (
          <>
            {erreurResultat && (
              <div className="alerte erreur">{erreurResultat}</div>
            )}

            {chargementResultat && (
              <div className="alerte">Chargement…</div>
            )}

            {!chargementResultat && !erreurResultat &&
              dateDebut && dateFin && resultatPeriode && (
                <div className="deux-colonnes">

                  <section className="carte-section sans-marge">
                    <h3 className="titre-section">Charges (classe 6)</h3>
                    <table className="tableau">
                      <tbody>
                        {detailResultat.filter((c) => c.classe === '6').map((c) => (
                          <tr key={c.numero_compte}>
                            <td className="code">{c.numero_compte}</td>
                            <td>{c.nom_compte}</td>
                            <td className="num">{euro(c.solde)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan="2">Total charges</td>
                          <td className="num">
                            {euro(resultatPeriode.total_charges)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </section>

                  <section className="carte-section sans-marge">
                    <h3 className="titre-section">Produits (classe 7)</h3>
                    <table className="tableau">
                      <tbody>
                        {detailResultat.filter((c) => c.classe === '7').map((c) => (
                          <tr key={c.numero_compte}>
                            <td className="code">{c.numero_compte}</td>
                            <td>{c.nom_compte}</td>
                            <td className="num">{euro(-n(c.solde))}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan="2">Total produits</td>
                          <td className="num">
                            {euro(resultatPeriode.total_produits)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </section>

                  <div className="indicateur accent pleine-largeur">
                    <div className="indicateur-libelle">
                      Résultat de la période (produits − charges)
                    </div>
                    <div className="indicateur-valeur">
                      {euro(resultatPeriode.resultat)}
                    </div>
                  </div>

                </div>
              )}
          </>
        )}

      </div>
    </div>
  );
}
