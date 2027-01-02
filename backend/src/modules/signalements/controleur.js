const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

const ID_MAX = 2147483647; // INTEGER de PostgreSQL
const STATUTS = ['Nouveau', 'Valide', 'Rejete', 'Pris en charge', 'En cours', 'Resolu', 'Annule'];
// Formulaire et URL n'envoient que du texte. min(1) : un champ vide ne doit pas devenir la position 0
const nombre = (schema) => z.string().trim().min(1).pipe(z.coerce.number()).pipe(schema);
const id = z.number().int().positive().max(ID_MAX);
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const gravite = z.enum(['faible', 'moyenne', 'urgente']);
const description = z.string().trim().max(500);
const adresse = z.string().trim().max(200);
const pagination = (max, defaut) => ({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(max).default(defaut),
});

const position = { idCategorie: nombre(id), latitude: nombre(latitude), longitude: nombre(longitude) };
const schemaCreation = z.object({
  ...position,
  description: description.optional(),
  gravite: gravite.default('moyenne'),
  adresse: adresse.optional(),
  maintenir: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});
const schemaModification = z.object({
  idCategorie: id, description, gravite, latitude, longitude, adresse,
}).partial()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Aucune modification demandée')
  .refine((v) => (v.latitude === undefined) === (v.longitude === undefined), 'Latitude et longitude vont ensemble');
const schemaListe = z.object({
  statut: z.enum(STATUTS).optional(),
  categorie: nombre(id).optional(),
  gravite: gravite.optional(),
  zone: nombre(id).optional(),
  du: z.iso.date().optional(),
  au: z.iso.date().optional(),
  recherche: z.string().trim().min(2).max(100).optional(),
  // Partie visible de la carte : ouest,sud,est,nord
  emprise: z.string().transform((v) => v.split(','))
    .pipe(z.tuple([nombre(longitude), nombre(latitude), nombre(longitude), nombre(latitude)])).optional(),
  ...pagination(1000, 200),
});
const schemaPersonnel = z.object({ statut: z.enum(STATUTS).optional(), ...pagination(100, 20) });
const idDe = (req) => valider(z.object({ id: nombre(id) }), req.params).id;

exports.creer = async (req, res) => {
  const resultat = await service.creer(valider(schemaCreation, req.body), req.files, req.utilisateur.id);
  res.status(resultat.cree ? 201 : 200).json(resultat);
};
exports.proches = async (req, res) => res.json(await service.proches(valider(z.object(position), req.query)));
exports.lister = async (req, res) => res.json(await service.lister(valider(schemaListe, req.query)));
exports.listerMiens = async (req, res) => {
  res.json(await service.listerDe(req.utilisateur.id, valider(schemaPersonnel, req.query)));
};
exports.lire = async (req, res) => res.json(await service.lire(idDe(req), req.utilisateur));
exports.modifier = async (req, res) => {
  res.json(await service.modifier(idDe(req), valider(schemaModification, req.body), req.utilisateur));
};
exports.annuler = async (req, res) => res.json(await service.annuler(idDe(req), req.utilisateur.id));

exports.photo = async (req, res, next) => {
  const { racine, nom } = await service.photo(idDe(req), req.utilisateur);
  // L'interface est sur une autre origine : sans cet en-tête, le navigateur bloque l'image
  res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Cache-Control': 'private, max-age=3600' });
  res.sendFile(nom, { root: racine, cacheControl: false }, (err) => {
    if (err && !res.headersSent) next(err.status === 404 ? undefined : err); // fichier absent : 404 commun
  });
};
