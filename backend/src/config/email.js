const nodemailer = require('nodemailer');

// Identifiants lus dans backend/.env (EMAIL_USER, EMAIL_PASSWORD) :
// ils ne sont jamais écrits dans le code ni envoyés sur GitHub.
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD
  },
  // Délais courts : si le serveur e-mail est injoignable (ex. hébergeur qui bloque le SMTP),
  // on abandonne vite au lieu de bloquer pendant 2 minutes
  connectionTimeout: 8000,
  greetingTimeout: 8000,
  socketTimeout: 15000
});

module.exports = transporter;
