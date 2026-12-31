const { ErreurApi } = require('./erreurs');

function valider(schema, donnees) {
  const resultat = schema.safeParse(donnees ?? {});
  if (!resultat.success) {
    const details = resultat.error.issues.map((i) => ({ champ: i.path.join('.'), message: i.message }));
    throw new ErreurApi(422, 'DONNEES_INVALIDES', 'Données invalides', details);
  }
  return resultat.data;
}

module.exports = valider;
