const express = require('express');
const router = express.Router();
const { autoriser } = require('../permissions/autoriser');

router.get('/', autoriser('factures', 'L'), async (req, res) => {
  res.json({ success: true, data: [], message: 'Paiements endpoint' });
});

module.exports = router;
