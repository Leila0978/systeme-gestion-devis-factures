require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const { testConnection } = require('./config/database');

// Routes
const authRoutes = require('./routes/auth.routes');
const clientRoutes = require('./routes/client.routes');
const devisRoutes = require('./routes/devis.routes');
const factureRoutes = require('./routes/facture.routes');
const paiementRoutes = require('./routes/paiement.routes');
const prestationRoutes = require('./routes/prestation.routes');
const notificationRoutes = require('./routes/notification.routes');
const utilisateurRoutes = require('./routes/utilisateur.routes');
const peppolRoutes = require('./routes/peppol.routes');
const consultationsRoutes = require('./routes/consultations.routes');
const tvaRoutes = require('./routes/tva.routes');
const permissionsRoutes = require('./permissions/routes'); // Étape 3 — partie B.1


const app = express();
const PORT = process.env.PORT || 5000;

// ============================================
// MIDDLEWARES
// ============================================
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: '*',
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// ============================================
// SERVIR LE FRONTEND
// ============================================
app.use(express.static(path.join(__dirname, '../../frontend/build')));

// ============================================
// ROUTES API
// ============================================
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'API OMC fonctionnelle' });
});

app.use('/api/auth', authRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/devis', devisRoutes);
app.use('/api/factures', factureRoutes);
app.use('/api/paiements', paiementRoutes);
app.use('/api/prestations', prestationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/utilisateurs', utilisateurRoutes);
app.use('/api/peppol', peppolRoutes);
// Module comptable : routes montées seulement si MODULE_COMPTABLE n'est pas à 0
if (require('./modules/comptabilite').actif()) {
  app.use('/api/achats', require('./routes/achats.routes'));
  app.use('/api/ecritures', require('./routes/ecritures.routes'));
  app.use('/api/comptabilite', consultationsRoutes);
  app.use('/api/tva', tvaRoutes);
}
app.use('/api/permissions', permissionsRoutes);


// ============================================
// GESTION DES ERREURS
// ============================================
app.use((err, req, res, next) => {
  console.error('Erreur:', err);
  const statusCode = err.statusCode || 500;
  const message = err.message || 'Erreur interne du serveur';
  res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// ============================================
// FRONTEND - Toutes les autres routes
// ============================================
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../../frontend/build', 'index.html'));
});

// ============================================
// DÉMARRAGE DU SERVEUR
// ============================================
const startServer = async () => {
  try {
    await testConnection();
    // Version en ligne : pas de second terminal pour le simulateur PEPPOL → on le lance dans le même
    // processus (port interne 4000) quand PEPPOL_SIMU_INTEGRE=1
    if (process.env.PEPPOL_SIMU_INTEGRE === '1') {
      const { demarrerPlateforme } = require('./peppol/plateforme-simulee');
      const port = Number(process.env.PEPPOL_SIMU_PORT || 4000);
      const p = await demarrerPlateforme({ port, cle: process.env.PEPPOL_API_KEY || 'cle-de-test', hote: '127.0.0.1' });
      process.env.PEPPOL_API_URL = process.env.PEPPOL_API_URL || p.url;
      process.env.PEPPOL_API_KEY = process.env.PEPPOL_API_KEY || 'cle-de-test';
      console.log(`Plateforme PEPPOL simulée intégrée : ${p.url}`);
    }
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`
╔════════════════════════════════════════╗
║   🚀 Serveur OMC démarré              ║
║   📡 Port: ${PORT}                        ║
║   🌍 Environnement: ${process.env.NODE_ENV || 'development'}      ║
║   📊 API: http://localhost:${PORT}/api    ║
║   🔗 PEPPOL: Activé                    ║
╚════════════════════════════════════════╝
      `);
      // Archivage : les factures émises pas encore archivées (données de démo…) le sont tout de suite,
      // pour que l'archive garde leur état d'émission avant toute modification
      if (process.env.NODE_ENV !== 'test') {
        require('./utils/archivage').archiverManquantes()
          .then((n) => { if (n) console.log(`🗄️  ${n} facture(s) archivée(s)`); })
          .catch((e) => console.error('Archivage au démarrage :', e.message));
      }
    });
  } catch (error) {
    console.error('❌ Erreur au démarrage:', error);
    process.exit(1);
  }
};

if (require.main === module) startServer();

module.exports = app;
