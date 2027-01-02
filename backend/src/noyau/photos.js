// Photos : contrôle, nettoyage et stockage dans un dossier qui n'est pas servi publiquement.
const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const sharp = require('sharp');
const { ErreurApi } = require('./erreurs');

const LARGEUR_MAX = 1280;
const SIGNATURES = [Buffer.from([0xff, 0xd8, 0xff]), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];
const dossier = () => path.resolve(process.env.DOSSIER_PHOTOS || path.join(__dirname, '../../stockage/photos'));
const formatInvalide = () => new ErreurApi(422, 'FORMAT_INVALIDE', 'Formats acceptés : JPEG et PNG');

// Le type est lu dans le fichier lui-même : le nom et le Content-Type peuvent mentir
exports.controler = (contenu) => {
  const reconnue = Buffer.isBuffer(contenu) && SIGNATURES.some((s) => contenu.subarray(0, s.length).equals(s));
  if (!reconnue) throw formatInvalide();
};

exports.enregistrer = async (contenu) => {
  let image;
  try {
    // Réencoder supprime les métadonnées EXIF, dont la position GPS ; rotate() applique d'abord l'orientation
    image = await sharp(contenu).rotate().resize({ width: LARGEUR_MAX, withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    throw formatInvalide();
  }
  const nom = `${randomUUID()}.jpg`;
  await fs.mkdir(dossier(), { recursive: true });
  await fs.writeFile(path.join(dossier(), nom), image, { flag: 'wx' });
  return nom;
};

exports.supprimer = (nom) => fs.rm(path.join(dossier(), nom), { force: true });
// basename : un chemin enregistré en base ne peut pas sortir du dossier des photos
exports.emplacement = (nom) => ({ racine: dossier(), nom: path.basename(nom) });
