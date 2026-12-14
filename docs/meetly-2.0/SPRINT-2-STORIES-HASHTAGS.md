# Meetly 2.0 — S2.4 Stories et hashtags

## Stories
- `POST /api/v1/stories`: crée une story média HTTPS (image ou vidéo), légende facultative.
- `GET /api/v1/stories/feed?cursor=&limit=`: liste les stories encore actives.
- `POST /api/v1/stories/:storyId/view`: enregistre une vue unique par utilisateur.
- `DELETE /api/v1/stories/:storyId`: suppression réservée à l'auteur.
- Expiration fixée côté serveur à 24 heures; l'horloge du client n'est jamais utilisée.
- Visibilité public/abonnés acceptés; comptes bloqués et stories expirées exclus.

## Hashtags
- Jusqu'à 10 hashtags par publication.
- Normalisation en minuscules, unicité en base et association relationnelle Post/Hashtag.
- Les hashtags sont retournés dans la création, le fil et le détail des publications.

## Protection
- Identité auteur/visiteur issue de la session validée.
- URL média HTTPS et types image/vidéo contrôlés.
- Pagination bornée entre 1 et 50 éléments.
- Pas de migration production ni de déploiement dans cette étape.
