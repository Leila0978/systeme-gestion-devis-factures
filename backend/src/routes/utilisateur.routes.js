const express = require('express');
const router = express.Router();
const { Utilisateur } = require('../models');
const { autoriser } = require('../permissions/autoriser');

// Liste des comptes : super-admin et admin (lecture). Création et changement de rôle : /api/permissions/comptes
router.get('/', autoriser('utilisateurs', 'L'), async (req, res) => {
  try {
    const utilisateurs = await Utilisateur.findAll({
      attributes: ['id_utilisateur', 'nom', 'prenom', 'email', 'telephone', 'role', 'actif', 'date_creation']
    });
    res.json({ success: true, data: utilisateurs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
