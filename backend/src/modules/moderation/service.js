const { enTransaction } = require('./transaction');
const { changerStatut } = require('./statuts');
const depot = require('./depot');

exports.examiner = (idSignalement, { decision, motif, gravite }, idAuteur) =>
  enTransaction(async (client) => {
    const nouveauStatut = decision === 'valider' ? 'Valide' : 'Rejete';
    await changerStatut(client, { idSignalement, nouveauStatut, idAuteur, motif });
    if (gravite) await depot.fixerGravite(client, idSignalement, gravite);
    return depot.resume(client, idSignalement);
  });
