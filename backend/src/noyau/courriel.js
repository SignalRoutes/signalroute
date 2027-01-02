const nodemailer = require('nodemailer');

let transport;

// Sans SMTP_URL, le message s'affiche dans la console : pratique en développement, interdit en production.
exports.envoyer = async ({ destinataire, sujet, texte }) => {
  if (process.env.NODE_ENV === 'test') return; // jamais d'envoi réel pendant les tests
  if (!process.env.SMTP_URL) {
    if (process.env.NODE_ENV === 'production') throw new Error('SMTP_URL manquante : courriel non envoyé');
    console.info(`[courriel non envoyé] À : ${destinataire}\nSujet : ${sujet}\n${texte}`);
    return;
  }
  transport ??= nodemailer.createTransport(process.env.SMTP_URL);
  await transport.sendMail({ from: process.env.COURRIEL_EXPEDITEUR, to: destinataire, subject: sujet, text: texte });
};
