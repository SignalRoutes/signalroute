-- À exécuter une fois, après le script de l'annexe 12.3. Peut être relancé sans risque.
-- Schéma sous la responsabilité du rôle 8 : à intégrer au script officiel après accord.
BEGIN;
-- F-01 : adresse vérifiée ou non. F-04 : préférence de notification par courriel
ALTER TABLE utilisateur ADD COLUMN IF NOT EXISTS email_verifie BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE utilisateur ADD COLUMN IF NOT EXISTS notif_email BOOLEAN NOT NULL DEFAULT TRUE;
-- F-05 : compte invité des signalements anonymes. « ! » n'est pas un hash : connexion impossible.
-- Le suspendre désactive les signalements anonymes.
INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role, notif_email)
VALUES ('Invité', 'invite@signalroute.invalid', '!', 'citoyen', FALSE)
ON CONFLICT (email) DO NOTHING;
COMMIT;
