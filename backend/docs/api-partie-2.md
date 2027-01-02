# API, partie 2 : traitement, interventions, notifications, référentiels

Préfixe : `/api`. Jeton : en-tête `Authorization: Bearer <jeton>`.
Erreurs : `{ code, message, details }`. Codes : 401 non connecté, 403 droit insuffisant, 404 absent, 409 conflit ou transition interdite, 413 photo trop lourde, 422 données invalides.
« Personnel » désigne les agents et les administrateurs. Les statuts sont sans accent (`Valide`, `Rejete`, `Resolu`) : l'interface affiche les libellés accentués.
Listes paginées : `page` (1 par défaut) et `limite` (20 par défaut, 100 au maximum). Dates : `AAAA-MM-JJ`.

## Traitement
| Route | Droit | Corps ou paramètres | Fonct. |
|---|---|---|---|
| GET `/moderation/signalements` | Personnel | `statut`, `categorie`, `gravite`, `zone`, `du`, `au`, `tri` (`priorite` ou `date`) | F-16 |
| PATCH `/signalements/{id}/validation` | Personnel | `{ "decision": "valider", "gravite"? }` ou `{ "decision": "rejeter", "motif" }` (200 caractères) | F-17, F-19 |
| PATCH `/signalements/{id}/priorite` | Personnel | `{ "gravite"?, "frequentation"? }` (1 faible, 2 moyenne, 3 forte) | F-19, F-20 |
| PATCH `/signalements/{id}/statut` | Administrateur | `{ "statut", "motif" }` : retour à un statut antérieur (200 caractères) | RG-04 |
| POST `/signalements/{id}/fusion` | Personnel | `{ "doublons": [12, 15] }` ; `{id}` est le signalement conservé | F-18 |
| POST `/signalements/{id}/messages` | Personnel | `{ "message" }` (240 caractères) | F-23 |

- **Priorité** = gravité (10, 20 ou 30) + 5 × fréquentation + confirmations (10 au maximum). Elle est calculée, pas stockée.
- **Doublons potentiels** : le tableau de bord donne `doublonsPotentiels`, les signalements ouverts de même catégorie à moins de 50 m (RG-05).
- **Fusion** : les doublons doivent être « Nouveau ». Ils passent à « Rejete » et leurs confirmations sont reportées, une seule fois par personne.
- **Retour en arrière** : vers « Nouveau », « Valide », « Pris en charge » ou « En cours ». L'intervention suit ; avant « Pris en charge », elle est annulée (`Annule`) et il faut assigner à nouveau. Un signalement rejeté ou annulé ne se rouvre pas.

## Interventions
| Route | Droit | Corps ou paramètres | Fonct. |
|---|---|---|---|
| POST `/interventions` | Personnel | `{ "idSignalement", "idEquipe", "datePrevue" }` | F-21 |
| GET `/interventions` | Personnel | `equipe`, `statut`, `du`, `au` | F-24, F-27 |
| PATCH `/interventions/{id}` | Équipe assignée, administrateur | `{ "datePrevue", "remarques" }` : replanifier | UC-04 (A3) |
| PATCH `/interventions/{id}/statut` | Équipe assignée, administrateur | `{ "statut": "En cours" }` ou `{ "statut": "Resolu", "dateFin" }` ; `remarques`? | F-25 |
| POST `/interventions/{id}/photos` | Équipe assignée, administrateur | l'image seule dans le corps, `Content-Type: image/jpeg` ou `image/png`, 2 Mo | F-26 |

- Sans `equipe`, un membre d'une équipe voit les missions de son équipe ; les autres voient tout.
- Les interventions annulées n'apparaissent qu'avec `statut=Annule`.
- **Une photo après travaux est obligatoire** avant « Resolu » (décision plus stricte que RG-08). Elle s'envoie pendant les travaux, 3 au maximum. Elle est réenregistrée en JPEG, réduite à 1280 pixels de large, sans ses données EXIF (position GPS).
- Dossier des photos : variable `DOSSIER_PHOTOS`, sinon `backend/stockage/photos`.

## Notifications
| Route | Droit | Paramètres | Fonct. |
|---|---|---|---|
| GET `/notifications` | Connecté | `toutes=true` pour inclure les lues | F-28 |
| PATCH `/notifications/{id}` | Destinataire | aucun : marque comme lue | F-28 |

- **Courriels (F-29)** : chaque changement de statut et chaque message partent aussi par courriel si l'adresse est vérifiée et si le citoyen n'a pas refusé (`notifEmail`, voir partie 1). Sans `SMTP_URL`, ils s'affichent dans la console.
- Un envoi échoué est retenté au prochain événement du même signalement, pendant 24 heures.
- Base de données : exécuter `migrations/001_comptes.sql` après le script de l'annexe 12.3.

## Référentiels et journal
| Route | Droit | Corps ou paramètres | Fonct. |
|---|---|---|---|
| GET `/categories`, GET `/zones` | Public | | F-09, F-13 |
| GET, POST `/admin/categories` ; PATCH `/admin/categories/{id}` | Administrateur | `{ "nom", "description"? }` | F-35 |
| GET, POST `/admin/zones` ; PATCH `/admin/zones/{id}` | Administrateur | `{ "nom", "limites" }`, GeoJSON `Polygon` en [longitude, latitude] | F-36 |
| GET `/equipes` | Personnel | | F-21 |
| POST `/admin/equipes` | Administrateur | `{ "nom" }` | F-21 |
| PATCH `/admin/equipes/{id}` | Administrateur | `{ "nom"?, "membres"?: [3, 4], "idResponsable"? }` ; `membres` remplace la liste | F-21 |
| GET `/admin/journal` | Administrateur | `utilisateur`, `du`, `au` | F-37 |

## Routes ajoutées au tableau 26 du cahier
`GET /moderation/signalements`, `PATCH /signalements/{id}/statut`, `PATCH /interventions/{id}`, `GET /categories`, `GET /zones`, `GET /equipes` et `/admin/equipes`.
