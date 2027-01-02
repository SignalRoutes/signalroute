# API, partie 1 : comptes, signalements, participation

Préfixe : `/api`. Jeton : en-tête `Authorization: Bearer <jeton>`.
Erreurs : `{ code, message, details }`. Codes : 400 requête illisible, 401 non connecté, 403 droit insuffisant, 404 absent, 409 conflit, 413 trop lourd, 422 données invalides, 429 trop de demandes.
Listes paginées : `page` et `limite`. Dates : `AAAA-MM-JJ`. Statuts sans accent (`Valide`, `Rejete`, `Resolu`, `Annule`).

## Comptes
| Route | Droit | Corps ou paramètres | Fonct. |
|---|---|---|---|
| POST `/auth/inscription` | Public | `{ "nom", "email", "telephone"?, "motDePasse" }` | F-01 |
| POST `/auth/connexion` | Public | `{ "email", "motDePasse" }` ; renvoie `{ jeton, role }` | F-02 |
| POST `/auth/mot-de-passe` | Public | `{ "email" }` demande le lien, puis `{ "jeton", "motDePasse" }` le valide | F-03 |
| POST `/auth/verification` | Public | `{ "jeton" }` : confirme l'adresse | F-01 |
| GET, PUT `/profil` | Connecté | `{ "nom"?, "telephone"?, "notifEmail"? }` (`null` efface le téléphone) | F-04 |
| POST `/profil/verification` | Connecté | aucun : renvoie le lien de vérification | F-01 |
| DELETE `/profil` | Citoyen | `{ "motDePasse" }` : supprime le compte, les signalements restent anonymes | 8.3 |
| GET `/admin/utilisateurs` | Administrateur | `role`, `statut`, `recherche` | F-34 |
| POST `/admin/utilisateurs` | Administrateur | `{ "nom", "email", "telephone"?, "motDePasse", "role", "idEquipe"? }` | F-34 |
| PATCH `/admin/utilisateurs/{id}` | Administrateur | `{ "nom"?, "telephone"?, "role"?, "statut"?, "idEquipe"? }` | F-34 |

Les liens envoyés ouvrent `URL_APPLICATION/mot-de-passe?jeton=...` (30 minutes, une seule fois) et `URL_APPLICATION/verification?jeton=...` (24 heures) : l'interface doit prévoir ces deux pages. Un compte non vérifié peut se connecter, mais ne reçoit pas de notification par courriel. Sans `SMTP_URL`, le courriel s'affiche dans la console du serveur.

## Signalements
| Route | Droit | Corps ou paramètres | Fonct. |
|---|---|---|---|
| POST `/signalements` | Citoyen, ou anonyme sans jeton (F-05) | `multipart/form-data` : `idCategorie`, `latitude`, `longitude`, `photos` (1 à 3), `description`?, `gravite`?, `adresse`?, `maintenir`? | F-06 à F-09 |
| GET `/signalements` | Public | `statut`, `categorie`, `gravite`, `zone`, `du`, `au`, `recherche`, `emprise=ouest,sud,est,nord` ; GeoJSON | F-12, F-13 |
| GET `/signalements/proches` | Connecté | `idCategorie`, `latitude`, `longitude` | RG-05 |
| GET `/signalements/{id}` | Public | photos et historique inclus | F-14 |
| PUT `/signalements/{id}` | Auteur, statut Nouveau | JSON : `idCategorie`?, `description`?, `gravite`?, `adresse`?, `latitude` et `longitude`? | F-10 |
| DELETE `/signalements/{id}` | Auteur, statut Nouveau | passe à « Annule » | F-10 |
| GET `/moi/signalements` | Citoyen | `statut` | F-11 |
| GET `/photos/{id}` | Comme le signalement | image JPEG, utilisable dans `<img>` | F-14 |

- **Doublon** : si un signalement ouvert de même type existe à moins de 50 m, la création répond **200** avec `{ "cree": false, "doublonsPotentiels" }` et n'enregistre rien. Le citoyen confirme l'existant, ou l'interface renvoie le formulaire avec `maintenir=true`. Une création réussie répond **201** avec `{ "cree": true, "id", "statut" }`.
- **Photos** : JPEG ou PNG, 5 Mo chacune. Elles sont réduites à 1280 pixels de large et leurs métadonnées, dont la position GPS, sont supprimées.
- **Visibilité** : un signalement rejeté ou annulé n'est visible que par son auteur et le personnel (envoyer le jeton). Le nom de l'auteur n'est transmis qu'au personnel (RG-11).
- **Limite par heure** : 10 signalements par compte, 3 par adresse IP sans compte. Suspendre le compte « Invité » désactive les signalements anonymes.

## Participation
| Route | Droit | Corps | Fonct. |
|---|---|---|---|
| POST `/signalements/{id}/confirmations` | Connecté, sauf l'auteur | aucun | F-15 |
| GET `/signalements/{id}/commentaires` | Public | | F-15 |
| POST `/signalements/{id}/commentaires` | Connecté | `{ "texte", "visibilite"? }` ; `interne` réservé au personnel | F-15, F-22 |

La fiche donne `dejaConfirme` et `estAuteur` pour activer ou non le bouton « Moi aussi ».

## API ouverte (F-44)
Lecture seule, sans compte, 60 demandes par minute. Format inspiré d'Open311 GeoReport v2. Seuls les signalements validés sont publiés, sans donnée personnelle.

| Route | Paramètres |
|---|---|
| GET `/ouverte/v2/services` | |
| GET `/ouverte/v2/requests` | `status` (`open`, `closed`), `service_code`, `start_date`, `end_date`, `page`, `page_size` |
| GET `/ouverte/v2/requests/{id}` | |
