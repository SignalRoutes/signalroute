require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const t = require('./outils')('sig');

let photo;
const creer = (champs = {}, photos = [photo], nom = 'citoyen') => {
  const requete = t.appel('post', '/signalements', nom);
  const tous = { idCategorie: t.idCategorie, latitude: 3.86, longitude: 11.5, ...champs };
  for (const [cle, valeur] of Object.entries(tous)) if (valeur !== undefined) requete.field(cle, String(valeur));
  photos.forEach((p, i) => requete.attach('photos', p, `photo${i}.jpg`));
  return requete;
};
const historique = async (id) => (await t.db.query(
  'SELECT ancien_statut AS a, nouveau_statut AS n FROM historique_statut WHERE id_signalement = $1 ORDER BY id_historique', [id])).rows;
const nombre = async () => (await t.ligne('SELECT count(*)::int AS n FROM signalement WHERE id_categorie = $1', [t.idCategorie])).n;

beforeAll(async () => {
  photo = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#886644' } })
    .withExif({ IFD0: { Make: 'TelephoneTest' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '3/1 51/1 0/1' } }).jpeg().toBuffer();
  for (const nom of ['citoyen', 'voisin', 'bavard']) await t.creerCompte(nom, 'citoyen');
  await t.creerCompte('agent', 'agent');
  await t.creerCategorie();
});
afterEach(() => t.viderSignalements());
afterAll(() => t.terminer());

test('F-06, F-07 : création avec photo réduite et sans métadonnées EXIF', async () => {
  expect((await sharp(photo).metadata()).exif).toBeDefined(); // la photo de départ contient bien des métadonnées
  const avant = t.fichiers().length;
  const res = await creer({ description: 'Trou', gravite: 'urgente', adresse: 'Bastos' }, [photo, photo]);
  expect(res.status).toBe(201);
  expect(res.body).toEqual({ cree: true, id: expect.any(Number), statut: 'Nouveau' });
  expect(t.fichiers()).toHaveLength(avant + 2);
  expect(await historique(res.body.id)).toEqual([{ a: null, n: 'Nouveau' }]);

  const fiche = (await t.appel('get', `/signalements/${res.body.id}`)).body;
  expect(fiche).toMatchObject({ description: 'Trou', gravite: 'urgente', adresse: 'Bastos', latitude: 3.86, longitude: 11.5 });
  expect(fiche.photos).toHaveLength(2);
  const image = await t.appel('get', fiche.photos[0].url.replace('/api', ''));
  expect(image.status).toBe(200);
  expect(image.headers['content-type']).toBe('image/jpeg');
  expect(image.headers['cross-origin-resource-policy']).toBe('cross-origin');
  const infos = await sharp(image.body).metadata();
  expect(infos.width).toBe(1280);
  expect(infos.exif).toBeUndefined();
});

test('RG-01 : type, position et photo obligatoires, rien n\'est enregistré sinon', async () => {
  const avant = t.fichiers().length;
  for (const champs of [{ idCategorie: undefined }, { latitude: undefined }, { latitude: '' }, { longitude: 200 }, { idCategorie: 2147483647 }]) {
    expect((await creer(champs)).status).toBe(422);
  }
  expect((await creer({}, [])).body.code).toBe('PHOTO_OBLIGATOIRE');
  expect((await creer({}, [photo, photo, photo, photo])).status).toBe(422);
  expect((await creer({}, [Buffer.from('<script>')])).status).toBe(422);
  expect((await creer({}, [Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3])])).status).toBe(422); // en-tête JPEG, contenu faux
  expect((await creer({}, [Buffer.concat([photo, Buffer.alloc(5 * 1024 * 1024)])])).status).toBe(413);
  expect(await nombre()).toBe(0);
  expect(t.fichiers()).toHaveLength(avant);
});

test('F-05 : signalement anonyme, rattaché au compte invité et limité par adresse IP', async () => {
  const res = await creer({}, [photo], null);
  expect(res.status).toBe(201);
  const { email } = await t.ligne(
    'SELECT email FROM signalement JOIN utilisateur USING (id_utilisateur) WHERE id_signalement = $1', [res.body.id]);
  expect(email).toBe('invite@signalroute.invalid');
  for (let i = 0; i < 2; i += 1) expect((await creer({ maintenir: true }, [photo], null)).status).toBe(201);
  expect((await creer({ maintenir: true }, [photo], null)).status).toBe(429);
  expect((await creer({ maintenir: true })).status).toBe(201); // un citoyen connecté n'est pas bloqué
});

test('droits : un agent ne crée pas de signalement, un jeton invalide n\'est pas traité en anonyme', async () => {
  expect((await creer({}, [photo], 'agent')).status).toBe(403);
  expect((await creer({}, [photo], null).set('Authorization', 'Bearer faux')).status).toBe(401);
});

test('RG-05 : doublon proposé, puis maintenu par le citoyen', async () => {
  const existant = await t.creerSignalement({ auteur: 'voisin', lon: 11.5003 }); // environ 33 m
  await t.creerSignalement({ auteur: 'voisin', lon: 11.51 });
  await t.creerSignalement({ auteur: 'voisin', statut: 'Resolu' });
  const res = await creer();
  expect(res.status).toBe(200);
  expect(res.body.cree).toBe(false);
  expect(res.body.doublonsPotentiels.map((d) => d.id)).toEqual([existant]);
  expect(await nombre()).toBe(3);
  const proches = await t.appel('get', `/signalements/proches?idCategorie=${t.idCategorie}&latitude=3.86&longitude=11.5`, 'citoyen');
  expect(proches.body.map((d) => d.id)).toEqual([existant]);
  expect((await creer({ maintenir: true })).status).toBe(201);
});

test('anti-spam : 10 créations par heure, les essais refusés ne comptent pas', async () => {
  for (let i = 0; i < 3; i += 1) expect((await creer({}, [], 'bavard')).status).toBe(422);
  for (let i = 0; i < 10; i += 1) expect((await creer({ maintenir: true }, [photo], 'bavard')).status).toBe(201);
  expect((await creer({ maintenir: true }, [photo], 'bavard')).status).toBe(429);
});

test('F-10, RG-02 : modifier son signalement tant qu\'il est « Nouveau »', async () => {
  const id = await t.creerSignalement();
  const modifier = (corps, nom = 'citoyen', cible = id) => t.appel('put', `/signalements/${cible}`, nom).send(corps);
  const res = await modifier({ description: 'Corrigé', latitude: 3.9, longitude: 11.52 });
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ description: 'Corrigé', latitude: 3.9, longitude: 11.52, gravite: 'moyenne' });
  for (const corps of [{}, { latitude: 3.9 }, { gravite: 'autre' }, { idCategorie: 2147483647 }]) expect((await modifier(corps)).status).toBe(422);
  expect((await modifier({ description: 'x' }, 'voisin')).status).toBe(403);
  expect((await modifier({ description: 'x' }, 'citoyen', 2147483647)).status).toBe(404);
  expect((await modifier({ description: 'x' }, 'citoyen', await t.creerSignalement({ statut: 'Valide' }))).status).toBe(409);
});

test('F-10 : annuler, avec historique et notification', async () => {
  const id = await t.creerSignalement();
  expect((await t.appel('delete', `/signalements/${id}`, 'voisin')).status).toBe(403);
  expect((await t.appel('delete', `/signalements/${id}`, 'citoyen')).body).toEqual({ id, statut: 'Annule' });
  expect(await historique(id)).toEqual([{ a: 'Nouveau', n: 'Annule' }]);
  expect((await t.ligne('SELECT count(*)::int AS n FROM notification WHERE id_signalement = $1', [id])).n).toBe(1);
  expect((await t.appel('delete', `/signalements/${id}`, 'citoyen')).status).toBe(409);
});

test('F-11 : chacun ne voit que son historique', async () => {
  const mien = await t.creerSignalement({ statut: 'Rejete' });
  await t.creerSignalement({ auteur: 'voisin' });
  const { body } = await t.appel('get', '/moi/signalements', 'citoyen');
  expect(body.total).toBe(1);
  expect(body.signalements[0]).toMatchObject({ id: mien, statut: 'Rejete' });
  expect((await t.appel('get', '/moi/signalements?statut=Nouveau', 'citoyen')).body.total).toBe(0);
});

test('F-14, RG-11 : rejeté invisible au public, identité réservée au personnel', async () => {
  const id = await t.creerSignalement({ statut: 'Rejete' });
  await t.db.query(`INSERT INTO photo (id_signalement, chemin_fichier) VALUES ($1, 'absente.jpg')`, [id]);
  const { id: idPhoto } = await t.ligne('SELECT id_photo AS id FROM photo WHERE id_signalement = $1', [id]);
  for (const nom of [null, 'voisin']) {
    expect((await t.appel('get', `/signalements/${id}`, nom)).status).toBe(404);
    expect((await t.appel('get', `/photos/${idPhoto}`, nom)).body.code).toBe('PHOTO_INTROUVABLE');
  }
  expect((await t.appel('get', `/photos/${idPhoto}`, 'citoyen')).status).toBe(404); // visible, mais fichier perdu
  expect((await t.appel('get', `/signalements/${id}`, 'citoyen')).body).toMatchObject({ estAuteur: true, auteur: null });
  expect((await t.appel('get', `/signalements/${id}`, 'agent')).body).toMatchObject({ estAuteur: false, auteur: { nom: 'citoyen' } });
  const publique = await t.appel('get', `/signalements/${await t.creerSignalement()}`);
  expect(publique.body).toMatchObject({ estAuteur: false, dejaConfirme: false, auteur: null });
  expect(JSON.stringify(publique.body)).not.toContain('exemple.cm');
});

test('F-12, F-13 : carte publique en GeoJSON, avec filtres et emprise', async () => {
  const bastos = await t.creerSignalement({ lon: 11.51, lat: 3.89, adresse: 'Rue de BASTOS' });
  const mvan = await t.creerSignalement({ lon: 11.52, lat: 3.82, statut: 'Valide' });
  await t.creerSignalement({ statut: 'Rejete' });
  await t.creerSignalement({ statut: 'Annule' });
  const carte = async (filtres = '') => (await t.appel('get', `/signalements?categorie=${t.idCategorie}${filtres}`)).body;
  const ids = async (filtres) => (await carte(filtres)).features.map((f) => f.properties.id);
  const tout = await carte();
  expect(tout).toMatchObject({ type: 'FeatureCollection', total: 2 });
  expect(tout.features.find((f) => f.properties.id === bastos).geometry).toEqual({ type: 'Point', coordinates: [11.51, 3.89] });
  expect(await ids('&statut=Valide')).toEqual([mvan]);
  expect(await ids('&recherche=bastos')).toEqual([bastos]);
  expect(await ids('&emprise=11.5,3.88,11.53,3.9')).toEqual([bastos]);
  expect(await ids('&au=2000-01-01')).toEqual([]);
  expect((await t.appel('get', '/signalements?emprise=1,2,3')).status).toBe(422);
});

test('une photo absente du disque donne 404, sans détail technique', async () => {
  const id = await t.creerSignalement();
  await t.db.query(`INSERT INTO photo (id_signalement, chemin_fichier) VALUES ($1, '../../package.json')`, [id]);
  const { id: idPhoto } = await t.ligne('SELECT id_photo AS id FROM photo WHERE id_signalement = $1', [id]);
  expect(fs.existsSync(path.join(t.dossierPhotos, 'package.json'))).toBe(false);
  const res = await t.appel('get', `/photos/${idPhoto}`);
  expect(res.status).toBe(404);
  expect(res.body.code).toBe('INTROUVABLE');
});

test('F-44 : API ouverte, seulement les signalements vérifiés et sans donnée personnelle', async () => {
  const valide = await t.creerSignalement({ statut: 'Valide', lon: 11.51 });
  const resolu = await t.creerSignalement({ statut: 'Resolu' });
  const nouveau = await t.creerSignalement();
  const demander = (q) => t.appel('get', `/ouverte/v2/requests?service_code=${t.idCategorie}${q}`);
  const ids = async (q) => (await demander(q)).body.map((d) => d.service_request_id).sort((a, b) => a - b);
  const tout = await demander('');
  expect(tout.headers['access-control-allow-origin']).toBe('*');
  expect(await ids('')).toEqual([valide, resolu]);
  expect(await ids('&status=open')).toEqual([valide]);
  expect(await ids('&status=closed')).toEqual([resolu]);
  expect(await ids('&end_date=2000-01-01')).toEqual([]);
  expect(tout.body.find((d) => d.service_request_id === valide)).toMatchObject({ status: 'open', lat: 3.86, long: 11.51 });
  expect(Object.keys(tout.body[0]).join()).not.toMatch(/utilisateur|auteur|email/);
  expect((await t.appel('get', `/ouverte/v2/requests/${valide}`)).body).toHaveLength(1);
  expect((await t.appel('get', `/ouverte/v2/requests/${nouveau}`)).status).toBe(404);
  expect((await t.appel('get', '/ouverte/v2/services')).body.map((s) => s.service_code)).toContain(t.idCategorie);
});
