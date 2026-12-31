# Back-end : socle et authentification

## Lancer
1. `npm install`
2. Copier `.env.example` en `.env` et l'adapter.
3. Créer la base `signalement`, puis exécuter le script SQL du groupe
   (ou `tests/schema_test.sql` en attendant).
4. `npm run dev`, puis `npm test`.

## Qui modifie quoi
| Dossier | Responsable |
|---|---|
| src/modules/auth, profil, utilisateurs, signalements, participation | Rôle 4 |
| src/modules/moderation, interventions, notifications, referentiels, statistiques | Rôle 5 (statistiques avec rôle 8) |
| src/noyau, src/app.js, src/server.js, package.json | Commun : à modifier seulement après accord |

## Règles
- Un module = un dossier avec `routes.js`, chargé automatiquement.
- Chemins complets dans chaque routeur (ex. `/admin/utilisateurs`), monté sous `/api`.
- Jamais de `router.use(...)` : mettre les middlewares sur chaque route.
- Ne pas importer les fichiers d'un module de l'autre développeur.
- Table `signalement` : le rôle 4 crée et modifie (statut « Nouveau ») ; le rôle 5 change statut, gravité et priorité.
- Dépendances : une personne à la fois, dans un commit séparé.
- Protection des routes : `authentifier` puis `autoriser('agent', 'administrateur')` de `src/noyau/securite.js`.
