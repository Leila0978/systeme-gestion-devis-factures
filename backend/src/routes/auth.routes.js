const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { connecte } = require('../permissions/autoriser');

// Routes publiques (l'inscription publique crée TOUJOURS un compte client)
router.post('/register', authController.register);
router.post('/login', authController.login);

// Routes protégées
router.get('/me', connecte, authController.getMe);

module.exports = router;
