require('dotenv').config({ quiet: true });
jest.mock('../src/noyau/courriel', () => ({ envoyer: jest.fn(async () => {}) }));
const bcrypt = require('bcrypt');
const courriel = require('../src/noyau/courriel');
const t = require('./outils')('cpt');

let idEquipe;
const connecter = (nom, motDePasse) => t.appel('post', '/auth/connexion').send({ email: t.email(nom), motDePasse });
const motDePasse = (corps) => t.appel('post', '/auth/mot-de-passe').send(corps);
const modifier = (nom, corps, auteur = 'admin') => t.appel('patch', `/admin/utilisateurs/${t.comptes[nom]}`, auteur).send(corps);

beforeAll(async () => {
  await t.creerCompte('admin', 'administrateur');
  await t.creerCompte('agent', 'agent');
  await t.creerCompte('citoyen', 'citoyen');
  await t.db.query('UPDATE utilisateur SET mot_de_passe_hash = $1 WHERE id_utilisateur = $2', [await bcrypt.hash('ancien-passe', 4), t.comptes.citoyen]);
  idEquipe = (await t.ligne('INSERT INTO equipe (nom) VALUES ($1) RETURNING id_equipe AS id', [t.suffixe])).id;
});
beforeEach(() => courriel.envoyer.mockClear());
afterAll(async () => {
  await t.db.query('UPDATE utilisateur SET id_equipe = NULL WHERE id_equipe = $1', [idEquipe]);
  await t.db.query('UPDATE equipe SET id_responsable = NULL WHERE id_equipe = $1', [idEquipe]);
  await t.db.query('DELETE FROM equipe WHERE id_equipe = $1', [idEquipe]);
  await t.terminer();
});

test('F-03 : réinitialisation du mot de passe, lien utilisable une seule fois', async () => {
  expect((await motDePasse({ email: t.email('citoyen') })).status).toBe(202);
  const { destinataire, texte } = courriel.envoyer.mock.calls[0][0];
  expect(destinataire).toBe(t.email('citoyen'));
  const jeton = texte.match(/jeton=(\S+)/)[1];
  // Ce jeton n'ouvre pas de session
  expect((await t.appel('get', '/profil').set('Authorization', `Bearer ${jeton}`)).status).toBe(401);
  expect((await motDePasse({ jeton, motDePasse: 'court' })).status).toBe(422);
  expect((await motDePasse({ jeton, motDePasse: 'nouveau-passe' })).status).toBe(200);
  expect((await motDePasse({ jeton, motDePasse: 'encore-un-autre' })).body.code).toBe('LIEN_INVALIDE');
  expect((await connecter('citoyen', 'ancien-passe')).status).toBe(401);
  expect((await connecter('citoyen', 'nouveau-passe')).status).toBe(200);
});

test('F-03 : même réponse pour une adresse inconnue, aucun envoi', async () => {
  expect((await motDePasse({ email: `inconnu-${t.suffixe}@exemple.cm` })).status).toBe(202);
  expect(courriel.envoyer).not.toHaveBeenCalled();
  expect((await motDePasse({ jeton: 'faux', motDePasse: 'nouveau-passe' })).status).toBe(422);
});

test('F-04 : modifier son profil, jamais son rôle', async () => {
  const res = await t.appel('put', '/profil', 'citoyen').send({ nom: 'Nouveau Nom', telephone: '+237600000000', role: 'administrateur' });
  expect(res.body).toMatchObject({ nom: 'Nouveau Nom', telephone: '+237600000000', role: 'citoyen' });
  expect((await t.appel('put', '/profil', 'citoyen').send({ telephone: null })).body).toMatchObject({ nom: 'Nouveau Nom', telephone: null });
  expect((await t.appel('put', '/profil', 'citoyen').send({})).status).toBe(422);
});

test('F-01 : message de vérification à l\'inscription, puis adresse vérifiée', async () => {
  const email = t.email('nouveau');
  const res = await t.appel('post', '/auth/inscription').send({ nom: 'Nouveau', email, motDePasse: 'motdepasse' });
  t.comptes.nouveau = res.body.id;
  expect(courriel.envoyer.mock.calls[0][0].destinataire).toBe(email);
  const jeton = courriel.envoyer.mock.calls[0][0].texte.match(/jeton=(\S+)/)[1];
  const verifier = (j) => t.appel('post', '/auth/verification').send({ jeton: j });
  expect((await t.appel('get', '/profil').set('Authorization', `Bearer ${jeton}`)).status).toBe(401);
  expect((await verifier('faux')).status).toBe(422);
  expect((await t.appel('get', '/profil', 'nouveau')).body.emailVerifie).toBe(false);
  expect((await t.appel('post', '/profil/verification', 'nouveau')).status).toBe(202);
  expect((await verifier(jeton)).status).toBe(200);
  expect((await t.appel('get', '/profil', 'nouveau')).body.emailVerifie).toBe(true);
  expect((await t.appel('post', '/profil/verification', 'nouveau')).status).toBe(409);
});

test('F-04 : préférence de notification', async () => {
  expect((await t.appel('get', '/profil', 'citoyen')).body.notifEmail).toBe(true);
  expect((await t.appel('put', '/profil', 'citoyen').send({ notifEmail: false })).body).toMatchObject({ notifEmail: false, role: 'citoyen' });
  expect((await t.appel('put', '/profil', 'citoyen').send({ notifEmail: 'oui' })).status).toBe(422);
});

test('section 8.3 : supprimer son compte efface les données personnelles', async () => {
  await t.creerCompte('partant', 'citoyen');
  await t.db.query('UPDATE utilisateur SET mot_de_passe_hash = $1 WHERE id_utilisateur = $2', [await bcrypt.hash('motdepasse', 4), t.comptes.partant]);
  const supprimer = (motDePasse, nom = 'partant') => t.appel('delete', '/profil', nom).send({ motDePasse });
  expect((await supprimer('faux')).status).toBe(403);
  expect((await supprimer('motdepasse', 'admin')).status).toBe(403);
  expect((await supprimer('motdepasse')).status).toBe(204);
  const compte = await t.ligne('SELECT nom, email, telephone FROM utilisateur WHERE id_utilisateur = $1', [t.comptes.partant]);
  expect(compte).toEqual({ nom: 'Compte supprimé', email: `supprime-${t.comptes.partant}@signalroute.invalid`, telephone: null });
  expect((await connecter('partant', 'motdepasse')).status).toBe(401);
  expect((await t.appel('get', '/profil', 'partant')).status).toBe(401);
});

test('le compte invité ne peut ni se connecter ni recevoir de lien', async () => {
  const email = 'invite@signalroute.invalid';
  for (const mdp of ['!', 'x']) expect((await t.appel('post', '/auth/connexion').send({ email, motDePasse: mdp })).status).toBe(401);
  await motDePasse({ email });
  expect(courriel.envoyer).not.toHaveBeenCalled();
});

test('F-34 : créer un agent, qui peut se connecter', async () => {
  const corps = { nom: 'Recrue', email: t.email('recrue'), motDePasse: 'motdepasse', role: 'agent', idEquipe };
  const creer = (c, nom = 'admin') => t.appel('post', '/admin/utilisateurs', nom).send(c);
  const res = await creer(corps);
  expect(res.status).toBe(201);
  t.comptes.recrue = res.body.id;
  expect(res.body).toMatchObject({ role: 'agent', statut: 'actif', idEquipe });
  expect(JSON.stringify(res.body)).not.toMatch(/hash|motDePasse/);
  expect((await connecter('recrue', 'motdepasse')).body.role).toBe('agent');
  expect((await creer(corps)).status).toBe(409);
  expect((await creer({ ...corps, email: t.email('autre'), role: 'citoyen' })).body.code).toBe('EQUIPE_INTERDITE');
  expect((await creer({ ...corps, email: t.email('autre'), idEquipe: 2147483647 })).body.code).toBe('EQUIPE_INCONNUE');
  expect((await creer(corps, 'agent')).status).toBe(403);
});

test('F-34, RG-12 : suspendre, changer de rôle, avec trace au journal', async () => {
  expect((await modifier('agent', { idEquipe })).body.idEquipe).toBe(idEquipe);
  await t.db.query('UPDATE equipe SET id_responsable = $1 WHERE id_equipe = $2', [t.comptes.agent, idEquipe]);
  expect((await modifier('agent', { role: 'citoyen' })).body).toMatchObject({ role: 'citoyen', idEquipe: null });
  expect((await t.ligne('SELECT id_responsable AS r FROM equipe WHERE id_equipe = $1', [idEquipe])).r).toBeNull();
  expect((await modifier('agent', { statut: 'suspendu' })).body.statut).toBe('suspendu');
  expect((await t.appel('get', '/profil', 'agent')).status).toBe(401);
  const { details } = await t.ligne('SELECT details FROM journal_action WHERE id_utilisateur = $1 ORDER BY id_journal DESC LIMIT 1', [t.comptes.admin]);
  expect(details).toBe('statut : actif > suspendu');
});

test('F-34 : un administrateur ne peut pas se bloquer lui-même', async () => {
  for (const corps of [{ statut: 'suspendu' }, { role: 'citoyen' }]) expect((await modifier('admin', corps)).body.code).toBe('PROPRE_COMPTE');
  expect((await modifier('admin', { nom: 'Chef' })).status).toBe(200);
  expect((await modifier('citoyen', {})).status).toBe(422);
  expect((await modifier('citoyen', { nom: 'Pirate' }, 'citoyen')).status).toBe(403);
});

test('F-34 : lister et rechercher', async () => {
  const lister = async (q) => (await t.appel('get', `/admin/utilisateurs?recherche=${t.suffixe}${q}`, 'admin')).body;
  expect((await lister('&role=administrateur')).utilisateurs.map((u) => u.id)).toEqual([t.comptes.admin]);
  expect((await lister('&limite=1')).utilisateurs).toHaveLength(1);
  expect((await t.appel('get', '/admin/utilisateurs', 'citoyen')).status).toBe(403);
});

test('requête trop volumineuse : 413 et non 500', async () => {
  expect((await t.appel('put', '/profil', 'citoyen').send({ nom: 'a'.repeat(110000) })).status).toBe(413);
});

test('force brute : un compte visé est bloqué après 10 échecs', async () => {
  const essais = [];
  for (let i = 0; i < 11; i += 1) essais.push((await connecter('admin', 'faux')).status);
  expect(essais.at(-1)).toBe(429);
});
