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


## Sprint 4.3 — LiveKit webhook reconciliation

- Public callback: `POST /api/v1/webhooks/livekit` (signature-authenticated by LiveKit; no user JWT).
- Raw `application/webhook+json` bytes are preserved before JSON parsing.
- The official `livekit-server-sdk` `WebhookReceiver` verifies the Authorization JWT and SHA-256 payload digest.
- A unique event receipt prevents duplicate processing.
- `room_finished` closes active calls and marks remaining participants as left.
- `participant_joined`, `participant_left`, and `participant_connection_aborted` reconcile participant timestamps; the call closes when its last participant leaves.
- Unknown rooms and participant identities are safely acknowledged without changing unrelated calls.
- The migration is included in the PR but is not applied to any deployed database.

Required LiveKit configuration: `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and `LIVEKIT_URL`. Configure the LiveKit webhook destination to the endpoint above after the backend deployment is explicitly approved.
