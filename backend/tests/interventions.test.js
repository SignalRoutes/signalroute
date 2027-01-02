require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/noyau/db');

const suffixe = Date.now();
const comptes = {};
const equipes = {};
let idCategorie;
let dates;
let dossierPhotos;

const ligne = async (sql, valeurs) => (await db.query(sql, valeurs)).rows[0];
const creerCompte = async (nom, role, idEquipe = null) => {
  const { id } = await ligne(
    `INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role, id_equipe)
     VALUES ($1, $2, 'x', $3, $4) RETURNING id_utilisateur AS id`,
    [nom, `inter-${nom}${suffixe}@exemple.cm`, role, idEquipe],
  );
  comptes[nom] = id;
};
const creerSignalement = async (statut = 'Valide') => (await ligne(
  `INSERT INTO signalement (id_utilisateur, id_categorie, position, statut)
   VALUES ($1, $2, 'POINT(11.5 3.86)', $3) RETURNING id_signalement AS id`,
  [comptes.citoyen, idCategorie, statut],
)).id;
const appel = (methode, chemin, nom) => {
  const jeton = jwt.sign({}, process.env.JWT_SECRET, { subject: String(comptes[nom]), expiresIn: '5m' });
  return request(app)[methode](`/api${chemin}`).set('Authorization', `Bearer ${jeton}`);
};
const assigner = (idSignalement, options = {}, nom = 'bureau') => appel('post', '/interventions', nom)
  .send({ idSignalement, idEquipe: equipes.a, datePrevue: dates.demain, ...options });
const statutIntervention = (id, corps, nom = 'agentA') => appel('patch', `/interventions/${id}/statut`, nom).send(corps);
let JPEG;
let PNG;
const revenir = (id, statut, nom = 'admin', motif = 'Erreur de saisie') =>
  appel('patch', `/signalements/${id}/statut`, nom).send({ statut, motif });
const envoyerPhoto = (id, contenu = JPEG, nom = 'agentA', type = 'image/jpeg') =>
  appel('post', `/interventions/${id}/photos`, nom).set('Content-Type', type).send(contenu);
const fichiers = () => fs.readdirSync(dossierPhotos);
const statutSignalement = async (id) => (await ligne('SELECT statut FROM signalement WHERE id_signalement = $1', [id])).statut;

beforeAll(async () => {
  dossierPhotos = fs.mkdtempSync(path.join(os.tmpdir(), 'signalroute-'));
  process.env.DOSSIER_PHOTOS = dossierPhotos;
  const image = sharp({ create: { width: 40, height: 20, channels: 3, background: '#888888' } });
  // Comme une photo de téléphone : position GPS dans les données EXIF
  JPEG = await image.clone().withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '3/1 51/1 0/1' } }).jpeg().toBuffer();
  PNG = await image.clone().png().toBuffer();
  dates = await ligne(`SELECT (current_date - 1)::text AS hier, current_date::text AS jour,
    (current_date + 1)::text AS demain, (current_date + 2)::text AS apres`);
  for (const nom of ['a', 'b']) {
    equipes[nom] = (await ligne('INSERT INTO equipe (nom) VALUES ($1) RETURNING id_equipe AS id', [`${nom}${suffixe}`])).id;
  }
  idCategorie = (await ligne('INSERT INTO categorie (nom) VALUES ($1) RETURNING id_categorie AS id', [`inter${suffixe}`])).id;
  await creerCompte('citoyen', 'citoyen');
  await creerCompte('bureau', 'agent');
  await creerCompte('agentA', 'agent', equipes.a);
  await creerCompte('agentB', 'agent', equipes.b);
  await creerCompte('admin', 'administrateur');
});

afterAll(async () => {
  fs.rmSync(dossierPhotos, { recursive: true });
  // Ne supprime que les données créées par ce fichier
  for (const table of ['photo', 'notification', 'historique_statut', 'intervention']) {
    await db.query(
      `DELETE FROM ${table} WHERE id_signalement IN (SELECT id_signalement FROM signalement WHERE id_categorie = $1)`,
      [idCategorie],
    );
  }
  await db.query('DELETE FROM signalement WHERE id_categorie = $1', [idCategorie]);
  await db.query('DELETE FROM categorie WHERE id_categorie = $1', [idCategorie]);
  await db.query('DELETE FROM journal_action WHERE id_utilisateur = ANY($1)', [Object.values(comptes)]);
  await db.query('DELETE FROM utilisateur WHERE id_utilisateur = ANY($1)', [Object.values(comptes)]);
  await db.query('DELETE FROM equipe WHERE id_equipe = ANY($1)', [Object.values(equipes)]);
  await db.end();
});

test('cycle complet : assigner, démarrer, résoudre', async () => {
  const idSignalement = await creerSignalement();
  const creation = await assigner(idSignalement);
  expect(creation.status).toBe(201);
  expect(creation.body).toMatchObject({
    idSignalement, idEquipe: equipes.a, statut: 'Pris en charge', datePrevue: dates.demain, dateDebut: null, dateFin: null,
  });
  expect(await statutSignalement(idSignalement)).toBe('Pris en charge');

  const { id } = creation.body;
  const debut = await statutIntervention(id, { statut: 'En cours', remarques: 'Accès difficile' });
  expect(debut.status).toBe(200);
  expect(debut.body).toMatchObject({ statut: 'En cours', dateDebut: dates.jour });

  const sansPhoto = await statutIntervention(id, { statut: 'Resolu', dateFin: dates.jour });
  expect([sansPhoto.status, sansPhoto.body.code]).toEqual([422, 'PHOTO_OBLIGATOIRE']);
  expect(await statutSignalement(idSignalement)).toBe('En cours');
  const avant = fichiers().length;
  const photo = await envoyerPhoto(id);
  expect(photo.status).toBe(201);
  expect(photo.body.type).toBe('apres');
  expect(fichiers()).toHaveLength(avant + 1);
  const { chemin_fichier: fichier } = await ligne('SELECT chemin_fichier FROM photo WHERE id_photo = $1', [photo.body.id]);
  expect((await sharp(JPEG).metadata()).exif).toBeDefined();
  const enregistree = await sharp(fs.readFileSync(path.join(dossierPhotos, fichier))).metadata();
  expect(enregistree).toMatchObject({ format: 'jpeg', width: 40 });
  expect(enregistree.exif).toBeUndefined(); // position GPS supprimée

  const fin = await statutIntervention(id, { statut: 'Resolu', dateFin: dates.jour });
  expect(fin.status).toBe(200);
  expect(fin.body).toMatchObject({ statut: 'Resolu', dateFin: dates.jour, remarques: 'Accès difficile', photoApres: true });
  expect(await statutSignalement(idSignalement)).toBe('Resolu');

  const { rows } = await db.query(
    'SELECT nouveau_statut FROM historique_statut WHERE id_signalement = $1 ORDER BY id_historique', [idSignalement]);
  expect(rows.map((r) => r.nouveau_statut)).toEqual(['Pris en charge', 'En cours', 'Resolu']);
  const { n } = await ligne(
    'SELECT count(*)::int AS n FROM notification WHERE id_signalement = $1 AND id_utilisateur = $2', [idSignalement, comptes.citoyen]);
  expect(n).toBe(3);
});

test.each(['Nouveau', 'Rejete', 'Pris en charge', 'Resolu'])('RG-07 : refuse d\'assigner un signalement « %s »', async (statut) => {
  const id = await creerSignalement(statut);
  expect((await assigner(id)).status).toBe(409);
  expect(await statutSignalement(id)).toBe(statut);
});

test('assignation : équipe inconnue ou date invalide, le signalement reste « Valide »', async () => {
  const id = await creerSignalement();
  expect((await assigner(id, { idEquipe: 2147483647 })).status).toBe(404);
  expect((await assigner(id, { datePrevue: dates.hier })).status).toBe(422);
  expect((await assigner(id, { datePrevue: '2027-02-30' })).status).toBe(422);
  expect(await statutSignalement(id)).toBe('Valide');
});

test('droits : citoyen refusé, autre équipe refusée, administrateur accepté', async () => {
  const idSignalement = await creerSignalement();
  expect((await assigner(idSignalement, {}, 'citoyen')).status).toBe(403);
  const { id } = (await assigner(idSignalement)).body;
  expect((await statutIntervention(id, { statut: 'En cours' }, 'agentB')).status).toBe(403);
  expect((await statutIntervention(id, { statut: 'En cours' }, 'bureau')).status).toBe(403);
  expect(await statutSignalement(idSignalement)).toBe('Pris en charge');
  expect((await statutIntervention(id, { statut: 'En cours' }, 'admin')).status).toBe(200);
});

test('RG-08, RG-04 : date de fin obligatoire et cohérente, aucune étape sautée', async () => {
  const idSignalement = await creerSignalement();
  const { id } = (await assigner(idSignalement)).body;
  expect((await statutIntervention(id, { statut: 'Resolu', dateFin: dates.jour })).status).toBe(409);
  await statutIntervention(id, { statut: 'En cours' });
  await envoyerPhoto(id);
  expect((await statutIntervention(id, { statut: 'En cours' })).status).toBe(409);
  for (const dateFin of [undefined, dates.hier, dates.demain]) {
    expect((await statutIntervention(id, { statut: 'Resolu', dateFin })).status).toBe(422);
  }
  expect(await statutSignalement(idSignalement)).toBe('En cours');
  expect((await statutIntervention(2147483647, { statut: 'En cours' })).status).toBe(404);
});

test('mes missions : celles de l\'équipe, triées par date, filtrées et paginées', async () => {
  const tard = (await assigner(await creerSignalement(), { idEquipe: equipes.b, datePrevue: dates.apres })).body.id;
  const tot = (await assigner(await creerSignalement(), { idEquipe: equipes.b, datePrevue: dates.jour })).body.id;
  const liste = async (requete = '', nom = 'agentB') => (await appel('get', `/interventions${requete}`, nom)).body;

  const missions = await liste();
  expect(missions.interventions.map((i) => i.id)).toEqual([tot, tard]);
  expect(missions).toMatchObject({ page: 1, total: 2 });
  expect(missions.interventions[0]).toMatchObject({ categorie: `inter${suffixe}`, gravite: 'moyenne' });
  expect((await liste('?limite=1&page=2')).interventions.map((i) => i.id)).toEqual([tard]);
  expect((await liste('?statut=Resolu')).interventions).toEqual([]);
  expect((await liste(`?equipe=${equipes.b}`, 'bureau')).total).toBe(2);
  expect((await appel('get', '/interventions?statut=Autre', 'agentB')).status).toBe(422);
  expect((await appel('get', '/interventions', 'citoyen')).status).toBe(403);
});

test('photo après travaux : statut, droits, format, taille et nombre contrôlés', async () => {
  const { id } = (await assigner(await creerSignalement())).body;
  const avant = fichiers().length;
  expect((await envoyerPhoto(id)).status).toBe(409); // travaux pas commencés
  await statutIntervention(id, { statut: 'En cours' });
  expect((await envoyerPhoto(id, JPEG, 'agentB')).status).toBe(403);
  expect((await envoyerPhoto(id, JPEG, 'citoyen')).status).toBe(403);
  expect((await envoyerPhoto(id, Buffer.from('<script>'))).status).toBe(422); // faux JPEG
  expect((await envoyerPhoto(id, JPEG.subarray(0, 20))).status).toBe(422); // image tronquée
  expect((await envoyerPhoto(id, '{}', 'agentA', 'application/json')).status).toBe(422);
  expect((await envoyerPhoto(id, Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]))).status).toBe(413);
  expect((await envoyerPhoto(2147483647)).status).toBe(404);
  expect(fichiers()).toHaveLength(avant);

  expect((await envoyerPhoto(id, PNG, 'agentA', 'image/png')).status).toBe(201);
  expect((await envoyerPhoto(id)).status).toBe(201);
  expect((await envoyerPhoto(id)).status).toBe(201);
  expect((await envoyerPhoto(id)).status).toBe(409);
  expect(fichiers()).toHaveLength(avant + 3);
});

test('replanifier (UC-04, A3) et filtrer par période (F-27)', async () => {
  const { id } = (await assigner(await creerSignalement())).body;
  const replanifier = (corps, nom = 'agentA') => appel('patch', `/interventions/${id}`, nom).send(corps);
  const corps = { datePrevue: dates.apres, remarques: 'Matériel manquant' };
  expect((await replanifier(corps)).body).toMatchObject({ ...corps, statut: 'Pris en charge' });
  expect((await replanifier(corps, 'agentB')).status).toBe(403);
  expect((await replanifier({ datePrevue: dates.apres })).status).toBe(422);
  expect((await replanifier({ ...corps, datePrevue: dates.hier })).status).toBe(422);
  const periode = async (du, au) => (await appel('get', `/interventions?du=${du}&au=${au}&limite=100`, 'agentA')).body.interventions.map((i) => i.id);
  expect(await periode(dates.apres, dates.apres)).toContain(id);
  expect(await periode(dates.hier, dates.demain)).not.toContain(id);
  await statutIntervention(id, { statut: 'En cours' });
  await envoyerPhoto(id);
  await statutIntervention(id, { statut: 'Resolu', dateFin: dates.jour });
  expect((await replanifier(corps)).status).toBe(409);
});

test('RG-04 : l\'administrateur revient en arrière, l\'intervention suit', async () => {
  const idSignalement = await creerSignalement();
  const { id } = (await assigner(idSignalement)).body;
  await statutIntervention(id, { statut: 'En cours' });
  await envoyerPhoto(id);
  await statutIntervention(id, { statut: 'Resolu', dateFin: dates.jour });
  const mission = async (requete = '') => (await appel('get', `/interventions?limite=100${requete}`, 'agentA')).body.interventions.find((i) => i.id === id);

  expect((await revenir(idSignalement, 'En cours')).body).toMatchObject({ id: idSignalement, statut: 'En cours' });
  expect(await mission()).toMatchObject({ statut: 'En cours', dateDebut: dates.jour, dateFin: null, photoApres: true });
  const { message } = await ligne('SELECT message FROM notification WHERE id_signalement = $1 ORDER BY id_notification DESC LIMIT 1', [idSignalement]);
  expect(message).toBe(`Votre signalement n°${idSignalement} a été remis au statut « En cours ». Motif : Erreur de saisie`);

  expect((await revenir(idSignalement, 'Pris en charge')).status).toBe(200);
  expect(await mission()).toMatchObject({ statut: 'Pris en charge', dateDebut: null, dateFin: null });
  // Travaux recommencés : l'ancienne photo ne suffit plus
  await statutIntervention(id, { statut: 'En cours' });
  expect((await statutIntervention(id, { statut: 'Resolu', dateFin: dates.jour })).body.code).toBe('PHOTO_OBLIGATOIRE');

  expect((await revenir(idSignalement, 'Valide', 'admin', 'é'.repeat(200))).status).toBe(200);
  expect(await mission()).toBeUndefined();
  expect((await mission('&statut=Annule')).statut).toBe('Annule');
  // Nouvelle assignation : l'intervention annulée n'agit plus sur le signalement
  expect((await assigner(idSignalement, { idEquipe: equipes.b })).status).toBe(201);
  expect((await statutIntervention(id, { statut: 'En cours' })).status).toBe(409);
  expect((await appel('patch', `/interventions/${id}`, 'agentA').send({ datePrevue: dates.demain, remarques: 'x' })).status).toBe(409);
  expect(await statutSignalement(idSignalement)).toBe('Pris en charge');
});

test('RG-04 : retour refusé sans motif, vers l\'avant, depuis un rejet, ou à un agent', async () => {
  const id = await creerSignalement('Valide');
  expect((await revenir(id, 'Nouveau', 'bureau')).status).toBe(403);
  expect((await revenir(id, 'Nouveau', 'admin', ' ')).status).toBe(422);
  for (const statut of ['Valide', 'En cours']) expect((await revenir(id, statut)).status).toBe(409);
  expect((await revenir(id, 'Resolu')).status).toBe(422);
  expect((await revenir(await creerSignalement('Rejete'), 'Nouveau')).status).toBe(409);
  expect((await revenir(2147483647, 'Nouveau')).status).toBe(404);
  expect(await statutSignalement(id)).toBe('Valide');
  expect((await revenir(id, 'Nouveau')).status).toBe(200);
});
