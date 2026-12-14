# Meetly 2.0 — espace de reconstruction

## Règle de protection
La reconstruction se fait sur la branche `chore/meetly-2.0-sprint-0`. La branche `main` constitue la référence historique et reste intacte pendant le Sprint 0. Aucun déploiement de production, aucune suppression de fonctionnalité et aucune migration de données ne sont autorisés dans ce sprint.

## Objectif
Conserver les fonctionnalités et les éléments frontend utiles de Meetly, moderniser progressivement l'expérience mobile, puis remplacer intégralement l'ancien backend et ses intégrations. L'ancien backend est traité comme une référence fonctionnelle à étudier, pas comme une fondation à prolonger.

## Documents
- [Inventaire de l'existant](./SPRINT-0-INVENTORY.md)
- [Architecture cible](./ARCHITECTURE.md)
- [Plan de migration](./MIGRATION-PLAN.md)

## Décisions Sprint 0
1. Préserver l'historique Git et le code existant.
2. Créer une branche de travail dédiée.
3. Cartographier les écrans, composants, dépendances et intégrations.
4. Définir les contrats backend avant de reconnecter les écrans.
5. Ne jamais supprimer une fonctionnalité avant d'avoir son équivalent validé.
6. Ne jamais copier de secrets, clés privées, tokens ou fichiers d'environnement dans Git.
7. Chaque sprint se termine par des tests reproductibles et une revue avant fusion.

## État
Sprint 0 — documentation et inventaire initial réalisés sur la branche dédiée. Les validations runtime, tests sur appareils et vérifications de production restent à exécuter.
