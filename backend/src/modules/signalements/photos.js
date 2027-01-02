// Réception du formulaire multipart. Le contrôle et le stockage sont dans noyau/photos.js.
const multer = require('multer');
const { ErreurApi } = require('../../noyau/erreurs');

const MAX_PHOTOS = 3;
const lecture = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: MAX_PHOTOS, fields: 10, fieldSize: 2048 },
}).array('photos', MAX_PHOTOS);

exports.recevoir = (req, res, next) => lecture(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return next(new ErreurApi(413, 'PHOTO_TROP_LOURDE', 'Photo trop lourde : 5 Mo au maximum'));
  if (['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(err.code)) {
    return next(new ErreurApi(422, 'PHOTOS_INVALIDES', `Joignez 1 à ${MAX_PHOTOS} photos dans le champ « photos »`));
  }
  return next(new ErreurApi(400, 'FORMULAIRE_INVALIDE', 'Formulaire illisible'));
});
