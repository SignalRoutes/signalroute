require('dotenv').config({ quiet: true });
const t = require('./aide')('ref');

const crees = { zone: [], equipe: [], categorie: [] };
const CARRE = { type: 'Polygon', coordinates: [[[11.5, 3.8], [11.6, 3.8], [11.6, 3.9], [11.5, 3.9], [11.5, 3.8]]] };
const envoyer = async (methode, chemin, corps, nom = 'admin') => {
  const res = await t.appel(methode, chemin, nom).send(corps);
  const type = { categories: 'categorie', zones: 'zone', equipes: 'equipe' }[chemin.split('/')[2]];
  if (res.status === 201) crees[type].push(res.body.id);
  return res;
};

beforeAll(async () => {
  await t.creerCompte('admin', 'administrateur');
  await t.creerCompte('agent', 'agent');
  await t.creerCompte('agent2', 'agent');
  await t.creerCompte('citoyen', 'citoyen');
  await t.creerCategorie();
});
afterAll(async () => {
  await t.nettoyer();
  for (const [table, ids] of Object.entries(crees)) await t.db.query(`DELETE FROM ${table} WHERE id_${table} = ANY($1)`, [ids]);
  await t.db.end();
});

test('F-35 : créer, modifier et lire les catégories, sans doublon', async () => {
  const creation = await envoyer('post', '/admin/categories', { nom: `cat-${t.suffixe}` });
  expect(creation.status).toBe(201);
  const { id } = creation.body;
  expect((await envoyer('post', '/admin/categories', { nom: `cat-${t.suffixe}` })).status).toBe(409);
  expect((await envoyer('patch', `/admin/categories/${id}`, { description: 'Détail' })).body)
    .toEqual({ id, nom: `cat-${t.suffixe}`, description: 'Détail' });
  expect((await envoyer('patch', `/admin/categories/${id}`, {})).status).toBe(422);
  expect((await envoyer('patch', '/admin/categories/2147483647', { nom: 'Rien' })).status).toBe(404);
  // Le citoyen et le visiteur doivent pouvoir choisir un type
  expect((await t.appel('get', '/categories')).body.map((c) => c.id)).toContain(id);
});

test('F-36 : zones en GeoJSON, contours invalides refusés', async () => {
  const creation = await envoyer('post', '/admin/zones', { nom: 'Zone test', limites: CARRE });
  expect(creation.status).toBe(201);
  expect(creation.body.limites).toEqual(CARRE);
  const { id } = creation.body;
  expect((await envoyer('patch', `/admin/zones/${id}`, { nom: 'Renommée' })).body).toEqual({ id, nom: 'Renommée', limites: CARRE });
  const polygone = (points) => ({ nom: 'Mauvaise', limites: { type: 'Polygon', coordinates: [points] } });
  const ouvert = [[11, 3], [12, 3], [12, 4], [11, 4]];
  const croise = [[11, 3], [12, 4], [12, 3], [11, 4], [11, 3]];
  const horsMonde = [[200, 3], [12, 3], [12, 4], [200, 3]];
  for (const points of [ouvert, croise, horsMonde]) expect((await envoyer('post', '/admin/zones', polygone(points))).status).toBe(422);
});

test('équipes : créer, affecter des agents, choisir le responsable', async () => {
  const { id } = (await envoyer('post', '/admin/equipes', { nom: 'Équipe test' })).body;
  const modifier = (corps) => envoyer('patch', `/admin/equipes/${id}`, corps);
  const { agent, agent2, citoyen } = t.comptes;
  expect((await modifier({ membres: [agent, agent2], idResponsable: agent })).body)
    .toEqual({ id, nom: 'Équipe test', idResponsable: agent, membres: [{ id: agent, nom: 'agent' }, { id: agent2, nom: 'agent2' }] });
  expect((await modifier({ membres: [agent2, citoyen] })).status).toBe(422);
  expect((await modifier({ idResponsable: citoyen })).status).toBe(422);
  const liste = (await t.appel('get', '/equipes', 'agent')).body.find((e) => e.id === id);
  expect(liste.membres).toHaveLength(2); // les refus n'ont rien changé
  expect((await modifier({ membres: [agent2] })).body).toMatchObject({ idResponsable: null, membres: [{ id: agent2 }] });
});

test('droits : administration réservée à l\'administrateur', async () => {
  for (const nom of ['agent', 'citoyen']) {
    expect((await envoyer('post', '/admin/categories', { nom: 'Interdit' }, nom)).status).toBe(403);
    expect((await envoyer('post', '/admin/zones', { nom: 'Interdit', limites: CARRE }, nom)).status).toBe(403);
    expect((await envoyer('post', '/admin/equipes', { nom: 'Interdit' }, nom)).status).toBe(403);
    expect((await t.appel('get', '/admin/journal', nom)).status).toBe(403);
  }
  expect((await t.appel('get', '/equipes', 'citoyen')).status).toBe(403);
  expect((await t.appel('get', '/admin/journal')).status).toBe(401);
});

test('F-37 : le journal dit qui, quoi et quand', async () => {
  const id = await t.creerSignalement();
  await t.appel('patch', `/signalements/${id}/validation`, 'agent').send({ decision: 'rejeter', motif: 'Hors champ' });
  const lire = async (requete) => (await t.appel('get', `/admin/journal?${requete}`, 'admin')).body;
  const { total, actions } = await lire(`utilisateur=${t.comptes.agent}`);
  expect(total).toBe(1);
  expect(actions[0]).toMatchObject({ utilisateur: 'agent', action: 'Statut : Rejete', objet: `Signalement ${id}`, details: 'Hors champ' });
  expect(Math.abs(Date.now() - new Date(actions[0].date))).toBeLessThan(60000);
  const admin = await lire(`utilisateur=${t.comptes.admin}&limite=100`);
  expect(admin.actions.map((a) => a.action)).toEqual(expect.arrayContaining(['Catégorie : création', 'Zone : création', 'Équipe : modification']));
  expect((await lire(`utilisateur=${t.comptes.agent}&au=2000-01-01`)).total).toBe(0);
});
