require('dotenv').config({ quiet: true });
const t = require('./aide')('trait');

const lire = (id) => t.ligne(
  'SELECT statut, nb_confirmations AS n, id_signalement_principal AS principal FROM signalement WHERE id_signalement = $1', [id]);
const confirmer = async (id, ...noms) => {
  for (const nom of noms) await t.db.query('INSERT INTO confirmation (id_utilisateur, id_signalement) VALUES ($1, $2)', [t.comptes[nom], id]);
  await t.db.query('UPDATE signalement SET nb_confirmations = $2 WHERE id_signalement = $1', [id, noms.length]);
};
const fusionner = (id, doublons, nom = 'agent') => t.appel('post', `/signalements/${id}/fusion`, nom).send({ doublons });
const tableau = (requete = '') => t.appel('get', `/moderation/signalements?categorie=${t.idCategorie}${requete}`, 'agent');

beforeAll(async () => {
  for (const nom of ['citoyen', 'voisin', 'passant']) await t.creerCompte(nom, 'citoyen');
  await t.creerCompte('agent', 'agent');
  await t.creerCategorie();
});
afterEach(async () => {
  for (const table of ['notification', 'historique_statut', 'confirmation']) {
    await t.db.query(`DELETE FROM ${table} WHERE id_signalement IN (SELECT id_signalement FROM signalement WHERE id_categorie = $1)`, [t.idCategorie]);
  }
  await t.db.query('DELETE FROM signalement WHERE id_categorie = $1', [t.idCategorie]);
});
afterAll(async () => { await t.nettoyer(); await t.db.end(); });

test('F-18 : fusion, confirmations reportées sans compter deux fois la même personne', async () => {
  const principal = await t.creerSignalement({ statut: 'Valide' });
  const [a, b] = [await t.creerSignalement({ auteur: 'voisin' }), await t.creerSignalement({ auteur: 'voisin' })];
  await confirmer(principal, 'voisin');
  await confirmer(a, 'voisin', 'passant', 'citoyen'); // voisin a déjà confirmé, citoyen est l'auteur du principal
  await confirmer(b, 'passant');
  const res = await fusionner(principal, [a, b]);
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ id: principal, statut: 'Valide', nbConfirmations: 2, doublons: [a, b] });
  for (const id of [a, b]) expect(await lire(id)).toMatchObject({ statut: 'Rejete', principal });
  const { message } = await t.ligne('SELECT message FROM notification WHERE id_signalement = $1', [a]);
  expect(message).toContain(`Doublon du signalement n°${principal}`);
});

test('F-18 : les doublons déjà rattachés suivent vers le nouveau principal', async () => {
  const [x, y, z] = [await t.creerSignalement(), await t.creerSignalement(), await t.creerSignalement()];
  await fusionner(y, [x]);
  await fusionner(z, [y]);
  expect((await lire(x)).principal).toBe(z);
});

test('F-18 : refus, sans rien modifier', async () => {
  const [principal, nouveau] = [await t.creerSignalement(), await t.creerSignalement()];
  const [valide, resolu] = [await t.creerSignalement({ statut: 'Valide' }), await t.creerSignalement({ statut: 'Resolu' })];
  expect((await fusionner(principal, [nouveau, valide])).status).toBe(409); // tout est annulé
  expect((await fusionner(resolu, [nouveau])).status).toBe(409);
  expect((await fusionner(principal, [nouveau, 2147483647])).status).toBe(404);
  for (const doublons of [[principal], [], [nouveau, nouveau]]) expect((await fusionner(principal, doublons)).status).toBe(422);
  expect((await fusionner(principal, [nouveau], 'citoyen')).status).toBe(403);
  expect(await lire(nouveau)).toEqual({ statut: 'Nouveau', n: 0, principal: null });
});

test('F-18 : deux fusions croisées simultanées, une seule réussit', async () => {
  const [a, b] = [await t.creerSignalement(), await t.creerSignalement()];
  const statuts = (await Promise.all([fusionner(a, [b]), fusionner(b, [a])])).map((r) => r.status).sort();
  expect(statuts).toEqual([200, 409]);
});

test('F-19, F-20 : gravité, fréquentation et score de priorité', async () => {
  const id = await t.creerSignalement();
  const fixer = (corps, cible = id, nom = 'agent') => t.appel('patch', `/signalements/${cible}/priorite`, nom).send(corps);
  expect((await fixer({ gravite: 'urgente', frequentation: 3 })).body).toEqual({ id, gravite: 'urgente', frequentation: 3, priorite: 45 });
  expect((await fixer({ gravite: 'faible' })).body).toMatchObject({ frequentation: 3, priorite: 25 });
  for (const corps of [{}, { frequentation: 4 }, { gravite: 'autre' }]) expect((await fixer(corps)).status).toBe(422);
  expect((await fixer({ gravite: 'faible' }, id, 'citoyen')).status).toBe(403);
  expect((await fixer({ gravite: 'faible' }, 2147483647)).status).toBe(404);
  expect((await fixer({ gravite: 'faible' }, await t.creerSignalement({ statut: 'Rejete' }))).status).toBe(409);
});

test('F-16 : tableau de bord trié, filtré, paginé, avec doublons à moins de 50 m (RG-05)', async () => {
  const faible = await t.creerSignalement({ gravite: 'faible' });
  const proche = await t.creerSignalement({ gravite: 'urgente', lon: 11.5003 }); // environ 33 m
  const loin = await t.creerSignalement({ lon: 11.51 });
  const resolu = await t.creerSignalement({ statut: 'Resolu', gravite: 'faible', lon: 11.5001 });
  const { body } = await tableau();
  expect(body.total).toBe(4);
  expect(body.signalements.map((s) => s.id)).toEqual([proche, loin, faible, resolu]);
  const doublons = Object.fromEntries(body.signalements.map((s) => [s.id, s.doublonsPotentiels]));
  expect(doublons).toEqual({ [faible]: [proche], [proche]: [faible], [loin]: [], [resolu]: [] });
  expect(body.signalements[1]).toMatchObject({ longitude: 11.51, latitude: 3.86, statut: 'Nouveau' });
  expect((await tableau('&statut=Resolu')).body.signalements.map((s) => s.id)).toEqual([resolu]);
  expect((await tableau('&limite=1&page=2')).body.signalements.map((s) => s.id)).toEqual([loin]);
  expect((await tableau('&au=2000-01-01')).body.total).toBe(0);
  expect((await tableau('&tri=inconnu')).status).toBe(422);
  expect((await t.appel('get', '/moderation/signalements', 'citoyen')).status).toBe(403);
});

test('F-23 : message à l\'auteur, même de longueur maximale', async () => {
  const id = await t.creerSignalement();
  const ecrire = (message, nom = 'agent') => t.appel('post', `/signalements/${id}/messages`, nom).send({ message });
  const texte = 'é'.repeat(240);
  expect((await ecrire(texte)).status).toBe(201);
  const recues = (await t.appel('get', '/notifications', 'citoyen')).body.notifications;
  expect(recues).toHaveLength(1);
  expect(recues[0].message).toContain(texte);
  expect((await lire(id)).statut).toBe('Nouveau');
  for (const message of ['', 'a'.repeat(241)]) expect((await ecrire(message)).status).toBe(422);
  expect((await ecrire('Bonjour', 'voisin')).status).toBe(403);
});
