const express = require('express');
const router = express.Router();
const { connecte } = require('../permissions/autoriser');

// Notifications : chaque utilisateur connecté voit les siennes.
router.get('/', connecte, async (req, res) => {
  res.json({ success: true, data: [], message: 'Notifications endpoint' });
});

module.exports = router;
