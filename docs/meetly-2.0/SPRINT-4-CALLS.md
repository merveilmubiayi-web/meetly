# Meetly 2.0 — Sprint 4.2 Réception et expiration des appels

## Inclus
- Namespace Socket.IO `/calls`, authentification JWT + session active et rooms privées par utilisateur.
- Événements d'appel entrant, sortant, accepté, refusé, terminé et manqué.
- Endpoint authentifié `GET /api/v1/calls/incoming` pour récupérer les invitations en attente après reconnexion.
- Expiration automatique des appels `RINGING` toutes les 15 secondes via le scheduler NestJS.
- Mises à jour d'état conditionnelles afin d'éviter qu'une acceptation et une expiration concurrentes valident deux transitions.

## Événements temps réel
- `call:incoming`
- `call:outgoing`
- `call:accepted`
- `call:rejected`
- `call:ended`
- `call:missed`

## Contrôles
- Le socket n'est admis qu'avec un access token valide et une session non révoquée/non expirée.
- Les événements sont émis uniquement dans la room privée `user:<id>`.
- Aucun secret LiveKit n'est exposé dans les événements.
- Les appels expirés ne peuvent plus être acceptés.

## Hors périmètre
- Notifications push natives lorsque l'application est fermée (APNs/FCM).
- Webhooks LiveKit signés et rapprochement de l'état des participants LiveKit.
- Tests sur appareils physiques Android/iOS.
- Aucune migration de production, fusion ou mise en production.
