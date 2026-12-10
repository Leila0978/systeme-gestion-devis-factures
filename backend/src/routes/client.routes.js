const express = require('express');
const router = express.Router();
const { Client } = require('../models');
const { autoriser } = require('../permissions/autoriser');
const { CHAMPS_CLIENT_POUR_COMPTABLE } = require('../permissions/matrice');
const { filtreClient, refusAutreClient } = require('../permissions/proprietaire');

// Le comptable voit les clients avec des champs limités (pas de téléphone, e-mail ni notes).
const attributsPour = (role) => (role === 'comptable' ? CHAMPS_CLIENT_POUR_COMPTABLE : undefined);

// GET - Lister les clients (client : seulement sa fiche)
router.get('/', autoriser('clients', 'L'), async (req, res) => {
  try {
    const idClient = await filtreClient(req.user, 'clients');
    const where = idClient === null ? {} : { id_client: idClient };
    const clients = await Client.findAll({ where, attributes: attributsPour(req.user.role) });
    res.json({ success: true, data: clients });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET - Récupérer un client par ID
router.get('/:id', autoriser('clients', 'L'), async (req, res) => {
  try {
    const idClient = await filtreClient(req.user, 'clients');
    if (idClient !== null && Number(req.params.id) !== idClient) return refusAutreClient(res);
    const client = await Client.findByPk(req.params.id, { attributes: attributsPour(req.user.role) });
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client non trouvé' });
    }
    res.json({ success: true, data: client });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST - Créer un client (super-admin, admin)
router.post('/', autoriser('clients', 'C'), async (req, res) => {
  try {
    const client = await Client.create(req.body);
    res.status(201).json({ success: true, data: client });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// PUT - Modifier un client (super-admin, admin ; le client : son profil uniquement)
router.put('/:id', autoriser('clients', 'M'), async (req, res) => {
  try {
    const idClient = await filtreClient(req.user, 'clients');
    if (idClient !== null && Number(req.params.id) !== idClient) return refusAutreClient(res);
    const client = await Client.findByPk(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client non trouvé' });
    }
    const donnees = { ...req.body };
    delete donnees.id_client;
    delete donnees.id_utilisateur;
    await client.update(donnees);
    res.json({ success: true, data: client });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE - Supprimer un client (super-admin, admin ; le client : son propre compte)
router.delete('/:id', autoriser('clients', 'M'), async (req, res) => {
  try {
    const idClient = await filtreClient(req.user, 'clients');
    if (idClient !== null && Number(req.params.id) !== idClient) return refusAutreClient(res);
    const client = await Client.findByPk(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client non trouvé' });
    }
    await client.destroy();
    res.json({ success: true, message: 'Compte supprimé avec succès' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
