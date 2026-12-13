const nodemailer = require('nodemailer');

// Identifiants lus dans backend/.env (EMAIL_USER, EMAIL_PASSWORD) :
// ils ne sont jamais écrits dans le code ni envoyés sur GitHub.
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD
  }
});

module.exports = transporter;
