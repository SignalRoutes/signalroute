require('dotenv').config();
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/noyau/db');

const suffixe = Date.now();
const comptes = {};
let idCategorie;
let idSignalement;

const ligne = async (sql, valeurs) => (await db.query(sql, valeurs)).rows[0];
const appel = (methode, chemin, nom) => {
  const jeton = jwt.sign({}, process.env.JWT_SECRET, { subject: String(comptes[nom]), expiresIn: '5m' });
  return request(app)[methode](`/api${chemin}`).set('Authorization', `Bearer ${jeton}`);
};
const notifier = async (nom, message, canal = 'application') => (await ligne(
  `INSERT INTO notification (id_utilisateur, id_signalement, message, canal) VALUES ($1, $2, $3, $4) RETURNING id_notification AS id`,
  [comptes[nom], idSignalement, message, canal],
)).id;

beforeAll(async () => {
  for (const [nom, role] of [['auteur', 'citoyen'], ['autre', 'citoyen'], ['agent', 'agent']]) {
    comptes[nom] = (await ligne(
      `INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id_utilisateur AS id`,
      [nom, `notif-${nom}${suffixe}@exemple.cm`, role],
    )).id;
  }
  idCategorie = (await ligne('INSERT INTO categorie (nom) VALUES ($1) RETURNING id_categorie AS id', [`notif${suffixe}`])).id;
  idSignalement = (await ligne(
    `INSERT INTO signalement (id_utilisateur, id_categorie, position) VALUES ($1, $2, 'POINT(11.5 3.86)') RETURNING id_signalement AS id`,
    [comptes.auteur, idCategorie],
  )).id;
});

beforeEach(() => db.query('DELETE FROM notification WHERE id_signalement = $1', [idSignalement]));

afterAll(async () => {
  // Ne supprime que les données créées par ce fichier
  for (const table of ['notification', 'historique_statut', 'signalement']) {
    await db.query(`DELETE FROM ${table} WHERE id_signalement = $1`, [idSignalement]);
  }
  await db.query('DELETE FROM categorie WHERE id_categorie = $1', [idCategorie]);
  await db.query('DELETE FROM journal_action WHERE id_utilisateur = ANY($1)', [Object.values(comptes)]);
  await db.query('DELETE FROM utilisateur WHERE id_utilisateur = ANY($1)', [Object.values(comptes)]);
  await db.end();
});

test('F-28 : la validation par un agent est visible par l\'auteur, et par lui seul', async () => {
  expect((await appel('patch', `/signalements/${idSignalement}/validation`, 'agent').send({ decision: 'valider' })).status).toBe(200);
  const { status, body } = await appel('get', '/notifications', 'auteur');
  expect(status).toBe(200);
  expect(body.nonLues).toBe(1);
  expect(body.notifications[0]).toMatchObject({
    idSignalement, lu: false, message: `Votre signalement n°${idSignalement} a été validé.`,
  });
  expect(Math.abs(Date.now() - new Date(body.notifications[0].dateEnvoi))).toBeLessThan(60000);
  expect((await appel('get', '/notifications', 'autre')).body).toMatchObject({ nonLues: 0, notifications: [] });
});

test('marquer comme lue : disparaît des non lues, reste dans l\'historique', async () => {
  const premiere = await notifier('auteur', 'premiere');
  const seconde = await notifier('auteur', 'seconde');
  expect((await appel('patch', `/notifications/${premiere}`, 'auteur')).body).toEqual({ id: premiere, lu: true });
  const nonLues = (await appel('get', '/notifications', 'auteur')).body;
  expect(nonLues.nonLues).toBe(1);
  expect(nonLues.notifications.map((n) => n.id)).toEqual([seconde]);
  const toutes = (await appel('get', '/notifications?toutes=true', 'auteur')).body;
  expect(toutes.notifications.map((n) => n.id)).toEqual([seconde, premiere]);
});

test('sécurité : impossible de marquer la notification d\'autrui', async () => {
  const id = await notifier('auteur', 'privee');
  expect((await appel('patch', `/notifications/${id}`, 'autre')).status).toBe(404);
  expect((await appel('get', '/notifications', 'auteur')).body.nonLues).toBe(1);
  expect((await request(app).get('/api/notifications')).status).toBe(401);
});

test('les envois par email ne s\'affichent pas dans l\'application', async () => {
  await notifier('auteur', 'courrier', 'email');
  expect((await appel('get', '/notifications?toutes=true', 'auteur')).body).toMatchObject({ nonLues: 0, notifications: [] });
});

test('paramètres invalides', async () => {
  expect((await appel('get', '/notifications?limite=1000', 'auteur')).status).toBe(422);
  expect((await appel('patch', '/notifications/abc', 'auteur')).status).toBe(422);
});
