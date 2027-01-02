require('dotenv').config();
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/noyau/db');
const { enTransaction } = require('../src/modules/moderation/transaction');
const { changerStatut, transitionAutorisee } = require('../src/modules/moderation/statuts');

const suffixe = Date.now();
const ids = {};
let idCategorie;

const creerCompte = async (role) => {
  const { rows } = await db.query(
    `INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role) VALUES ($1, $2, 'x', $1) RETURNING id_utilisateur`,
    [role, `${role}${suffixe}@exemple.cm`],
  );
  return rows[0].id_utilisateur;
};
const creerSignalement = async (statut = 'Nouveau') => {
  const { rows } = await db.query(
    `INSERT INTO signalement (id_utilisateur, id_categorie, position, statut)
     VALUES ($1, $2, 'POINT(11.5 3.86)', $3) RETURNING id_signalement`,
    [ids.citoyen, idCategorie, statut],
  );
  return rows[0].id_signalement;
};
const examiner = (id, corps, role = 'agent') => {
  const jeton = jwt.sign({}, process.env.JWT_SECRET, { subject: String(ids[role]), expiresIn: '5m' });
  return request(app).patch(`/api/signalements/${id}/validation`).set('Authorization', `Bearer ${jeton}`).send(corps);
};
const etat = async (id) => {
  const lire = async (sql) => (await db.query(sql, [id])).rows;
  return {
    statut: (await lire('SELECT statut FROM signalement WHERE id_signalement = $1'))[0].statut,
    historique: await lire('SELECT id_utilisateur, ancien_statut, nouveau_statut, motif FROM historique_statut WHERE id_signalement = $1'),
    notifications: await lire('SELECT id_utilisateur, message FROM notification WHERE id_signalement = $1'),
  };
};

beforeAll(async () => {
  for (const role of ['citoyen', 'agent', 'administrateur']) ids[role] = await creerCompte(role);
  const { rows } = await db.query('INSERT INTO categorie (nom) VALUES ($1) RETURNING id_categorie', [`test${suffixe}`]);
  idCategorie = rows[0].id_categorie;
});

afterAll(async () => {
  // Ne supprime que les données créées par ce fichier
  for (const table of ['notification', 'historique_statut']) {
    await db.query(
      `DELETE FROM ${table} WHERE id_signalement IN (SELECT id_signalement FROM signalement WHERE id_categorie = $1)`,
      [idCategorie],
    );
  }
  await db.query('DELETE FROM signalement WHERE id_categorie = $1', [idCategorie]);
  await db.query('DELETE FROM categorie WHERE id_categorie = $1', [idCategorie]);
  await db.query('DELETE FROM journal_action WHERE id_utilisateur = ANY($1)', [Object.values(ids)]);
  await db.query('DELETE FROM utilisateur WHERE id_utilisateur = ANY($1)', [Object.values(ids)]);
  await db.end();
});

test('RG-04, RG-07 : seules les transitions de la figure 1 sont autorisées', () => {
  const statuts = ['Nouveau', 'Valide', 'Rejete', 'Pris en charge', 'En cours', 'Resolu', 'Annule'];
  const autorisees = statuts.flatMap((a) => statuts.filter((n) => transitionAutorisee(a, n)).map((n) => `${a} > ${n}`));
  expect(autorisees).toEqual([
    'Nouveau > Valide', 'Nouveau > Rejete', 'Valide > Pris en charge', 'Pris en charge > En cours', 'En cours > Resolu',
  ]);
});

test('valider : statut, gravité, historique et notification', async () => {
  const id = await creerSignalement();
  const res = await examiner(id, { decision: 'valider', gravite: 'urgente' });
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ id, statut: 'Valide', gravite: 'urgente' });
  expect(await etat(id)).toEqual({
    statut: 'Valide',
    historique: [{ id_utilisateur: ids.agent, ancien_statut: 'Nouveau', nouveau_statut: 'Valide', motif: null }],
    notifications: [{ id_utilisateur: ids.citoyen, message: `Votre signalement n°${id} a été validé.` }],
  });
});

test('rejeter : le citoyen reçoit le motif, même de longueur maximale (RG-03)', async () => {
  const id = await creerSignalement();
  const motif = 'é'.repeat(200);
  expect((await examiner(id, { decision: 'rejeter', motif }, 'administrateur')).status).toBe(200);
  const { statut, historique, notifications } = await etat(id);
  expect(statut).toBe('Rejete');
  expect(historique[0].motif).toBe(motif);
  expect(notifications[0].message).toContain(motif);
});

test.each([
  ['sans motif', { decision: 'rejeter' }],
  ['avec un motif vide', { decision: 'rejeter', motif: '   ' }],
  ['avec un motif trop long', { decision: 'rejeter', motif: 'a'.repeat(201) }],
  ['avec une décision inconnue', { decision: 'autre' }],
  ['avec une gravité inconnue', { decision: 'valider', gravite: 'extreme' }],
])('refuse une demande %s, sans rien modifier', async (_, corps) => {
  const id = await creerSignalement();
  expect((await examiner(id, corps)).status).toBe(422);
  expect(await etat(id)).toEqual({ statut: 'Nouveau', historique: [], notifications: [] });
});

test.each(['Valide', 'Rejete', 'En cours', 'Resolu', 'Annule'])('refuse de valider un signalement « %s »', async (statut) => {
  const id = await creerSignalement(statut);
  expect((await examiner(id, { decision: 'valider' })).status).toBe(409);
  expect((await etat(id)).statut).toBe(statut);
});

test('droits : refuse un citoyen et un visiteur', async () => {
  const id = await creerSignalement();
  expect((await examiner(id, { decision: 'valider' }, 'citoyen')).status).toBe(403);
  expect((await request(app).patch(`/api/signalements/${id}/validation`).send({ decision: 'valider' })).status).toBe(401);
  expect((await etat(id)).statut).toBe('Nouveau');
});

test('signalement inexistant ou identifiant invalide', async () => {
  expect((await examiner(2147483647, { decision: 'valider' })).status).toBe(404);
  expect((await examiner('abc', { decision: 'valider' })).status).toBe(422);
});

test('deux agents en même temps : un seul réussit', async () => {
  const id = await creerSignalement();
  const reponses = await Promise.all([
    examiner(id, { decision: 'valider' }),
    examiner(id, { decision: 'rejeter', motif: 'Hors champ' }, 'administrateur'),
  ]);
  expect(reponses.map((r) => r.status).sort()).toEqual([200, 409]);
  const { historique, notifications } = await etat(id);
  expect([historique.length, notifications.length]).toEqual([1, 1]);
});

test('transaction : si la notification échoue, rien n\'est enregistré', async () => {
  const id = await creerSignalement();
  // 290 caractères tiennent dans l'historique (300), mais pas dans la notification avec sa phrase
  await expect(enTransaction((client) => changerStatut(client, {
    idSignalement: id, nouveauStatut: 'Rejete', idAuteur: ids.agent, motif: 'a'.repeat(290),
  }))).rejects.toMatchObject({ code: '22001' });
  expect(await etat(id)).toEqual({ statut: 'Nouveau', historique: [], notifications: [] });
});
