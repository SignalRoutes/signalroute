require('dotenv').config({ quiet: true });
const t = require('./outils')('part');

beforeAll(async () => {
  for (const nom of ['citoyen', 'voisin', 'passant']) await t.creerCompte(nom, 'citoyen');
  await t.creerCompte('agent', 'agent');
  await t.creerCategorie();
});
afterEach(() => t.viderSignalements());
afterAll(() => t.terminer());

const confirmer = (id, nom) => t.appel('post', `/signalements/${id}/confirmations`, nom);

test('F-15, RG-06 : une confirmation par personne', async () => {
  const id = await t.creerSignalement();
  expect((await confirmer(id, 'voisin')).body).toEqual({ id, nbConfirmations: 1 });
  expect((await confirmer(id, 'voisin')).body.code).toBe('DEJA_CONFIRME');
  expect((await confirmer(id, 'agent')).body.nbConfirmations).toBe(2);
  expect((await confirmer(id, 'citoyen')).body.code).toBe('PROPRE_SIGNALEMENT');
  expect((await confirmer(id, null)).status).toBe(401);
  expect((await confirmer(2147483647, 'voisin')).status).toBe(404);
  expect((await confirmer(await t.creerSignalement({ statut: 'Resolu' }), 'voisin')).status).toBe(409);
  expect((await t.appel('get', `/signalements/${id}`, 'voisin')).body).toMatchObject({ dejaConfirme: true, nbConfirmations: 2 });
});

test('RG-06 : double clic et confirmations simultanées', async () => {
  const id = await t.creerSignalement();
  const statuts = (await Promise.all([confirmer(id, 'voisin'), confirmer(id, 'voisin'), confirmer(id, 'passant')])).map((r) => r.status).sort();
  expect(statuts).toEqual([201, 201, 409]);
  expect((await t.ligne('SELECT nb_confirmations AS n FROM signalement WHERE id_signalement = $1', [id])).n).toBe(2);
});

test('F-22, RG-10 : commentaires internes invisibles aux citoyens, même à l\'auteur', async () => {
  const id = await t.creerSignalement();
  const ecrire = (corps, nom) => t.appel('post', `/signalements/${id}/commentaires`, nom).send(corps);
  const lire = async (nom) => (await t.appel('get', `/signalements/${id}/commentaires`, nom)).body;
  expect((await ecrire({ texte: 'Dangereux la nuit' }, 'voisin')).status).toBe(201);
  expect((await ecrire({ texte: 'Budget à vérifier', visibilite: 'interne' }, 'agent')).status).toBe(201);
  expect((await ecrire({ texte: 'Essai', visibilite: 'interne' }, 'voisin')).status).toBe(403);
  expect((await ecrire({ texte: '  ' }, 'voisin')).status).toBe(422);
  expect((await ecrire({ texte: 'Bonjour' }, null)).status).toBe(401);
  for (const nom of [null, 'citoyen', 'voisin']) {
    const { total, commentaires } = await lire(nom);
    expect(total).toBe(1);
    expect(commentaires[0]).toMatchObject({ texte: 'Dangereux la nuit', auteur: null, roleAuteur: 'citoyen', estAuteur: nom === 'voisin' });
  }
  const internes = await lire('agent');
  expect(internes.total).toBe(2);
  expect(internes.commentaires[1]).toMatchObject({ visibilite: 'interne', auteur: 'agent' });
});

test('commentaires d\'un signalement rejeté : invisibles au public', async () => {
  const id = await t.creerSignalement({ statut: 'Rejete' });
  expect((await t.appel('get', `/signalements/${id}/commentaires`)).status).toBe(404);
  expect((await t.appel('post', `/signalements/${id}/commentaires`, 'voisin').send({ texte: 'Bonjour' })).status).toBe(404);
  expect((await t.appel('get', `/signalements/${id}/commentaires`, 'citoyen')).status).toBe(200);
});
