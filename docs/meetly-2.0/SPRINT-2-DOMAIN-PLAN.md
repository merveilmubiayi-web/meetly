# Meetly 2.0 — Sprint 2: profils et socle social

## Point de départ validé

- Branche de travail issue du commit `9226381e444ed4cbd0a73bad4d41e692a4cabaf7`.
- Le socle NestJS/Prisma du Sprint 1 passe la CI complète.
- Aucun déploiement, aucune migration de production et aucune fusion ne sont autorisés par cette étape.

## Décision d'architecture à appliquer

Le backend NestJS 2.0 devient la frontière applicative de confiance pour l'identité et les règles métier. PostgreSQL reste la source relationnelle. Le client mobile ne doit jamais décider de l'identité d'un auteur, d'un propriétaire ou d'un acteur : ces identifiants sont dérivés du jeton validé côté serveur.

Les adaptateurs Supabase/Cloudinary/LiveKit historiques restent en place pendant la migration. Supabase Realtime, Storage ou les fonctions Edge ne sont conservés que comme services techniques explicitement utilisés; l'ancien Supabase Auth ne doit pas être considéré comme autorité parallèle une fois la migration d'identité activée. Toute bascule de comptes existants nécessite un plan de migration et une validation dédiée.

## Ordre d'implémentation

### S2.1 — Profils
- Profil lié en 1–1 à `User`.
- Champs fonctionnels issus du schéma historique : nom public, identifiant public unique, téléphone facultatif, avatar, couverture, biographie, région, visibilité, langue et présence.
- Les indicateurs de vérification et les préférences de classement ne sont pas modifiables par le client via l'API de profil.
- `GET /profiles/me`, `PATCH /profiles/me`, `GET /profiles/:username`.
- Réponses publiques minimales; champs privés et données de compte jamais exposés.
- Validation, normalisation du username, contrôle de propriété et tests d'accès.

### S2.2 — Relations sociales
- Suivre/ne plus suivre, abonnés/abonnements avec pagination curseur.
- Blocage/déblocage; un blocage doit empêcher les interactions incompatibles.
- Contraintes uniques et anti-auto-abonnement en base.

### S2.3 — Contenu et fil
- Posts texte/image/vidéo, stories, commentaires, réactions, favoris et hashtags.
- Pagination curseur stable; compteurs cohérents et transactions pour les mutations multi-tables.
- Vérification systématique de la visibilité du profil et des relations de blocage.

## Garde-fous obligatoires

1. Ne pas supprimer ni réécrire les écrans ou services historiques pendant ces travaux.
2. Ne pas exposer `passwordHash`, jetons, données de session, téléphone privé ou préférences internes dans les profils publics.
3. Ne jamais accepter `userId`, `authorId`, `followerId` ou `actorId` comme autorité depuis le corps de requête.
4. Chaque migration Prisma doit être versionnée et testée; aucune application sur la base de production dans ce sprint.
5. Les tests doivent couvrir propriétaire, autre utilisateur, profil privé, utilisateur bloqué, données invalides et pagination.
6. Aucun secret ni service payant ne doit être ajouté sans approbation.

## Critères de sortie

- Modèle Prisma et migration SQL cohérents.
- Contrats API documentés.
- Tests unitaires et d'intégration verts dans GitHub Actions.
- Revue de sécurité des contrôles d'accès et des champs exposés.
- PR séparée, sans fusion automatique.
