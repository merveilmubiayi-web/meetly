# Meetly 2.0 — Sprint 4.1 Appels audio/vidéo

## Livré dans cette tranche
- Modèle d'appel audio/vidéo et participants avec statuts explicites.
- Invitation 1:1, acceptation/refus, annulation et fin d'appel.
- Vérification de session via le guard API, participation à l'appel et blocage mutuel avant invitation.
- Jeton LiveKit court (5 minutes), limité à une room et aux permissions publish/subscribe, délivré uniquement après acceptation.
- Secrets LiveKit uniquement côté serveur via variables d'environnement.

## API
- POST /api/v1/calls { targetUserId, type: AUDIO|VIDEO }
- POST /api/v1/calls/:callId/respond { response: ACCEPTED|REJECTED }
- POST /api/v1/calls/:callId/cancel
- POST /api/v1/calls/:callId/end
- POST /api/v1/calls/:callId/token

## Limites / critères avant production
- Variables LIVEKIT_URL, LIVEKIT_API_KEY et LIVEKIT_API_SECRET restent facultatives pour les environnements sans LiveKit.
- Aucun compte fournisseur, achat ou déploiement n'est effectué.
- Push d'appel entrant, webhooks LiveKit signés, appels de groupe, TURN/réseaux instables et intégration native arrière-plan restent des étapes dédiées.
- Les expirations RINGING doivent être clôturées par un worker planifié; le backend refuse déjà l'acceptation après expiresAt.
- Migration à exécuter uniquement via pipeline contrôlé après revue, jamais en production depuis cette PR.
