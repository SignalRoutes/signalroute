// Journal des actions (F-37, NF-12). `client` : connexion de la transaction en cours,
// pour qu'une action ne soit jamais enregistrée sans sa trace.
exports.journaliser = (client, { idUtilisateur, action, objet, details }) => client.query(
  'INSERT INTO journal_action (id_utilisateur, action, objet, details) VALUES ($1, $2, $3, $4)',
  [idUtilisateur, action, objet ?? null, details ?? null],
);
