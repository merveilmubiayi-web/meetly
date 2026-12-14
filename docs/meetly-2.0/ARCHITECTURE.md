# Meetly 2.0 — architecture cible

Statut : proposition technique de référence pour les sprints suivants. Aucun compte fournisseur ni abonnement payant n'est créé par ce document.

## 1. Principes

- Backend reconstruit, frontend mobile conservé puis modernisé.
- Monolithe modulaire au départ, pas de microservices prématurés.
- API métier et transport média séparés.
- PostgreSQL est la source de vérité.
- Redis sert au cache, à la présence éphémère, au rate limiting et aux files courtes ; il ne remplace pas la base transactionnelle.
- Tous les droits sont vérifiés côté serveur.
- Les médias privés sont servis via des URL signées et temporaires.
- Observabilité, sauvegardes, migrations et tests dès le départ.
- Déploiements distincts pour développement, staging et production.

## 2. Stack proposée

| Domaine | Technologie cible | Rôle |
|---|---|---|
| Mobile | React Native + Expo | Application Android/iOS, navigation, UI et accès natifs |
| API | NestJS + TypeScript | API REST, WebSocket, règles métier et autorisations |
| Données | PostgreSQL managé (Neon proposé) | Source de vérité relationnelle |
| Cache/présence/queues | Redis managé (Upstash proposé) | Données éphémères, limitation de débit et tâches |
| Appels audio/vidéo et Live interactif | LiveKit Cloud | SFU/WebRTC, rooms, participants et flux temps réel |
| Fichiers | Cloudflare R2 | Images, avatars, pièces jointes et objets |
| Vidéos à la demande | Cloudflare Stream | Ingestion, encodage et diffusion adaptative |
| Hébergement API/worker | Railway proposé | Exécution des services applicatifs |
| Push | Expo Notifications avec APNs/FCM en transport natif | Alertes mobiles, notamment appel entrant |
| Observabilité | Sentry + OpenTelemetry | Erreurs, traces et métriques |

Les fournisseurs sont des choix proposés, pas des ressources déjà provisionnées. Avant production, effectuer un prototype de connectivité, un contrôle des régions disponibles, une revue des conditions de service, un test de latence depuis Kinshasa et un calcul de coûts.

## 3. Vue logique

```mermaid
flowchart TD
  APP["Meetly mobile - Expo / React Native"] --> API["NestJS API"]
  APP <-->|"WebSocket"| WS["Gateway temps réel"]
  API --> PG[("PostgreSQL")]
  API --> REDIS[("Redis")]
  WS --> REDIS
  API --> AUTH["Auth / sessions / devices"]
  API --> MEDIA["Media service"]
  MEDIA --> R2["Cloudflare R2"]
  MEDIA --> STREAM["Cloudflare Stream"]
  API --> TOKEN["LiveKit token service"]
  APP <-->|"WebRTC audio / vidéo"| LK["LiveKit Cloud SFU"]
  API --> PUSH["Push provider"]
  API --> OBS["Sentry / OpenTelemetry"]
```

## 4. Modules NestJS

1. Auth : inscription, connexion, vérification, sessions, récupération et révocation.
2. Users : profils, paramètres, appareils et préférences.
3. Social : publications, réactions, commentaires, stories et feed.
4. Graph : abonnements, amitiés, blocages et visibilité.
5. Chat : conversations, membres, messages, pièces jointes et accusés de lecture.
6. Calls : cycle de vie d'appel, participants, invitations et permissions.
7. Live : sessions interactives, hôtes, invités, spectateurs et modération.
8. Media : upload, métadonnées, contrôle d'accès, transcodage et suppression.
9. Notifications : préférences, push et boîte de notifications.
10. Presence : disponibilité éphémère et heartbeat.
11. Search : recherche autorisée des comptes et contenus.
12. Moderation : signalements, blocages et sanctions.
13. Admin : opérations d'administration auditées.
14. Analytics : événements techniques et métriques agrégées.

## 5. Sécurité des appels

- Le client demande une invitation d'appel à l'API.
- L'API authentifie l'utilisateur, vérifie qu'il peut contacter le destinataire et crée une session d'appel avec un état explicite.
- Le backend envoie l'événement d'appel et déclenche la notification push si nécessaire.
- Le destinataire accepte ou refuse via l'API.
- Le backend vérifie les membres, le statut de l'appel, les limites et les permissions avant de générer un token LiveKit court et limité à la room et aux capacités requises.
- Les clients rejoignent LiveKit directement ; l'API ne transporte pas les flux audio/vidéo.
- Le serveur gère timeout, refus, annulation, occupé, absence, fin d'appel et idempotence.
- Les événements webhook LiveKit sont authentifiés et traités de manière idempotente.
- Aucun secret LiveKit ne se trouve dans l'application mobile.

Les appels en arrière-plan nécessitent un travail natif et une validation sur appareils réels. Une notification push seule ne garantit pas l'affichage d'un appel entrant sur tous les appareils ou toutes les versions de système.

## 6. Médias

- R2 : objets privés par défaut ; accès via URL signée à durée limitée.
- Stream : vidéos publiées et replays nécessitant encodage et diffusion adaptative.
- LiveKit : flux audio/vidéo interactifs en temps réel.
- Ne pas utiliser Stream comme remplacement du SFU pour une conversation interactive.
- Contrôler type MIME réel, taille, durée, quotas, droits d'accès et suppression.
- Définir une politique de conservation et de suppression des fichiers.

## 7. Données initiales

Tables candidates :
`users`, `user_profiles`, `user_sessions`, `devices`, `friendships`, `follows`, `blocks`, `posts`, `stories`, `comments`, `likes`, `conversations`, `conversation_members`, `messages`, `message_attachments`, `calls`, `call_participants`, `live_sessions`, `live_participants`, `media_assets`, `push_tokens`, `notifications`, `reports`, `moderation_actions`, `audit_logs`.

Ce schéma est un point de départ. Chaque table devra être définie avec clés, contraintes, index, politique de rétention et autorisations avant migration.

## 8. Hébergement et environnements

- Développement : ressources isolées, données fictives.
- Staging : mêmes versions et configuration proche de la production, sans données personnelles réelles.
- Production : base et secrets dédiés, sauvegardes, alertes, politique de reprise.
- Ne pas mélanger les secrets entre environnements.
- Les migrations de base sont exécutées par pipeline contrôlé, jamais automatiquement au démarrage de chaque instance.
- Les tâches asynchrones ont des retries bornés, des clés d'idempotence et une dead-letter queue si nécessaire.

## 9. Décisions encore conditionnelles

- Confirmer les régions Neon, Upstash, Railway et LiveKit réellement accessibles et adaptées à la RDC.
- Mesurer le coût par minute d'appel, par minute vidéo visionnée et par Go stocké.
- Tester TURN, réseaux mobiles instables, bascule Wi-Fi/4G, NAT et faible bande passante.
- Valider les mécanismes d'appel entrant Android/iOS en arrière-plan.
- Décider si un service push natif complémentaire est nécessaire.
- Ne pas annoncer de capacité simultanée avant tests de charge.
