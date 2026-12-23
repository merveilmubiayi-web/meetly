# Meetly : audit et stabilisation (22/12/2026)

## Corrigé (code, à déployer)
- Appels : verrou SQL ($executeRaw), vidéo, web, raccrochage, appels orphelins.
- Serveur : limite « 5/min » appliquée à toutes les routes ; envoi de 105 Mo possible sans connexion ; inscription directe sans e-mail vérifié désactivée (ALLOW_PASSWORD_AUTH=true pour la rouvrir).
- Lives : commentaires, cœurs, nombre de spectateurs, fin de live, signalement, masquage (appui long).
- Audio : enregistrement mobile, lecture en groupe, liens expirés.
- Légal : mentions légales, politique complétée, demande de suppression de compte, signalement de publication.

## Déjà appliqué dans Supabase
Likes, tables d'assistance, droits du profil, temps réel, blocage des écritures anonymes,
protection des compteurs et noms d'auteur, retrait d'un membre, notifications bloquées, index.

## Avant publication
- Remplir les [À COMPLÉTER] (éditeur, adresse, âge minimum) et faire relire par un juriste.
- Vérifier les obligations auprès de l'autorité de protection des données (Code du numérique, RDC).
- Traiter réellement les signalements et suppressions de compte (table support_messages).
- Ajouter le signalement des messages privés et des profils.

## Pas encore vérifié
Aucun essai sur téléphone, aucun test serveur exécuté, aucun test de charge réel.

## Vers 100 000 connectés (voir load/simulate.cjs)
1. Offres payantes : Render avec plusieurs instances, Supabase et LiveKit Entreprise, Neon dimensionné (URL « pooled »).
2. Socket.IO : ajouter l'adaptateur Redis avant toute 2e instance, sinon des messages et appels se perdent.
3. Mettre en cache la vérification de session ; paginer les fils ; CDN pour les médias.
4. Présence et liste des lives : remplacer la diffusion à tous par une actualisation périodique.
5. Grandes audiences : diffusion HLS via LiveKit Egress, modération côté serveur.
6. Monter par paliers sur une préproduction avec load/k6-api.js, avec supervision des erreurs.

## Deuxième passe (tous les écrans, contrôle automatique)
Corrigé : historique des appels reçus/manqués, pastille des messages non lus, 4 boutons sans action,
ouverture des notifications de groupe, notifications de likes/commentaires (déjà en ligne).
Constat : src/components/MeetlyDrawerContent.js n'est importé nulle part et contient des routes inexistantes.
