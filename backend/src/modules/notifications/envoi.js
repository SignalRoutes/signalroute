// Envoi des notifications : dans l'application (F-28) et par courriel (F-29).
const db = require('../../noyau/db');
const courriel = require('../../noyau/courriel');

// Courriel : seulement à une adresse vérifiée (F-01) dont le titulaire n'a pas refusé les envois (F-04)
const DESTINATAIRE = `u.statut_compte = 'actif' AND u.email_verifie AND u.notif_email`;

// À appeler dans la transaction qui crée l'événement. Le courriel n'est pas encore envoyé :
// sa ligne (canal « email ») attend l'appel à expedier, après validation de la transaction.
exports.notifier = async (client, { idUtilisateur, idSignalement, message }) => {
  const { rows } = await client.query(
    `INSERT INTO notification (id_utilisateur, id_signalement, message) VALUES ($1, $2, $3)
     RETURNING id_notification AS id, message`,
    [idUtilisateur, idSignalement, message],
  );
  await client.query(
    `INSERT INTO notification (id_utilisateur, id_signalement, message, canal)
     SELECT u.id_utilisateur, $2, $3, 'email' FROM utilisateur u WHERE u.id_utilisateur = $1 AND ${DESTINATAIRE}`,
    [idUtilisateur, idSignalement, message],
  );
  return rows[0];
};

// Pour le canal « email », lu = TRUE signifie « envoyé ». La réservation par UPDATE évite un double envoi.
// Un envoi échoué redevient disponible : il repart au prochain événement du signalement, pendant 24 heures.
async function envoyerEnAttente(idsSignalements) {
  const { rows } = await db.query(
    `UPDATE notification n SET lu = TRUE FROM utilisateur u
     WHERE u.id_utilisateur = n.id_utilisateur AND n.id_signalement = ANY($1) AND n.canal = 'email' AND NOT n.lu
       AND n.date_envoi > now() - interval '24 hours' AND ${DESTINATAIRE}
     RETURNING n.id_notification AS id, n.id_signalement AS "idSignalement", n.message, u.email`,
    [idsSignalements],
  );
  for (const { id, idSignalement, message, email } of rows.sort((a, b) => a.id - b.id)) {
    try {
      await courriel.envoyer({
        destinataire: email,
        sujet: `Votre signalement n°${idSignalement}`,
        texte: `${message}\n\nPour ne plus recevoir ces courriels, modifiez vos préférences dans votre profil SignalRoute.`,
      });
    } catch (err) {
      console.error(`Courriel ${id} non envoyé :`, err.message);
      await db.query('UPDATE notification SET lu = FALSE WHERE id_notification = $1', [id]);
    }
  }
}

// À appeler après la transaction, sans attendre : une panne de messagerie ne bloque ni n'annule l'action
exports.expedier = (...idsSignalements) => envoyerEnAttente(idsSignalements)
  .catch((err) => console.error('Envoi des courriels impossible :', err.message));
