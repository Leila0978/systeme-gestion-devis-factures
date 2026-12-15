import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { peut, LIBELLES_ROLES } from '../permissions/droits';
import { euro } from '../utils/format';

const Dashboard = () => {
  const [stats, setStats] = useState({ devis: 0, factures: 0, montant: 0, clients: 0, collaborateurs: 0 });
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [profileData, setProfileData] = useState({});
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const token = localStorage.getItem('token');
  // Étape 3 (B.1) : quatre rôles. Les droits viennent de la matrice (via le serveur).
  const isAdmin = ['admin', 'super_admin'].includes(user.role);
  const estComptable = user.role === 'comptable';
  const estClient = user.role === 'client';
  const estInterne = !estClient;

  useEffect(() => {
    if (token) fetchStats();
    setProfileData({
      nom: user.nom || '',
      prenom: user.prenom || '',
      email: user.email || '',
      telephone: user.telephone || '',
      adresse: user.adresse || '',
      ville: user.ville || '',
      code_postal: user.code_postal || ''
    });
  }, []);

  const fetchStats = async () => {
    try {
      const config = { headers: { Authorization: `Bearer ${token}` } };
      // Le comptable n'a plus accès aux devis (point 4) : on ne les charge que si le rôle a le droit
      const devisRes = peut('devis', 'L') ? await axios.get('/api/devis', config) : { data: { data: [] } };
      let devisData = devisRes.data.data || [];
      const facturesRes = await axios.get('/api/factures', config);
      let facturesData = facturesRes.data.data || [];
      
      if (estClient) {
        devisData = devisData.filter(d => d.Client?.email === user.email);
        facturesData = facturesData.filter(f => f.Client?.email === user.email);
      }
      
      let clientsCount = 0;
      let collaborateursCount = 0;
      if (estInterne && peut('clients', 'L')) {
        try {
          const clientsRes = await axios.get('/api/clients', config);
          clientsCount = clientsRes.data.data?.length || 0;
        } catch (e) { }
        if (peut('utilisateurs', 'L')) {
          try {
            const usersRes = await axios.get('/api/utilisateurs', config);
            collaborateursCount = (usersRes.data.data || []).filter(u => u.role !== 'client').length;
          } catch (e) { }
        }
      }
      
      // Seules les factures émises comptent. Le « reste à payer » de chaque facture tient déjà compte
      // de ses paiements ET de ses notes de crédit : on ne les soustrait donc pas une deuxième fois.
      const emis = facturesData.filter(f => (f.statut_document || 'emise') === 'emise');
      const factures = emis.filter(f => (f.type_document || 'facture') === 'facture');
      setStats({
        devis: devisData.length,
        factures: factures.length,
        montant: Math.max(0, factures.reduce((sum, f) => sum + parseFloat(f.montant_restant || 0), 0)),
        clients: clientsCount,
        collaborateurs: collaborateursCount
      });
    } catch (err) { console.error('Erreur:', err); }
  };

  const handleSaveProfile = async () => {
    try {
      const config = { headers: { Authorization: `Bearer ${token}` } };
      await axios.put(`/api/clients/${user.id_client}`, profileData, config);
      const updatedUser = { ...user, ...profileData };
      localStorage.setItem('user', JSON.stringify(updatedUser));
      setShowEditProfile(false);
      alert('Profil mis à jour avec succès !');
      window.location.reload();
    } catch (error) {
      alert('Erreur lors de la mise à jour');
    }
  };

  const handleDeleteAccount = async () => {
    const confirmDelete = window.confirm('⚠️ Êtes-vous sûr de vouloir supprimer votre compte ?\n\nCette action est irréversible et supprimera toutes vos données.');
    if (confirmDelete) {
      const doubleConfirm = window.confirm('Dernière confirmation : Voulez-vous vraiment supprimer définitivement votre compte ?');
      if (doubleConfirm) {
        try {
          const config = { headers: { Authorization: `Bearer ${token}` } };
          await axios.delete(`/api/clients/${user.id_client}`, config);
          alert('Votre compte a été supprimé avec succès.');
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          window.location.href = '/login';
        } catch (error) {
          alert('Erreur lors de la suppression du compte. Vous avez peut-être des factures en cours.');
        }
      }
    }
  };


  return (
    <div>
      <div className="entete-page">
        <h1>{estClient ? 'Mon espace client' : estComptable ? 'Espace comptable' : 'Tableau de bord'}</h1>
        <p>Bonjour {user.prenom || user.nom} · {LIBELLES_ROLES[user.role] || user.role}</p>
      </div>

      <div style={{ maxWidth: '1200px', padding: '16px 28px 28px' }} className="contenu-page">
        <div className="grille-indicateurs" style={{ marginBottom: '22px' }}>
          {estInterne && !estComptable && (
            <div className="indicateur">
              <div className="indicateur-libelle">Clients</div>
              <div className="indicateur-valeur">{stats.clients}</div>
            </div>
          )}
          {estInterne && peut('utilisateurs', 'L') && (
            <div className="indicateur">
              <div className="indicateur-libelle">Collaborateurs</div>
              <div className="indicateur-valeur">{stats.collaborateurs}</div>
            </div>
          )}
          {!estComptable && (
            <div className="indicateur">
              <div className="indicateur-libelle">{estInterne ? 'Devis' : 'Mes demandes'}</div>
              <div className="indicateur-valeur">{stats.devis}</div>
            </div>
          )}
          <div className="indicateur">
            <div className="indicateur-libelle">{estInterne ? 'Factures émises' : 'Mes factures'}</div>
            <div className="indicateur-valeur">{stats.factures}</div>
          </div>
          <div className="indicateur accent">
            <div className="indicateur-libelle">{estInterne ? 'Montant dû par les clients' : 'Mon montant dû'}</div>
            <div className="indicateur-valeur">{euro(stats.montant)}</div>
          </div>
        </div>

        <section className="carte-section">
          <h2 className="titre-section">Actions rapides</h2>
          <div className="actions-rapides">
            {estClient && <a className="action-rapide principale" href="/devis">Nouvelle demande de devis</a>}
            {isAdmin && <a className="action-rapide principale" href="/devis">Traiter les demandes de devis</a>}
            {!estComptable && <a className="action-rapide" href="/devis">{estInterne ? 'Tous les devis' : 'Mes demandes'}</a>}
            <a className="action-rapide" href="/factures">{estInterne ? 'Toutes les factures' : 'Mes factures'}</a>
            {peut('etats', 'L') && <a className="action-rapide" href="/tva">État de TVA</a>}
            {estInterne && !estComptable && <a className="action-rapide" href="/clients">Clients</a>}
            {peut('utilisateurs', 'L') && <a className="action-rapide" href="/comptes">Comptes et rôles</a>}
            <a className="action-rapide" href="/produits">Nos produits solaires</a>
            {estClient && <button className="action-rapide" onClick={() => setShowEditProfile(true)}>Modifier mes informations</button>}
            {estClient && <button className="action-rapide danger" onClick={handleDeleteAccount}>Supprimer mon compte</button>}
          </div>
        </section>
      </div>

      {/* Modal Modifier Profil */}
      {showEditProfile && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--carte)', padding: '30px', borderRadius: '16px', width: '90%', maxWidth: '500px', maxHeight: '80vh', overflowY: 'auto' }}>
            <h2 style={{ margin: '0 0 20px 0', color: 'var(--bleu)' }}>✏️ Modifier mes informations</h2>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: '500' }}>Nom</label>
                <input
                  type="text"
                  value={profileData.nom}
                  onChange={(e) => setProfileData({...profileData, nom: e.target.value})}
                  style={{ width: '100%', padding: '12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
                />
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: '500' }}>Prénom</label>
                <input
                  type="text"
                  value={profileData.prenom}
                  onChange={(e) => setProfileData({...profileData, prenom: e.target.value})}
                  style={{ width: '100%', padding: '12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
                />
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: '500' }}>Email</label>
                <input
                  type="email"
                  value={profileData.email}
                  onChange={(e) => setProfileData({...profileData, email: e.target.value})}
                  style={{ width: '100%', padding: '12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
                />
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: '500' }}>Téléphone</label>
                <input
                  type="text"
                  value={profileData.telephone}
                  onChange={(e) => setProfileData({...profileData, telephone: e.target.value})}
                  style={{ width: '100%', padding: '12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
                />
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: '500' }}>Adresse</label>
                <input
                  type="text"
                  value={profileData.adresse}
                  onChange={(e) => setProfileData({...profileData, adresse: e.target.value})}
                  style={{ width: '100%', padding: '12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
                />
              </div>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: '500' }}>Ville</label>
                  <input
                    type="text"
                    value={profileData.ville}
                    onChange={(e) => setProfileData({...profileData, ville: e.target.value})}
                    style={{ width: '100%', padding: '12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: '500' }}>Code postal</label>
                  <input
                    type="text"
                    value={profileData.code_postal}
                    onChange={(e) => setProfileData({...profileData, code_postal: e.target.value})}
                    style={{ width: '100%', padding: '12px', border: '1px solid var(--bord)', borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>
            </div>
            
            <div style={{ display: 'flex', gap: '15px', marginTop: '25px' }}>
              <button
                onClick={handleSaveProfile}
                style={{ flex: 1, padding: '12px', background: 'var(--bleu)', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: '500', fontSize: '16px' }}
              >
                💾 Sauvegarder
              </button>
              <button
                onClick={() => setShowEditProfile(false)}
                style={{ flex: 1, padding: '12px', background: '#95a5a6', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: '500', fontSize: '16px' }}
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
