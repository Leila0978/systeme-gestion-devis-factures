/**
 * Page « Comptes et rôles » (étape 3, B.1.1)
 *   Super-admin : crée un compte avec un rôle, change le rôle d'un compte, lit le journal d'audit.
 *   Admin       : lecture seule de la liste des comptes.
 */
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { peut, utilisateurCourant, LIBELLES_ROLES } from './droits';

const VIDE = { prenom: '', nom: '', email: '', mot_de_passe: '', role: 'comptable' };

const ComptesRoles = () => {
  const moi = utilisateurCourant();
  const peutCreer = peut('utilisateurs', 'C');
  const peutModifier = peut('utilisateurs', 'M');
  const peutVoirAudit = peut('audit', 'L');

  const [comptes, setComptes] = useState([]);
  const [rolesPossibles, setRolesPossibles] = useState(['super_admin', 'admin', 'comptable']);
  const [audit, setAudit] = useState([]);
  const [form, setForm] = useState(VIDE);
  const [message, setMessage] = useState(null);

  const charger = async () => {
    const r = await axios.get('/api/permissions/comptes');
    setComptes(r.data.data || []);
    if (r.data.roles_attribuables) setRolesPossibles(r.data.roles_attribuables);
    if (peutVoirAudit) {
      const a = await axios.get('/api/permissions/audit');
      setAudit(a.data.data || []);
    }
  };

  useEffect(() => { charger().catch(() => {}); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const afficher = (type, texte) => { setMessage({ type, texte }); setTimeout(() => setMessage(null), 5000); };

  const creer = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/permissions/comptes', form);
      afficher('ok', `Compte créé : ${form.prenom} ${form.nom} (${LIBELLES_ROLES[form.role]}).`);
      setForm(VIDE);
      charger();
    } catch (err) {
      afficher('erreur', err.response?.data?.message || 'Erreur lors de la création du compte.');
    }
  };

  const changerRole = async (compte, role) => {
    if (role === compte.role) return;
    if (!window.confirm(`Changer le rôle de ${compte.prenom} ${compte.nom} : ${LIBELLES_ROLES[compte.role]} → ${LIBELLES_ROLES[role]} ?`)) return;
    try {
      const r = await axios.patch(`/api/permissions/comptes/${compte.id_utilisateur}/role`, { role });
      afficher('ok', r.data.message);
      charger();
    } catch (err) {
      afficher('erreur', err.response?.data?.message || 'Erreur lors du changement de rôle.');
    }
  };

  const date = (d) => (d ? new Date(d).toLocaleString('fr-BE') : '');

  return (
    <div style={{ minHeight: '100vh', background: '#f5f7fb' }}>
      <div style={{ background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', padding: '20px', color: 'white' }}>
        <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h1 style={{ margin: 0, fontSize: '24px' }}>🔐 Comptes et rôles</h1>
          <button onClick={() => { window.location.href = '/dashboard'; }} style={S.retour}>← Retour au Dashboard</button>
        </div>
      </div>

      <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '20px' }}>
        {message && (
          <div style={{ ...S.message, background: message.type === 'ok' ? '#e8f5e9' : '#ffebee', color: message.type === 'ok' ? '#2e7d32' : '#c62828' }}>
            {message.texte}
          </div>
        )}

        {!peutCreer && (
          <div style={{ ...S.message, background: '#fff8e1', color: '#8d6e00' }}>
            Lecture seule : seul le super-admin crée des comptes et change les rôles.
          </div>
        )}

        {peutCreer && (
          <form onSubmit={creer} style={S.carte}>
            <h2 style={S.titre}>Créer un compte</h2>
            <div style={S.grille}>
              <input style={S.champ} placeholder="Prénom" value={form.prenom} onChange={(e) => setForm({ ...form, prenom: e.target.value })} required />
              <input style={S.champ} placeholder="Nom" value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })} required />
              <input style={S.champ} type="email" placeholder="E-mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
              <input style={S.champ} type="password" placeholder="Mot de passe (8 caractères minimum)" minLength={8} value={form.mot_de_passe} onChange={(e) => setForm({ ...form, mot_de_passe: e.target.value })} required />
              <select style={S.champ} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {rolesPossibles.map((r) => <option key={r} value={r}>{LIBELLES_ROLES[r]}</option>)}
              </select>
              <button type="submit" style={S.bouton}>Créer le compte</button>
            </div>
          </form>
        )}

        <div style={S.carte}>
          <h2 style={S.titre}>Comptes ({comptes.length})</h2>
          <table style={S.table}>
            <thead>
              <tr style={S.entete}><th style={S.th}>Nom</th><th style={S.th}>E-mail</th><th style={S.th}>Rôle</th><th style={S.th}>Actif</th><th style={S.th}>Créé le</th></tr>
            </thead>
            <tbody>
              {comptes.map((c) => (
                <tr key={c.id_utilisateur} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={S.td}>{c.prenom} {c.nom}</td>
                  <td style={S.td}>{c.email}</td>
                  <td style={S.td}>
                    {peutModifier && c.role !== 'client' && c.id_utilisateur !== moi.id_utilisateur ? (
                      <select value={c.role} onChange={(e) => changerRole(c, e.target.value)} style={S.champ}>
                        {rolesPossibles.map((r) => <option key={r} value={r}>{LIBELLES_ROLES[r]}</option>)}
                      </select>
                    ) : (
                      <span style={S.badge}>{LIBELLES_ROLES[c.role] || c.role}</span>
                    )}
                  </td>
                  <td style={S.td}>{c.actif === false ? 'Non' : 'Oui'}</td>
                  <td style={S.td}>{date(c.date_creation)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {peutVoirAudit && (
          <div style={S.carte}>
            <h2 style={S.titre}>Journal d'audit</h2>
            {audit.length === 0 ? <p style={{ color: '#888' }}>Aucune action enregistrée.</p> : (
              <table style={S.table}>
                <thead>
                  <tr style={S.entete}><th style={S.th}>Date</th><th style={S.th}>Auteur</th><th style={S.th}>Action</th><th style={S.th}>Compte</th><th style={S.th}>Ancien rôle</th><th style={S.th}>Nouveau rôle</th></tr>
                </thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id_audit} style={{ borderBottom: '1px solid #eee' }}>
                      <td style={S.td}>{date(a.date_action)}</td>
                      <td style={S.td}>{a.auteur}</td>
                      <td style={S.td}>{a.action === 'changement_role' ? 'Changement de rôle' : a.action === 'creation_compte' ? 'Création de compte' : a.action}</td>
                      <td style={S.td}>{a.compte_concerne || `#${a.id_entite}`}</td>
                      <td style={S.td}>{LIBELLES_ROLES[a.ancienne_valeur] || a.ancienne_valeur || '—'}</td>
                      <td style={S.td}>{LIBELLES_ROLES[a.nouvelle_valeur] || a.nouvelle_valeur || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const S = {
  retour: { padding: '10px 20px', background: 'rgba(255,255,255,0.2)', color: 'white', border: '1px solid rgba(255,255,255,0.3)', borderRadius: '8px', cursor: 'pointer' },
  carte: { background: 'white', padding: '25px', borderRadius: '12px', boxShadow: '0 2px 8px rgba(0,0,0,0.1)', marginBottom: '20px', overflowX: 'auto' },
  titre: { margin: '0 0 15px 0', fontSize: '20px' },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' },
  champ: { padding: '10px', border: '1px solid #ccc', borderRadius: '6px', fontSize: '14px' },
  bouton: { padding: '10px', background: '#667eea', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' },
  message: { padding: '12px 16px', borderRadius: '8px', marginBottom: '15px', fontWeight: 500 },
  table: { width: '100%', borderCollapse: 'collapse' },
  entete: { background: '#f5f7fb' },
  th: { padding: '10px', textAlign: 'left', fontSize: '13px', color: '#555' },
  td: { padding: '10px', fontSize: '14px' },
  badge: { padding: '3px 10px', background: '#ede7f6', borderRadius: '12px', fontSize: '13px' }
};

export default ComptesRoles;
