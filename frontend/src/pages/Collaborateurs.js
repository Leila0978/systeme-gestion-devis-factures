import React, { useState, useEffect } from 'react';
import axios from 'axios';

// Rôle affiché sur la fiche (avant : « Administrateur » pour tout le monde)
const ROLES = {
  super_admin: { libelle: 'Super-admin', classe: 'info' },
  admin: { libelle: 'Admin', classe: 'info' },
  comptable: { libelle: 'Comptable', classe: 'attention' },
};

function Collaborateurs() {
  const [collaborateurs, setCollaborateurs] = useState([]);
  const [loading, setLoading] = useState(true);

  const token = localStorage.getItem('token');
  const config = { headers: { Authorization: `Bearer ${token}` } };

  useEffect(() => {
    fetchCollaborateurs();
  }, []);

  const fetchCollaborateurs = async () => {
    try {
      const res = await axios.get('/api/utilisateurs', config);
      const admins = (res.data.data || []).filter(u => u.role !== 'client');
      setCollaborateurs(admins);
    } catch (error) {
      console.error('Erreur:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div style={styles.loading}>Chargement...</div>;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--fond)' }}>
      

      <div style={styles.container}>
        <h1 style={styles.title}>Collaborateurs</h1>
        <p style={styles.subtitle}>{collaborateurs.length} collaborateur(s) enregistré(s)</p>

        {collaborateurs.length === 0 ? (
          <div style={styles.empty}>Aucun collaborateur pour le moment</div>
        ) : (
          <div style={styles.grid}>
            {collaborateurs.map(collab => (
              <div key={collab.id_utilisateur} style={styles.card}>
                <div style={styles.cardHeader}>
                  <span style={styles.avatar}>{(collab.prenom || 'A')[0].toUpperCase()}</span>
                  <div>
                    <h3 style={styles.collabName}>{collab.prenom} {collab.nom}</h3>
                    <span className={'badge ' + (ROLES[collab.role]?.classe || 'neutre')}>{ROLES[collab.role]?.libelle || collab.role}</span>
                  </div>
                </div>
                <div style={styles.cardBody}>
                  <p>{collab.email}</p>
                  {collab.telephone && <p>{collab.telephone}</p>}
                  <p className="discret">Inscrit le {new Date(collab.date_creation).toLocaleDateString('fr-BE')}</p>
                  <p><span className={'badge ' + (collab.actif ? 'ok' : 'erreur')}>{collab.actif ? 'Actif' : 'Inactif'}</span></p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const styles = {
  container: { padding: '20px', maxWidth: '1200px', margin: '0 auto' },
  title: { color: 'var(--marine)', marginBottom: '5px' },
  subtitle: { color: 'var(--texte-2)', marginBottom: '24px' },
  loading: { textAlign: 'center', padding: '50px', fontSize: '18px' },
  empty: { textAlign: 'center', padding: '50px', color: 'var(--texte-2)', fontSize: '18px', background: 'var(--carte)', borderRadius: '12px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '20px' },
  card: { background: 'var(--carte)', borderRadius: '12px', padding: '18px', boxShadow: 'var(--ombre)', border: '1px solid var(--bord)' },
  cardHeader: { display: 'flex', alignItems: 'center', gap: '15px', marginBottom: '15px' },
  avatar: { width: '44px', height: '44px', flexShrink: 0, borderRadius: '50%', background: 'var(--avatar)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', fontWeight: 'bold' },
  collabName: { margin: '0 0 4px', fontSize: '17px', color: 'var(--marine)' },
  badge: { fontSize: '12px', color: '#fff', background: 'var(--bleu)', padding: '4px 10px', borderRadius: '20px', display: 'inline-block', marginTop: '5px' },
  cardBody: { borderTop: '1px solid var(--bord)', paddingTop: '12px', display: 'grid', gap: '6px', fontSize: '14px', color: 'var(--marine)', overflowWrap: 'anywhere' }
};

export default Collaborateurs;
