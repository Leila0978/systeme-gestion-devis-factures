import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import Devis from './pages/Devis';
import Factures from './pages/Factures';
import Produits from './pages/Produits';
import Clients from './pages/Clients';
import Collaborateurs from './pages/Collaborateurs';
import EtatTVA from './pages/EtatTVA';
import Comptabilite from './pages/Comptabilite';
import Achats from './pages/Achats';
import Ecritures from './pages/Ecritures';
// Étape 3 — partie B.1 : rôles et matrice des permissions
import PageProtegee from './permissions/PageProtegee';
import ComptesRoles from './permissions/ComptesRoles';
import AccesRefuse from './permissions/AccesRefuse';
import Coquille from './components/Coquille';
import { installerSession, rafraichirDroits } from './permissions/session';

installerSession();

function App() {
  // Le rôle est relu sur le serveur au chargement (il a pu changer depuis la connexion).
  useEffect(() => { rafraichirDroits(); }, []);

  return (
    <Router>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        {/* Pages connectées : menu commun (Coquille) */}
        <Route element={<Coquille />}>
          <Route path="/dashboard" element={<PageProtegee><Dashboard /></PageProtegee>} />
          <Route path="/devis" element={<PageProtegee ressource="devis"><Devis /></PageProtegee>} />
          <Route path="/factures" element={<PageProtegee ressource="factures"><Factures /></PageProtegee>} />
          <Route path="/produits" element={<PageProtegee ressource="produits"><Produits /></PageProtegee>} />
          <Route path="/clients" element={<PageProtegee ressource="clients"><Clients /></PageProtegee>} />
          <Route path="/collaborateurs" element={<PageProtegee ressource="utilisateurs"><Collaborateurs /></PageProtegee>} />
          <Route path="/ecritures" element={<PageProtegee ressource="ecritures"><Ecritures /></PageProtegee>} />
          <Route path="/achats" element={<PageProtegee ressource="achats"><Achats /></PageProtegee>} />
          <Route path="/comptabilite" element={<PageProtegee ressource="etats"><Comptabilite /></PageProtegee>} />
          <Route path="/tva" element={<PageProtegee ressource="etats"><EtatTVA /></PageProtegee>} />
          <Route path="/comptes" element={<PageProtegee ressource="utilisateurs"><ComptesRoles /></PageProtegee>} />
        </Route>
        <Route path="/acces-refuse" element={<AccesRefuse />} />
      </Routes>
    </Router>
  );
}

export default App;
