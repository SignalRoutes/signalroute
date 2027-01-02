// Changement de statut d'un signalement, partagé par les modules du rôle 5.
const { ErreurApi } = require('../../noyau/erreurs');
const { journaliser } = require('../referentiels/journal');

// Transitions de la figure 1 (RG-04). L'annulation par l'auteur relève du rôle 4.
// « Pris en charge » n'est accessible que depuis « Valide » (RG-07).
const TRANSITIONS = {
  Nouveau: ['Valide', 'Rejete'],
  Valide: ['Pris en charge'],
  'Pris en charge': ['En cours'],
  'En cours': ['Resolu'],
};

const MESSAGES = {
  Valide: 'a été validé.',
  Rejete: 'a été rejeté.',
  'Pris en charge': 'a été pris en charge.',
  'En cours': 'est en cours de réparation.',
  Resolu: 'est résolu.',
};

const transitionAutorisee = (ancien, nouveau) => (TRANSITIONS[ancien] ?? []).includes(nouveau);

// À appeler dans une transaction : `client` écrit ensemble le statut,
// l'historique (RG-09) et la notification du citoyen (F-28).
async function changerStatut(client, { idSignalement, nouveauStatut, idAuteur, motif }) {
  if (nouveauStatut === 'Rejete' && !motif?.trim()) {
    throw new ErreurApi(422, 'MOTIF_OBLIGATOIRE', 'Le motif du rejet est obligatoire'); // RG-03
  }

  // FOR UPDATE : deux agents ne peuvent pas traiter le même signalement en même temps
  const { rows } = await client.query(
    'SELECT id_utilisateur, statut FROM signalement WHERE id_signalement = $1 FOR UPDATE',
    [idSignalement],
  );
  const signalement = rows[0];
  if (!signalement) throw new ErreurApi(404, 'SIGNALEMENT_INTROUVABLE', 'Signalement introuvable');
  if (!transitionAutorisee(signalement.statut, nouveauStatut)) {
    throw new ErreurApi(409, 'TRANSITION_INTERDITE',
      `Passage de « ${signalement.statut} » à « ${nouveauStatut} » interdit`);
  }

  await client.query('UPDATE signalement SET statut = $1 WHERE id_signalement = $2', [nouveauStatut, idSignalement]);
  await client.query(
    `INSERT INTO historique_statut (id_signalement, id_utilisateur, ancien_statut, nouveau_statut, motif)
     VALUES ($1, $2, $3, $4, $5)`,
    [idSignalement, idAuteur, signalement.statut, nouveauStatut, motif ?? null],
  );
  const message = `Votre signalement n°${idSignalement} ${MESSAGES[nouveauStatut]}${motif ? ` Motif : ${motif}` : ''}`;
  await client.query(
    'INSERT INTO notification (id_utilisateur, id_signalement, message) VALUES ($1, $2, $3)',
    [signalement.id_utilisateur, idSignalement, message],
  );
  await journaliser(client, {
    idUtilisateur: idAuteur, action: `Statut : ${nouveauStatut}`, objet: `Signalement ${idSignalement}`, details: motif,
  });
}

module.exports = { changerStatut, transitionAutorisee };
