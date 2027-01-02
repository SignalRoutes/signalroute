// Jeu de données de démonstration. Données fictives, mot de passe public : jamais en production.
// Utilisation, depuis backend/, sur une base créée avec l'annexe 12.3 et migrations/ :  node scripts/donnees_demo.js
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const bcrypt = require('bcrypt');
const db = require('../src/noyau/db');
const { enTransaction } = require('../src/noyau/transaction');
const { changerStatut } = require('../src/modules/moderation/statuts');
const photos = require('../src/noyau/photos');

const MOT_DE_PASSE = 'demo1234';
const CATEGORIES = ['Nid-de-poule', 'Affaissement', 'Route inondée', 'Route coupée', 'Absence de signalisation', 'Autre'];
const EQUIPES = ['Équipe Centre', 'Équipe Sud'];
// [clé et début de l'email, nom, rôle, équipe]
// Adresses non vérifiées : aucun courriel ne part vers ces adresses fictives
const COMPTES = [
  ['admin', 'Admin Démo', 'administrateur'],
  ['bureau', 'Agent Bureau', 'agent'],
  ['centre', 'Agent Centre', 'agent', 'Équipe Centre'],
  ['sud', 'Agent Sud', 'agent', 'Équipe Sud'],
  ['citoyen1', 'Citoyen Un', 'citoyen'],
  ['citoyen2', 'Citoyen Deux', 'citoyen'],
  ['citoyen3', 'Citoyen Trois', 'citoyen'],
];
// Rectangles approximatifs : [ouest, sud, est, nord]
const ZONES = {
  'Centre-ville': [11.505, 3.855, 11.525, 3.875],
  Bastos: [11.505, 3.885, 11.525, 3.905],
  'Ngoa-Ekellé': [11.49, 3.85, 11.504, 3.868],
  Mvan: [11.505, 3.81, 11.53, 3.835],
};
// age : jours depuis la création ; les deux premiers sont à environ 20 m l'un de l'autre (doublon, RG-05)
const SIGNALEMENTS = [
  { auteur: 'citoyen1', type: 'Nid-de-poule', lon: 11.498, lat: 3.86, adresse: 'Ngoa-Ekellé', texte: 'Trou profond au milieu de la chaussée', age: 2, statut: 'Nouveau', confirme: ['citoyen3'] },
  { auteur: 'citoyen2', type: 'Nid-de-poule', lon: 11.49815, lat: 3.8601, adresse: 'Ngoa-Ekellé', texte: 'Gros nid-de-poule, les taxis l\'évitent', age: 1, statut: 'Nouveau', confirme: ['citoyen3'] },
  { auteur: 'citoyen3', type: 'Absence de signalisation', lon: 11.515, lat: 3.895, adresse: 'Bastos', texte: 'Panneau stop disparu au carrefour', age: 1, statut: 'Nouveau' },
  { auteur: 'citoyen1', type: 'Affaissement', lon: 11.516, lat: 3.866, adresse: 'Centre-ville', texte: 'La chaussée s\'affaisse près du caniveau', age: 5, statut: 'Valide', gravite: 'urgente', confirme: ['citoyen2', 'citoyen3'] },
  { auteur: 'citoyen2', type: 'Nid-de-poule', lon: 11.512, lat: 3.892, adresse: 'Bastos', texte: 'Plusieurs petits trous', age: 6, statut: 'Valide', gravite: 'faible' },
  { auteur: 'citoyen3', type: 'Autre', lon: 11.52, lat: 3.86, adresse: 'Centre-ville', texte: 'Poubelles qui débordent', age: 7, statut: 'Rejete', motif: 'Hors champ : la plateforme ne traite que les routes' },
  { auteur: 'citoyen1', type: 'Route inondée', lon: 11.518, lat: 3.822, adresse: 'Mvan', texte: 'Eau stagnante après chaque pluie', age: 9, statut: 'Pris en charge', gravite: 'urgente', equipe: 'Équipe Sud', confirme: ['citoyen2'] },
  { auteur: 'citoyen2', type: 'Nid-de-poule', lon: 11.51, lat: 3.868, adresse: 'Centre-ville', texte: 'Trou devant l\'arrêt de taxi', age: 10, statut: 'Pris en charge', equipe: 'Équipe Centre' },
  { auteur: 'citoyen3', type: 'Route coupée', lon: 11.522, lat: 3.828, adresse: 'Mvan', texte: 'Passage impossible en voiture', age: 14, statut: 'En cours', gravite: 'urgente', equipe: 'Équipe Sud', confirme: ['citoyen1', 'citoyen2'] },
  { auteur: 'citoyen1', type: 'Nid-de-poule', lon: 11.508, lat: 3.871, adresse: 'Centre-ville', texte: 'Nid-de-poule au feu rouge', age: 25, statut: 'Resolu', equipe: 'Équipe Centre' },
  { auteur: 'citoyen2', type: 'Affaissement', lon: 11.514, lat: 3.816, adresse: 'Mvan', texte: 'Bord de route effondré', age: 40, statut: 'Resolu', gravite: 'urgente', equipe: 'Équipe Sud', confirme: ['citoyen1'] },
];
const ETAPES = {
  Nouveau: [], Valide: ['Valide'], Rejete: ['Rejete'],
  'Pris en charge': ['Valide', 'Pris en charge'],
  'En cours': ['Valide', 'Pris en charge', 'En cours'],
  Resolu: ['Valide', 'Pris en charge', 'En cours', 'Resolu'],
};
// Image d'un pixel : remplace les vraies photos
const IMAGE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JOUR = 24 * 3600 * 1000;
const email = (cle) => `${cle}@demo.cm`;

async function inserer(client, fichiers) {
  const un = async (sql, valeurs) => (await client.query(sql, valeurs)).rows[0]?.id;
  const ajouterPhoto = async (id, type, date) => {
    const fichier = await photos.enregistrer(IMAGE);
    fichiers.push(fichier);
    await client.query('INSERT INTO photo (id_signalement, chemin_fichier, type, date_ajout) VALUES ($1, $2, $3, $4)', [id, fichier, type, date]);
  };

  await client.query('INSERT INTO categorie (nom) SELECT unnest($1::text[]) ON CONFLICT (nom) DO NOTHING', [CATEGORIES]);
  for (const [nom, rectangle] of Object.entries(ZONES)) {
    await client.query('INSERT INTO zone (nom, limites) VALUES ($1, ST_MakeEnvelope($2, $3, $4, $5, 4326)::geography)', [nom, ...rectangle]);
  }
  const equipes = {};
  for (const nom of EQUIPES) equipes[nom] = await un('INSERT INTO equipe (nom) VALUES ($1) RETURNING id_equipe AS id', [nom]);

  const hash = await bcrypt.hash(MOT_DE_PASSE, 12);
  const comptes = {};
  for (const [cle, nom, role, equipe] of COMPTES) {
    comptes[cle] = await un(
      `INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role, id_equipe, date_creation)
       VALUES ($1, $2, $3, $4, $5, now() - interval '60 days') RETURNING id_utilisateur AS id`,
      [nom, email(cle), hash, role, equipes[equipe] ?? null],
    );
    if (equipe) await client.query('UPDATE equipe SET id_responsable = $1 WHERE id_equipe = $2', [comptes[cle], equipes[equipe]]);
  }

  for (const s of SIGNALEMENTS) {
    const creation = new Date(Date.now() - s.age * JOUR);
    const confirmations = s.confirme ?? [];
    const id = await un(
      `INSERT INTO signalement (id_utilisateur, id_categorie, id_zone, description, gravite, position, adresse, nb_confirmations, date_creation)
       SELECT $1, c.id_categorie, (SELECT id_zone FROM zone WHERE ST_Covers(limites, p.point) ORDER BY id_zone LIMIT 1),
              $3, $4, p.point, $7, $8, $9
       FROM categorie c, (SELECT ST_SetSRID(ST_MakePoint($5, $6), 4326)::geography AS point) p
       WHERE c.nom = $2 RETURNING id_signalement AS id`,
      [comptes[s.auteur], s.type, s.texte, s.gravite ?? 'moyenne', s.lon, s.lat, s.adresse, confirmations.length, creation],
    );
    await client.query(
      `INSERT INTO historique_statut (id_signalement, id_utilisateur, nouveau_statut, date_changement) VALUES ($1, $2, 'Nouveau', $3)`,
      [id, comptes[s.auteur], creation],
    );
    await ajouterPhoto(id, 'avant', creation);
    for (const cle of confirmations) {
      await client.query('INSERT INTO confirmation (id_utilisateur, id_signalement, date_confirmation) VALUES ($1, $2, $3)',
        [comptes[cle], id, new Date(creation.getTime() + JOUR / 2)]);
    }

    const etapes = ETAPES[s.statut];
    const agentEquipe = s.equipe === 'Équipe Sud' ? comptes.sud : comptes.centre;
    const dates = {};
    let derniereNotification = 0;
    for (const [i, statut] of etapes.entries()) {
      dates[statut] = new Date(creation.getTime() + ((i + 1) * s.age * JOUR) / (etapes.length + 1));
      const travaux = statut === 'En cours' || statut === 'Resolu';
      await changerStatut(client, {
        idSignalement: id, nouveauStatut: statut, idAuteur: travaux ? agentEquipe : comptes.bureau,
        motif: statut === 'Rejete' ? s.motif : undefined,
      });
      // changerStatut date à maintenant : on étale les étapes dans le temps
      await client.query('UPDATE historique_statut SET date_changement = $1 WHERE id_signalement = $2 AND nouveau_statut = $3', [dates[statut], id, statut]);
      await client.query('UPDATE journal_action SET date_action = $1 WHERE objet = $2 AND action = $3', [dates[statut], `Signalement ${id}`, `Statut : ${statut}`]);
      derniereNotification = await un(
        `UPDATE notification SET date_envoi = $1 WHERE id_signalement = $2 AND id_notification > $3 RETURNING id_notification AS id`,
        [dates[statut], id, derniereNotification],
      );
    }
    if (s.equipe) {
      const prevue = dates['En cours'] ?? new Date(Date.now() + 3 * JOUR);
      await client.query(
        `INSERT INTO intervention (id_signalement, id_equipe, date_prevue, date_debut, date_fin, statut) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, equipes[s.equipe], prevue, dates['En cours'] ?? null, dates.Resolu ?? null, s.statut],
      );
    }
    if (dates.Resolu) await ajouterPhoto(id, 'apres', dates.Resolu);
  }
  // Les notifications de plus d'une semaine ont été lues
  await client.query(`UPDATE notification SET lu = TRUE WHERE id_utilisateur = ANY($1) AND date_envoi < now() - interval '7 days'`, [Object.values(comptes)]);
}

async function principal() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusé en production : les comptes de démonstration ont un mot de passe public');
  const { rowCount } = await db.query('SELECT 1 FROM utilisateur WHERE email = $1', [email('admin')]);
  if (rowCount) {
    console.log('Les données de démonstration sont déjà présentes : rien à faire.');
    return;
  }
  const fichiers = [];
  try {
    await enTransaction((client) => inserer(client, fichiers));
  } catch (err) {
    await Promise.all(fichiers.map(photos.supprimer));
    throw err;
  }
  console.log(`${SIGNALEMENTS.length} signalements créés. Mot de passe de tous les comptes : ${MOT_DE_PASSE}`);
  for (const [cle, , role, equipe] of COMPTES) console.log(`  ${email(cle)}  ${role}${equipe ? ` (${equipe})` : ''}`);
}

principal()
  .catch((err) => { console.error('Échec, rien n\'a été enregistré :', err.message); process.exitCode = 1; })
  .finally(() => db.end());
