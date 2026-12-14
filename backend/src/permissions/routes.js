/**
 * Routes de la partie B.1 — montées sur /api/permissions
 *   GET   /moi                    : mon rôle et mes droits (l'écran construit ses menus avec)
 *   GET   /comptes                : liste des comptes (super-admin, admin en lecture)
 *   POST  /comptes                : créer un compte avec un rôle (super-admin)
 *   PATCH /comptes/:id/role       : changer le rôle d'un compte (super-admin)
 *   GET   /audit                  : journal d'audit (super-admin)
 */
const express = require('express');
const router = express.Router();
const { sequelize } = require('../config/database');
const Utilisateur = require('../models/Utilisateur');
const { autoriser, connecte } = require('./autoriser');
const { ROLES_INTERNES, LIBELLES_ROLES, droitsDuRole } = require('./matrice');
const { enregistrerAudit, lireAudit } = require('./audit');

const CHAMPS_COMPTE = ['id_utilisateur', 'nom', 'prenom', 'email', 'role', 'actif', 'date_creation'];

// Mon rôle et mes droits (tout utilisateur connecté)
router.get('/moi', connecte, (req, res) => {
  res.json({
    success: true,
    data: {
      id_utilisateur: req.user.id_utilisateur,
      role: req.user.role,
      libelle_role: LIBELLES_ROLES[req.user.role] || req.user.role,
      droits: droitsDuRole(req.user.role)
    }
  });
});

// Liste des comptes
router.get('/comptes', autoriser('utilisateurs', 'L'), async (req, res) => {
  try {
    const comptes = await Utilisateur.findAll({ attributes: CHAMPS_COMPTE, order: [['id_utilisateur', 'ASC']] });
    res.json({ success: true, data: comptes, roles_attribuables: ROLES_INTERNES });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// Créer un compte avec un rôle (B.1.1)
router.post('/comptes', autoriser('utilisateurs', 'C'), async (req, res) => {
  const { nom, prenom, email, mot_de_passe, role } = req.body || {};
  if (!nom || !prenom || !email || !mot_de_passe || !role) {
    return res.status(400).json({ success: false, message: 'Prénom, nom, e-mail, mot de passe et rôle sont obligatoires.' });
  }
  if (!ROLES_INTERNES.includes(role)) {
    return res.status(400).json({ success: false, message: `Rôle inconnu : « ${role} ». Rôles possibles : ${ROLES_INTERNES.join(', ')}.` });
  }
  if (String(mot_de_passe).length < 8) {
    return res.status(400).json({ success: false, message: 'Le mot de passe doit contenir au moins 8 caractères.' });
  }
  try {
    if (await Utilisateur.findOne({ where: { email } })) {
      return res.status(422).json({ success: false, message: 'Cet e-mail est déjà utilisé.' });
    }
    const compte = await sequelize.transaction(async (t) => {
      const u = await Utilisateur.create({ nom, prenom, email, mot_de_passe, role, actif: true }, { transaction: t });
      await enregistrerAudit({
        idUtilisateur: req.user.id_utilisateur, action: 'creation_compte', entite: 'utilisateur',
        idEntite: u.id_utilisateur, ancienne: null, nouvelle: role
      }, t);
      return u;
    });
    const data = {};
    CHAMPS_COMPTE.forEach((c) => { data[c] = compte[c]; });
    res.status(201).json({ success: true, message: 'Compte créé.', data });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// Changer le rôle d'un compte (B.1.1)
router.patch('/comptes/:id/role', autoriser('utilisateurs', 'M'), async (req, res) => {
  const { role } = req.body || {};
  if (!ROLES_INTERNES.includes(role)) {
    return res.status(400).json({ success: false, message: `Rôle inconnu : « ${role} ». Rôles possibles : ${ROLES_INTERNES.join(', ')}.` });
  }
  const id = Number(req.params.id);
  if (id === req.user.id_utilisateur) {
    return res.status(422).json({ success: false, message: 'Vous ne pouvez pas changer votre propre rôle.' });
  }
  try {
    const compte = await Utilisateur.findByPk(id);
    if (!compte) return res.status(404).json({ success: false, message: 'Compte introuvable.' });
    if (compte.role === 'client') {
      return res.status(422).json({ success: false, message: "Un compte client reste client : il est lié à une fiche client." });
    }
    if (compte.role === role) return res.json({ success: true, message: 'Rôle inchangé.', data: { id_utilisateur: id, role } });
    const ancien = compte.role;
    await sequelize.transaction(async (t) => {
      await compte.update({ role }, { transaction: t });
      await enregistrerAudit({
        idUtilisateur: req.user.id_utilisateur, action: 'changement_role', entite: 'utilisateur',
        idEntite: id, ancienne: ancien, nouvelle: role
      }, t);
    });
    res.json({ success: true, message: `Rôle changé : ${LIBELLES_ROLES[ancien]} → ${LIBELLES_ROLES[role]}.`, data: { id_utilisateur: id, ancien_role: ancien, role } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// Journal d'audit (super-admin uniquement)
router.get('/audit', autoriser('audit', 'L'), async (req, res) => {
  try {
    res.json({ success: true, data: await lireAudit() });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
