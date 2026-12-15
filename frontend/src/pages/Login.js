import React, { useState } from 'react';
import axios from 'axios';
import '../styles/Login.css';
import LogoIcone from '../components/LogoIcone';
import BasculeTheme from '../components/BasculeTheme';

const Login = () => {
  const [formData, setFormData] = useState({ email: '', mot_de_passe: '' });
  const [error, setError] = useState('');
  // Message laissé par la session (ex. « Votre session a expiré : reconnectez-vous. »)
  const [info] = useState(() => {
    const m = sessionStorage.getItem('messageConnexion');
    sessionStorage.removeItem('messageConnexion');
    return m || '';
  });
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await axios.post('/api/auth/login', formData);
      localStorage.setItem('token', response.data.token);
      localStorage.setItem('user', JSON.stringify(response.data.data));
      window.location.href = '/dashboard';
    } catch (err) {
      setError(err.response?.data?.message || 'Email ou mot de passe incorrect');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <BasculeTheme flottant />
      <div className="login-box">
        <div className="login-marque">
          <LogoIcone taille={96} titre="Anneessens & Co" />
          <div className="login-nom">ANNEESSENS</div>
          <div className="login-sous">&amp; Co · Solutions solaires</div>
        </div>

        <h2 className="login-titre">Connexion</h2>
        
        {info && <div className="error-message info">{info}</div>}
        {error && <div className="error-message">{error}</div>}
        
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Email</label>
            <input type="email" name="email" value={formData.email} onChange={handleChange} required placeholder="votre@email.com" />
          </div>

          <div className="form-group">
            <label>Mot de passe</label>
            <input type="password" name="mot_de_passe" value={formData.mot_de_passe} onChange={handleChange} required placeholder="••••••••" />
          </div>
          
          <button type="submit" disabled={loading}>
            {loading ? 'Connexion...' : 'Se connecter'}
          </button>
        </form>
        
        <p className="register-link">
          Pas encore de compte ? <a href="/register">S'inscrire</a>
        </p>
      </div>
    </div>
  );
};

export default Login;
