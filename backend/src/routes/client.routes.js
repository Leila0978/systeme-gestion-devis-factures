const express = require('express');
const router = express.Router();
const { Client } = require('../models');
const { autoriser } = require('../permissions/autoriser');
const { CHAMPS_CLIENT_POUR_COMPTABLE } = require('../permissions/matrice');
const { filtreClient, refusAutreClient } = require('../permissions/proprietaire');
const { tvaBelgeValide } = require('../peppol/identifiants');

// Règle métier : un client professionnel doit avoir un numéro de TVA.
// Pour un numéro belge, on vérifie aussi le format et la clé de contrôle.
function erreurTvaClient(type, tva) {
  if (type !== 'professionnel') return null;
  const t = String(tva || '').replace(/[\s.\-]/g, '').toUpperCase();
  if (!t) return 'Un client professionnel doit avoir un numéro de TVA.';
  if (t.startsWith('BE') && !tvaBelgeValide(t)) return 'Numéro de TVA belge invalide (format attendu : BE0123456749).';
  return null;
}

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
        const erreur = erreurTvaClient(req.body.type_client, req.body.numero_tva);
    if (erreur) return res.status(422).json({ success: false, message: erreur });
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
        const erreur = erreurTvaClient(donnees.type_client ?? client.type_client, donnees.numero_tva ?? client.numero_tva);
    if (erreur) return res.status(422).json({ success: false, message: erreur });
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
