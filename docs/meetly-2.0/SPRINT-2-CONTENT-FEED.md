# Meetly 2.0 — S2.3 Publications et fil d’actualité

## API
- `POST /api/v1/posts`: crée une publication. L’auteur est toujours dérivé de la session authentifiée.
- `GET /api/v1/posts/feed?cursor=&limit=`: fil paginé, du plus récent au plus ancien.
- `GET /api/v1/posts/:postId`: détail visible pour le demandeur.
- `DELETE /api/v1/posts/:postId`: suppression réservée à l’auteur (soft delete).
- `GET /api/v1/posts/:postId/comments?cursor=&limit=` et `POST /api/v1/posts/:postId/comments`.
- `POST /api/v1/posts/:postId/reactions/like` et `DELETE .../like`.
- `POST /api/v1/posts/:postId/bookmark` et `DELETE .../bookmark`.

## Confidentialité
- L'identité de l'auteur n'est jamais fournie par le client.
- Les publications d'un profil public sont visibles selon leur visibilité.
- Les publications d'un profil privé ne sont visibles que par les abonnés acceptés et le propriétaire.
- Les posts, commentaires et interactions sont masqués entre utilisateurs qui se bloquent mutuellement.
- Les opérations de commentaire, réaction et favori vérifient d'abord l'accès à la publication.
- Les réponses ne contiennent ni email, téléphone, hash de mot de passe ni données de session.
- Les suppressions de publication et commentaire sont logiques.

## Limites
- Texte : 5 000 caractères maximum.
- Commentaire : 2 000 caractères maximum.
- Médias : 4 par publication, URL HTTPS uniquement, type image ou vidéo.
- Pagination : 1 à 50 éléments, curseur opaque basé sur l'identifiant du dernier élément.
- Aucune migration n'est appliquée à une base de production dans cette étape.
