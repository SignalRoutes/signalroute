require('dotenv').config();
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/noyau/db');

const compte = { nom: 'Test Auth', email: `test${Date.now()}@exemple.cm`, motDePasse: 'motdepasse123' };
let jeton;

afterAll(async () => {
  await db.query('DELETE FROM utilisateur WHERE email = $1', [compte.email]);
  await db.end();
});

test('inscription : crée un citoyen, même si un autre rôle est demandé', async () => {
  const res = await request(app).post('/api/auth/inscription').send({ ...compte, role: 'administrateur' });
  expect(res.status).toBe(201);
  expect(res.body.role).toBe('citoyen');
});

test('inscription : refuse une adresse déjà utilisée', async () => {
  const res = await request(app).post('/api/auth/inscription').send(compte);
  expect(res.status).toBe(409);
});

test('inscription : refuse des données invalides', async () => {
  const res = await request(app).post('/api/auth/inscription').send({ email: 'x' });
  expect(res.status).toBe(422);
});

test('connexion : refuse un mauvais mot de passe', async () => {
  const res = await request(app).post('/api/auth/connexion').send({ email: compte.email, motDePasse: 'faux' });
  expect(res.status).toBe(401);
});

test('connexion puis profil', async () => {
  const connexion = await request(app).post('/api/auth/connexion').send(compte);
  expect(connexion.status).toBe(200);
  jeton = connexion.body.jeton;
  const res = await request(app).get('/api/profil').set('Authorization', `Bearer ${jeton}`);
  expect(res.status).toBe(200);
  expect(res.body.email).toBe(compte.email);
});

test('un compte suspendu perd l\'accès (RG-12)', async () => {
  await db.query("UPDATE utilisateur SET statut_compte = 'suspendu' WHERE email = $1", [compte.email]);
  const res = await request(app).get('/api/profil').set('Authorization', `Bearer ${jeton}`);
  expect(res.status).toBe(401);
});
