/**
 * Inscription publique : crée toujours un compte CLIENT (règle B.1.1, appliquée aussi par le serveur).
 * Même présentation que la page de connexion. L'ancien écran « Je suis administrateur » protégé par un
 * code écrit dans le code source a été retiré : les comptes internes sont créés par le super-admin.
 */
import React, { useState } from 'react';
import axios from 'axios';
import '../styles/Login.css';
import LogoIcone from '../components/LogoIcone';
import BasculeTheme from '../components/BasculeTheme';

const Register = () => {
  const [formData, setFormData] = useState({
    nom: '', prenom: '', email: '', mot_de_passe: '', telephone: '',
    numero_tva: '', adresse: '', ville: '', code_postal: '', type_client: 'particulier',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const pro = formData.type_client === 'professionnel';

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });
  const choisirType = (type) => setFormData({ ...formData, type_client: type, numero_tva: type === 'particulier' ? '' : formData.numero_tva });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const response = await axios.post('/api/auth/register', formData);
      localStorage.setItem('token', response.data.token);
      localStorage.setItem('user', JSON.stringify(response.data.data));
      window.location.href = '/dashboard';
    } catch (err) {
      setError(err.response?.data?.message || "Erreur lors de l'inscription");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <BasculeTheme flottant />
      <div className="login-box inscription-box">
        <div className="login-marque">
          <LogoIcone taille={72} titre="Anneessens & Co" />
          <div className="login-nom">ANNEESSENS</div>
          <div className="login-sous">&amp; Co · Solutions solaires</div>
        </div>

        <h2 className="login-titre">Créer un compte client</h2>
        <p className="inscription-intro">Pour demander un devis et retrouver vos factures.</p>

        {error && <div className="error-message">{error}</div>}

        <div className="segments" role="radiogroup" aria-label="Type de client">
          <button type="button" role="radio" aria-checked={!pro} className={!pro ? 'actif' : ''} onClick={() => choisirType('particulier')}>
            Particulier
          </button>
          <button type="button" role="radio" aria-checked={pro} className={pro ? 'actif' : ''} onClick={() => choisirType('professionnel')}>
            Entreprise
          </button>
        </div>

        <form onSubmit={handleSubmit} className="inscription-form">
          <div className="grille-2">
            <div className="form-group">
              <label htmlFor="nom">{pro ? 'Nom de la société *' : 'Nom *'}</label>
              <input id="nom" type="text" name="nom" value={formData.nom} onChange={handleChange} required autoComplete={pro ? 'organization' : 'family-name'} />
            </div>
            <div className="form-group">
              <label htmlFor="prenom">{pro ? 'Personne de contact' : 'Prénom *'}</label>
              <input id="prenom" type="text" name="prenom" value={formData.prenom} onChange={handleChange} required={!pro} autoComplete="given-name" />
            </div>
          </div>

          {pro && (
            <div className="form-group">
              <label htmlFor="numero_tva">Numéro de TVA</label>
              <input id="numero_tva" type="text" name="numero_tva" value={formData.numero_tva} onChange={handleChange} placeholder="BE0123456789" required={pro} />
              <small className="aide">Nécessaire pour recevoir vos factures par le réseau PEPPOL.</small>
            </div>
          )}

          <div className="grille-2">
            <div className="form-group">
              <label htmlFor="email">E-mail *</label>
              <input id="email" type="email" name="email" value={formData.email} onChange={handleChange} required autoComplete="email" />
            </div>
            <div className="form-group">
              <label htmlFor="telephone">Téléphone *</label>
              <input id="telephone" type="tel" name="telephone" value={formData.telephone} onChange={handleChange} required placeholder="+32 …" autoComplete="tel" />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="mot_de_passe">Mot de passe *</label>
            <input id="mot_de_passe" type="password" name="mot_de_passe" value={formData.mot_de_passe} onChange={handleChange} required minLength="6" autoComplete="new-password" />
            <small className="aide">6 caractères minimum.</small>
          </div>

          <div className="form-group">
            <label htmlFor="adresse">Adresse *</label>
            <input id="adresse" type="text" name="adresse" value={formData.adresse} onChange={handleChange} required placeholder="Rue et numéro" autoComplete="street-address" />
          </div>
          <div className="grille-2 cp-ville">
            <div className="form-group">
              <label htmlFor="code_postal">Code postal *</label>
              <input id="code_postal" type="text" name="code_postal" value={formData.code_postal} onChange={handleChange} required inputMode="numeric" autoComplete="postal-code" />
            </div>
            <div className="form-group">
              <label htmlFor="ville">Ville *</label>
              <input id="ville" type="text" name="ville" value={formData.ville} onChange={handleChange} required autoComplete="address-level2" />
            </div>
          </div>

          <button type="submit" disabled={loading}>{loading ? 'Création…' : 'Créer mon compte'}</button>
        </form>

        <p className="register-link">Déjà un compte ? <a href="/login">Se connecter</a></p>
      </div>
    </div>
  );
};

export default Register;
