const { Sequelize } = require('sequelize');
require('dotenv').config();

// Configuration de la connexion PostgreSQL
// - En local : DB_HOST, DB_NAME, DB_USER… (backend/.env)
// - En ligne (Render + Neon) : DATABASE_URL=postgresql://…?sslmode=require (connexion chiffrée SSL)
const options = {
  dialect: 'postgres',
  logging: process.env.NODE_ENV === 'development' ? console.log : false,
  pool: {
    max: 5,
    min: 0,
    acquire: 30000,
    idle: 10000
  },
  define: {
    timestamps: false,
    freezeTableName: true
  }
};

// sslmode/channel_binding de l'adresse Neon retirés : le SSL est réglé par dialectOptions ci-dessous
const adresseEnLigne = () => {
  const u = new URL(process.env.DATABASE_URL);
  u.searchParams.delete('sslmode');
  u.searchParams.delete('channel_binding');
  return u.toString();
};

const sequelize = process.env.DATABASE_URL
  ? new Sequelize(adresseEnLigne(), {
      ...options,
      dialectOptions: { ssl: { require: true, rejectUnauthorized: false } }
    })
  : new Sequelize({
      ...options,
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 5432,
      database: process.env.DB_NAME || 'omc_db',
      username: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || ''
    });

// Fonction pour tester la connexion
const testConnection = async () => {
  try {
    await sequelize.authenticate();
    console.log('✅ Connexion à PostgreSQL réussie');
    return true;
  } catch (error) {
    console.error('❌ Erreur de connexion à PostgreSQL:', error.message);
    throw error;
  }
};

module.exports = {
  sequelize,
  testConnection
};
