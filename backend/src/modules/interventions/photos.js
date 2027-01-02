// Stockage des photos après travaux, dans un dossier qui n'est pas servi publiquement.
const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const { ErreurApi } = require('../../noyau/erreurs');

const dossier = () => process.env.DOSSIER_PHOTOS || path.join(__dirname, '../../../stockage/photos');

const SIGNATURES = [
  { extension: 'jpg', octets: Buffer.from([0xff, 0xd8, 0xff]) },
  { extension: 'png', octets: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
];

// Le type est lu dans le fichier lui-même : l'en-tête Content-Type peut mentir
exports.extensionDe = (contenu) => {
  const format = Buffer.isBuffer(contenu)
    && SIGNATURES.find(({ octets }) => contenu.subarray(0, octets.length).equals(octets));
  if (!format) throw new ErreurApi(422, 'FORMAT_INVALIDE', 'Formats acceptés : JPEG et PNG');
  return format.extension;
};

exports.enregistrer = async (contenu, extension) => {
  const nom = `${randomUUID()}.${extension}`;
  await fs.mkdir(dossier(), { recursive: true });
  await fs.writeFile(path.join(dossier(), nom), contenu, { flag: 'wx' });
  return nom;
};

exports.supprimer = (nom) => fs.rm(path.join(dossier(), nom), { force: true });
