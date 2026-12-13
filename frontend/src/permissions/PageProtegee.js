/**
 * Page protégée : pas connecté → connexion ; pas le droit → « Accès refusé ».
 * (Le serveur refuse de toute façon : ceci évite seulement d'afficher une page vide.)
 */
import React from 'react';
import { Navigate } from 'react-router-dom';
import { estConnecte, peut } from './droits';
import AccesRefuse from './AccesRefuse';

const PageProtegee = ({ ressource, action = 'L', children }) => {
  if (!estConnecte()) return <Navigate to="/login" replace />;
  if (ressource && !peut(ressource, action)) return <AccesRefuse />;
  return children;
};

export default PageProtegee;
