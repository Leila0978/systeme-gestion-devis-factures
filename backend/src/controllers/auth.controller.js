const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { Utilisateur, Client } = require('../models');
const { creerJeton } = require('../permissions/jeton');
const { droitsDuRole } = require('../permissions/matrice');
const { tvaBelgeValide } = require('../peppol/identifiants');

// Jeton : durée réglée par JWT_EXPIRES_IN dans .env (8 h par défaut, au lieu de 30 jours)
const generateToken = (id) => creerJeton(id);

exports.register = async (req, res) => {
  try {
    // « role » est volontairement ignoré : l'inscription publique crée TOUJOURS un client (B.1.1).
    // Les comptes internes (admin, comptable, super-admin) sont créés par le super-admin.
    const { nom, prenom, email, mot_de_passe, telephone, adresse, ville, code_postal, numero_tva, type_client } = req.body;
    // Même règle que l'écran Clients : une entreprise doit avoir un numéro de TVA valide
    if (type_client === 'professionnel') {
      const t = String(numero_tva || '').replace(/[\s.\-]/g, '').toUpperCase();
      if (!t) return res.status(422).json({ success: false, message: 'Un client professionnel doit avoir un numéro de TVA.' });
      if (t.startsWith('BE') && !tvaBelgeValide(t)) return res.status(422).json({ success: false, message: 'Numéro de TVA belge invalide (format attendu : BE0123456749).' });
    }
    const existingUser = await Utilisateur.findOne({ where: { email } });
    
    if (existingUser) {
      return res.status(422).json({ success: false, message: 'Cet email est déjà utilisé' });
    }
    // Fiche déjà créée par l'admin : le compte y est relié, pour que le client puisse accepter son devis.
    // (En production, il faudrait d'abord vérifier l'adresse e-mail.)
    const fiche = await Client.findOne({ where: { email } });

    const utilisateur = await Utilisateur.create({
      nom,
      prenom,
      email,
      mot_de_passe: mot_de_passe,
      telephone,
      role: 'client'
    });

    let client = fiche;
    if (fiche) {
      await fiche.update({ id_utilisateur: utilisateur.id_utilisateur });
    } else {
      client = await Client.create({
        nom,
        prenom,
        email,
        telephone,
        adresse,
        ville,
        code_postal,
        numero_tva,
        type_client: type_client || 'particulier',
        id_utilisateur: utilisateur.id_utilisateur
      });
    }

    const token = generateToken(utilisateur.id_utilisateur);

    res.status(201).json({
      success: true,
      token,
      data: {
        id_utilisateur: utilisateur.id_utilisateur,
        id_client: client?.id_client,
        nom: utilisateur.nom,
        prenom: utilisateur.prenom,
        email: utilisateur.email,
        role: utilisateur.role,
        droits: droitsDuRole(utilisateur.role)
      }
    });
  } catch (error) {
    console.error('Erreur register:', error);
    res.status(500).json({ success: false, message: 'Erreur lors de l\'inscription', error: error.message });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, mot_de_passe } = req.body;
    

    const utilisateur = await Utilisateur.findOne({ where: { email } });
    if (!utilisateur) {
      return res.status(401).json({ success: false, message: 'Email ou mot de passe incorrect' });
    }
    

    const isMatch = await bcrypt.compare(mot_de_passe, utilisateur.mot_de_passe);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Email ou mot de passe incorrect' });
    }
    if (utilisateur.actif === false) {
      return res.status(401).json({ success: false, message: 'Compte désactivé' });
    }

    const client = await Client.findOne({ where: { [Op.or]: [{ id_utilisateur: utilisateur.id_utilisateur }, { email }] } });

    const token = generateToken(utilisateur.id_utilisateur);

    res.json({
      success: true,
      token,
      data: {
        id_utilisateur: utilisateur.id_utilisateur,
        id_client: client?.id_client,
        nom: utilisateur.nom,
        prenom: utilisateur.prenom,
        email: utilisateur.email,
        role: utilisateur.role,
        droits: droitsDuRole(utilisateur.role)
      }
    });
  } catch (error) {
    console.error('Erreur login:', error);
    res.status(500).json({ success: false, message: 'Erreur lors de la connexion', error: error.message });
  }
};

exports.getMe = async (req, res) => {
  try {
    const utilisateur = await Utilisateur.findByPk(req.user.id_utilisateur);
    const client = await Client.findOne({ where: { email: utilisateur.email } });
    
    res.json({
      success: true,
      data: {
        ...utilisateur.toJSON(),
        id_client: client?.id_client
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = exports;
