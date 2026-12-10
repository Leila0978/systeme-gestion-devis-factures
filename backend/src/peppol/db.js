'use strict';
/**
 * Pool PostgreSQL du module PEPPOL (paquet `pg`, déjà dans les dépendances du backend).
 * Mêmes paramètres que Sequelize (config/database.js) : variables DB_* du fichier .env.
 * Le module utilise ses propres requêtes SQL paramétrées pour la transaction courte
 * de l'envoi en deux temps et pour reconnaître l'erreur 23505 de l'index anti-doublon.
 */
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'omc_db',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
  max: 5,
});

module.exports = pool;
