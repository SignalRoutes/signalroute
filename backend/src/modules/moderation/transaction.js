const db = require('../../noyau/db');

// Exécute `operation(client)` dans une transaction : tout est enregistré, ou rien.
async function enTransaction(operation) {
  const client = await db.connect();
  let erreurAnnulation;
  try {
    await client.query('BEGIN');
    const resultat = await operation(client);
    await client.query('COMMIT');
    return resultat;
  } catch (err) {
    await client.query('ROLLBACK').catch((e) => { erreurAnnulation = e; });
    throw err;
  } finally {
    // Une connexion dont l'annulation a échoué est détruite, pas remise dans le pool
    client.release(erreurAnnulation);
  }
}

module.exports = { enTransaction };
