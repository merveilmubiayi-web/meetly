# Meetly 2.0 — Sprint 3.1 Messagerie privée

## Fonctionnalités
- Conversations directes idempotentes entre deux comptes.
- Conversations de groupe (3 à 50 membres), avec rôles administrateur/membre.
- Liste des conversations et historique des messages avec pagination.
- Envoi, modification et suppression logique des messages.
- Réponses à un message, identifiant client idempotent et accusés de réception.
- Marquage des messages lus et compteur non lus.
- Ajout/retrait des membres d'un groupe avec contrôle des rôles.
- Temps réel Socket.IO dans le namespace `/messaging`.

## Sécurité et confidentialité
- Toutes les routes REST exigent un access token et une session active.
- Le WebSocket exige le même access token et revérifie la session côté base.
- Un socket ne rejoint une room de conversation qu'après vérification d'appartenance.
- Les identifiants d'expéditeur sont dérivés de la session, jamais du corps client.
- Les utilisateurs bloqués ne peuvent pas démarrer ni consulter une conversation directe.
- Les champs privés du profil ne sont jamais renvoyés.
- Les messages supprimés sont conservés logiquement; l'historique n'expose pas les suppressions.
- Pagination limitée à 50 éléments et messages limités à 5 000 caractères.

## Hors périmètre volontaire
- Le téléversement de pièces jointes attend la configuration sécurisée d'un stockage objet (URL signée, limites, analyse MIME). Aucun stockage public ni URL arbitraire n'est accepté.
- Chiffrement de bout en bout, appels audio/vidéo et notifications push sont des étapes dédiées.
- Migration non appliquée à une base de production; aucun déploiement dans cette PR.
