/**
 * Session : ajoute le jeton à chaque appel et gère le 401.
 * Jeton expiré, absent ou falsifié → retour à la connexion avec un message clair.
 */
import axios from 'axios';
import { deconnecter } from './droits';

let installe = false;

export const installerSession = () => {
  if (installe) return;
  installe = true;

  axios.interceptors.request.use((config) => {
    const jeton = localStorage.getItem('token');
    if (jeton && !config.headers.Authorization) config.headers.Authorization = `Bearer ${jeton}`;
    return config;
  });

  axios.interceptors.response.use(
    (reponse) => reponse,
    (erreur) => {
      const r = erreur.response;
      const appelConnexion = r && r.config && /\/api\/auth\/(login|register)/.test(r.config.url || '');
      if (r && r.status === 401 && !appelConnexion) {
        deconnecter(r.data && r.data.code === 'JETON_EXPIRE'
          ? 'Votre session a expiré : reconnectez-vous.'
          : 'Veuillez vous reconnecter.');
      }
      return Promise.reject(erreur);
    }
  );
};

// Relit le rôle et les droits sur le serveur (le rôle a pu changer depuis la connexion).
export const rafraichirDroits = async () => {
  if (!localStorage.getItem('token')) return null;
  try {
    const r = await axios.get('/api/permissions/moi');
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const misAJour = { ...user, role: r.data.data.role, droits: r.data.data.droits };
    localStorage.setItem('user', JSON.stringify(misAJour));
    return misAJour;
  } catch (e) {
    return null;
  }
};
