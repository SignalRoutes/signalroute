exports.fixerGravite = (client, id, gravite) =>
  client.query('UPDATE signalement SET gravite = $1 WHERE id_signalement = $2', [gravite, id]);

exports.resume = async (client, id) => {
  const { rows } = await client.query(
    'SELECT id_signalement AS id, statut, gravite FROM signalement WHERE id_signalement = $1',
    [id],
  );
  return rows[0];
};
