# Meetly 2.0 — plan de migration sans perte de fonctionnalités

## Règle absolue
La branche `main` et l'application actuellement distribuée ne sont pas modifiées pendant la préparation. La migration se fait par branches et pull requests. Aucun service Supabase ou Cloudinary historique ne sera supprimé avant que les fonctions équivalentes 2.0 soient testées, les données exportées et le plan de retour arrière validé.

## Sprint 0 — sauvegarde et inventaire
- [x] Identifier le dépôt et la branche de référence.
- [x] Créer une branche de reconstruction dédiée depuis main.
- [x] Recenser les écrans, composants, contextes, adaptateurs et dépendances.
- [x] Documenter l'architecture cible.
- [x] Documenter les risques et les règles de conservation.
- [ ] Construire la matrice exhaustive des fonctionnalités et parcours.
- [ ] Vérifier les assets, licences, secrets accidentellement versionnés et variables de configuration.
- [ ] Établir une baseline installable et une baseline de lint/build.

## Sprint 1 — socle backend
- Créer un workspace backend NestJS indépendant.
- Définir conventions TypeScript, validation DTO, gestion d'erreurs et logs.
- Provisionner les environnements PostgreSQL et Redis après validation des coûts.
- Définir le schéma initial et migrations versionnées.
- Implémenter Auth, sessions, devices et Users.
- Ajouter tests unitaires, intégration et tests d'autorisation.
- Ajouter OpenAPI et contrats API versionnés.

Critère de sortie : création de compte, connexion, récupération, révocation de session et isolation des comptes validées par tests.

## Sprint 2 — réseau social
- Implémenter profils, relations, blocages, publications, stories, likes, commentaires et feed.
- Mettre en place les uploads signés R2.
- Définir pagination, quotas et modération.
- Connecter les écrans existants à travers des adaptateurs API neufs.

Critère de sortie : parcours sociaux conservés et testés, accès non autorisé refusé.

## Sprint 3 — messagerie
- Conversations privées et groupes.
- Messages temps réel, historique paginé, pièces jointes, accusés de réception.
- Présence Redis et événements WebSocket.
- Push de message et synchronisation multi-appareils.

Critère de sortie : deux comptes sur deux téléphones peuvent échanger, reprendre l'historique et se reconnecter après coupure réseau.

## Sprint 4 — appels
- Cycle de vie d'appel stocké en PostgreSQL.
- Signalisation backend via WebSocket et notifications push.
- Token LiveKit émis après autorisation.
- Appels audio puis vidéo, puis groupes.
- Gestion arrière-plan et appels interrompus.
- Tests appareils réels, réseaux mobiles, Wi-Fi, bascule réseau et permissions OS.

Critère de sortie : matrice d'appels entrants/sortants réussie sur au moins deux appareils physiques Android et, avant sortie iOS, sur appareils iOS réels. Les échecs doivent être observables et explicables.

## Sprint 5 — Lives et médias
- Live interactif via LiveKit.
- Rôles hôte, intervenant, spectateur et modérateur.
- Vidéos à la demande via Stream.
- Replays, upload R2, contrôle d'accès et suppression.
- Tests de qualité adaptative et de charge.

Critère de sortie : démarrage, participation, visionnage, modération et fin de Live testés ; vidéos publiées lisibles avec connexion faible.

## Sprint 6 — administration et production
- Modération, signalements, administration et audit logs.
- Sauvegardes, restauration testée, alertes et runbooks.
- Tests de sécurité, charge et reprise.
- Builds Android APK/AAB signés et tests de distribution.
- Déploiement progressif avec plan de rollback.

## Frontend : stratégie de conservation
- Garder l'application Expo comme client mobile de référence.
- Extraire progressivement la logique métier des écrans.
- Créer des clients API typés et des repositories par domaine.
- Remplacer les appels directs Supabase/Cloudinary par interfaces neutres.
- Moderniser l'UI sans modifier les parcours fonctionnels sans équivalent.
- Conserver navigation, textes, assets, règles de validation et états métier utiles.
- Supprimer les anciennes dépendances seulement après recherche d'usage, remplacement, tests et revue.

## Stratégie de données
Aucune migration automatique des données de production n'est prévue au Sprint 0. Avant bascule :
1. inventorier les tables, volumes, fichiers et relations ;
2. exporter et chiffrer les sauvegardes ;
3. définir le mapping source-cible ;
4. tester import et intégrité sur staging ;
5. comparer les comptes, messages et médias migrés ;
6. planifier une fenêtre de bascule et un rollback ;
7. ne résilier l'ancien service qu'après validation et période de stabilisation.

## Definition of Done commune
- Tests automatisés pertinents passants.
- Lint et typecheck passants.
- Aucune clé secrète dans Git.
- Contrôle d'accès testé positivement et négativement.
- Logs et métriques disponibles pour les parcours critiques.
- Documentation et variables d'environnement mises à jour.
- Revue du diff et PR validée.
- Aucune régression fonctionnelle connue non documentée.
