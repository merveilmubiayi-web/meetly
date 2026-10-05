# Audit complet Meetly — dépendances, cohérence, montée en charge, sécurité

*Scan du dépôt `meetly-neuf` réalisé le 22 septembre 2026.*

---

## Résumé exécutif

**Peux-tu encaisser 20 000 personnes connectées ou en appel simultané aujourd'hui ? Non, pas dans l'état actuel** — pas à cause de LiveKit ou de React Native, mais à cause de **7 abonnements Supabase Realtime non filtrés** qui rechargent les données de tous les utilisateurs à chaque évènement global, et d'**un canal de présence unique partagé par tout le monde**. Ce sont des correctifs ciblés (pas une refonte), détaillés en partie 3.

Autre point important trouvé en chemin : un **vrai risque de sécurité** dans la génération de token LiveKit (un faux token non signé était fabriqué côté client en cas d'échec de l'Edge Function) — **je l'ai déjà corrigé**, voir partie 4.

Bonne nouvelle : les Row Level Security (RLS) sont bien en place sur les 20 tables avec des policies cohérentes, et les deux Edge Functions (LiveKit, Cloudinary) authentifient correctement l'appelant. La base est saine — les problèmes trouvés sont précis et corrigeables un par un.

---

## 1. Dépendances

- **Cohérence interne : bonne.** Aucune copie dupliquée de React/React Native dans `node_modules`, toutes les versions installées respectent les plages déclarées dans `package.json`.
- **Expo SDK 57.0.23** (React Native 0.86.3, React 19.2.3) — SDK 57 est sorti le 30 juin 2026, positionné comme une mise à jour mineure et optionnelle. Le SDK 58 est en bêta (React Native 0.88 RC) au moment du scan : **pas la peine de migrer maintenant**, une bêta n'a pas sa place dans une app en production. Rester sur 57 est le bon choix actuel.
- **Point de vigilance connu de SDK 57** : hausse mémoire Android (25-30 %) avec `react-native-reanimated` + Hermes V1, contournable en activant le mode "worklets bundle". Comme l'app utilise `react-native-reanimated` 4.5.1 pour les animations (TikTokScreen notamment), à surveiller sur les appareils Android bas de gamme si tu remarques des crashs mémoire.
- **3 dépendances installées mais jamais utilisées** dans le code (`src/`, `App.js`) : `@livekit/components-react`, `@lottiefiles/dotlottie-react`, `lottie-react-native`. Elles alourdissent l'installation et le bundle web pour rien — à retirer ou à utiliser.
- Rien d'alarmant côté `@supabase/supabase-js`, `livekit-client`, `react-navigation` : versions installées récentes et cohérentes avec les plages déclarées.

---

## 2. Cohérence de bout en bout

Toutes les cibles de `navigation.navigate(...)` du code correspondent bien à un écran enregistré dans `AppNavigator.js` — pas de route cassée. En revanche, l'inverse n'est pas vrai : **5 écrans sont enregistrés dans le navigateur mais ne sont accessibles depuis AUCUN bouton, menu ou lien de l'app** :

| Écran | Constat |
|---|---|
| `CallScreen` | Simple wrapper autour de `LiveCallScreen`, jamais utilisé — `LiveCallScreen` est appelé directement partout. Code mort, sans risque, à supprimer pour alléger. |
| `CreateGroupScreen` | Écran complet ("Créer un groupe", sélection de membres) mais **aucun bouton "+" nulle part ne mène à lui** — `ChatListScreen` n'a qu'un bouton retour, pas de création. Les groupes de discussion sont donc une fonctionnalité invisible pour l'utilisateur. |
| `GroupChatScreen` | Même chose : l'écran de conversation de groupe existe et fonctionne (`conversation_id` filtré côté Realtime), mais rien n'y mène jamais. |
| `LiveStreamScreen` | Écran "Démarrer un live" jamais utilisé — `HomeScreen.js` a sa **propre** fonction `startLive()` dupliquée en interne, avec une logique légèrement différente (préfixe de salon `home_live_` vs `live_`, mode `audio` vs `video`). Deux implémentations différentes pour la même idée, une seule jamais atteinte. |
| `LiveViewerScreen` | Écran pour rejoindre un live en tant que spectateur — **jamais atteint non plus**. Conséquence concrète : quand un utilisateur démarre un live depuis le bouton "🔴 Live" du menu de création (`HomeScreen.js`), **personne ne peut jamais le rejoindre** — aucun bouton, aucune liste de lives en cours nulle part dans l'app n'amène à `LiveViewerScreen`. Le live tourne dans le vide. |
| `RecentAccountsScreen` | Écran de changement rapide de compte, complet, jamais relié à `LoginScreen` (qui a pourtant un style `recentAccounts` prévu pour ça, jamais utilisé). |

En clair : **la fonctionnalité "Live" est incomplète côté audience (personne ne peut regarder), et les conversations de groupe sont invisibles**, alors que le code de ces deux fonctionnalités est déjà écrit. C'est le genre d'écart qu'un simple test manuel de bout en bout (créer un groupe, regarder un live d'un autre compte) aurait immédiatement révélé.

---

## 3. Montée en charge — 20 000 utilisateurs / appels simultanés

### 3.1 Le vrai goulot d'étranglement : les abonnements Realtime non filtrés (P0)

J'ai recensé **tous** les canaux Supabase Realtime du projet. La plupart sont bien filtrés par utilisateur ou par ressource (`filter: user_id=eq.${id}`, `post_id=eq.${id}`, etc. — bien fait). Mais **7 d'entre eux écoutent une table entière, sans aucun filtre**, et rechargent toutes les données à chaque changement :

| Fichier | Canal | Table(s) écoutée(s) sans filtre |
|---|---|---|
| `screens/HomeScreen.js` (L473-478) | `feed` | `posts`, `stories`, `comments`, `post_likes` |
| `screens/TikTokScreen.js` (L114) | `video-feed` | `posts` |
| `components/StoriesBar.js` (L15) | `stories-bar` | `stories` |
| `screens/ChatListScreen.js` (L97) | `conversation-list` | `conversation_members`, `conversations`, `messages` |
| `screens/SearchResultsScreen.js` (L48) | `search-posts` | `posts` |
| `screens/BlockedUsersScreen.js` (L39) | `blocked-users` | `blocked_users` |
| `screens/SavedPostsScreen.js` (L30) | `saved-posts-feed` | `saved_posts` (alors que `HomeScreen.js` a la même donnée correctement filtrée par `user_id` un peu plus haut dans le même fichier — l'un montre comment bien faire, l'autre non) |

**Pourquoi c'est le point qui casserait l'app à 20 000 connectés :** chacun de ces écrans relance une requête complète (`fetchFeed`, `loadChats`, etc.) dès qu'**un seul évènement, venant de n'importe lequel des 20 000 utilisateurs**, touche la table écoutée. Concrètement pour `HomeScreen` : si seulement 10 posts/likes/commentaires sont publiés par seconde sur toute l'app (un volume modeste pour 20k utilisateurs actifs), et que 5 000 d'entre eux ont l'app ouverte sur l'accueil, ça fait **10 × 5 000 = 50 000 rechargements de feed par seconde**, chacun déclenchant 2 requêtes Postgres. Aucune base de données ne tient ce rythme — c'est très exactement le scénario "l'app explose" que tu décris, et `ChatListScreen` (déclenché à chaque message envoyé par n'importe qui) serait probablement encore pire vu la fréquence des messages.

**Le correctif est le même partout et ne change aucune logique visible** : ajouter un `filter` pertinent à chaque abonnement (ex. `posts` filtré sur les auteurs suivis pour le feed, `messages`/`conversations` filtrés sur les conversations dont l'utilisateur est membre via `is_conversation_member`, etc.), à défaut débrancher le rechargement automatique au profit d'un simple badge "nouveau contenu" que l'utilisateur déclenche lui-même. Je peux faire ce chantier écran par écran si tu veux.

### 3.2 Présence globale : un seul canal pour tout le monde (P0)

`utils/presenceManager.js` fait rejoindre **tous** les utilisateurs connectés au même canal Supabase Presence (`'global-presence'`). Le mécanisme de Presence de Supabase envoie l'état complet du canal à chaque nouvelle connexion et diffuse chaque connexion/déconnexion à tous les autres membres du même canal — ce n'est pas conçu pour des dizaines de milliers de membres sur un seul canal. À 20 000 connectés, chaque connexion/déconnexion (banale : mise en veille du téléphone, perte de réseau, etc.) enverrait un évènement à 20 000 clients à la fois, et l'état complet transmis à chaque nouvelle connexion contiendrait 20 000 entrées.

Ce point demande une vraie discussion de conception (sharding du canal par petits groupes, ou remplacement par un statut "dernière connexion" moins temps-réel) plutôt qu'un correctif d'une ligne — je ne l'ai pas touché, à voir ensemble si/quand tu veux t'y attaquer.

### 3.3 Les appels LiveKit eux-mêmes : pas un problème côté code

Chaque appel utilise un `room_name` propre à la conversation (pas une salle géante partagée), donc "20 000 personnes en appel simultané" veut dire côté LiveKit ~10 000 petites salles à 2 participants — c'est le bon design. **Mais la capacité réelle dépend entièrement de ton infrastructure LiveKit** (nombre de nœuds media-server self-hosted, ou palier LiveKit Cloud), ce qui est hors du code de l'app — à vérifier avec qui gère ce déploiement.

### 3.4 Ce qui est déjà correctement borné

Les messages (`ChatScreen.js`) sont chargés avec `.limit(100)`, le feed (`HomeScreen.js`) avec `.limit(30)`/`.limit(50)` — pas de "charge tout l'historique" caché. Pas de souci de ce côté.

---

## 4. Sécurité

### 4.1 Row Level Security — bon niveau

Les 20 tables de `supabase_schema.sql` ont toutes `enable row level security`, avec des policies cohérentes par table (écriture restreinte à `auth.uid()`, accès aux conversations/messages passant par des fonctions `is_conversation_member`/`is_conversation_admin`, tables privées comme `notifications` ou `saved_posts` bien cloisonnées). Les notifications sont créées par un trigger serveur (`create_activity_notification`), pas insérables directement par le client — c'est la bonne pratique.

### 4.2 Edge Functions — bien faites

`livekit-token` et `cloudinary-signature` vérifient toutes les deux une vraie session Supabase (`Authorization: Bearer`) avant de répondre, dérivent l'identité **côté serveur** depuis la session (jamais depuis ce que le client prétend), valident les entrées (regex sur le nom de salon, whitelist du type de ressource Cloudinary), et ne renvoient jamais de secret brut au client. Rien à redire.

### 4.3 Faille corrigée — faux token LiveKit auto-signé (P0, déjà réglé)

`src/config/api.js` contenait un fallback : si l'appel à l'Edge Function `livekit-token` échouait pour n'importe quelle raison (panne, secrets manquants, session expirée...), le client **fabriquait lui-même un faux JWT non signé** (`alg: "none"`) accordant `canPublish`/`canSubscribe` sur n'importe quel salon, valable 24h. Un serveur LiveKit correctement configuré rejette un token non signé — mais ce genre de code n'a simplement pas sa place en production : c'est le genre de ligne qui devient une vraie faille au premier changement de configuration, et ça masque aussi les vraies pannes (l'appel semblait réussir alors que l'Edge Function était en échec). **Je l'ai retiré** : en cas d'échec, l'app remonte maintenant une erreur claire ("Live indisponible") au lieu de fabriquer un accès.

### 4.4 Rien trouvé par ailleurs

Pas de secret en dur dans le code (la clé Supabase visible dans `lib/supabase.js` est la clé publique "anon", conçue pour être publique tant que la RLS est correcte — ce qui est le cas). `eas.json` est propre.

---

## Plan d'action priorisé

1. **P0 — Filtrer les 7 abonnements Realtime globaux** (partie 3.1) : c'est ce qui ferait tomber la base de données avant même d'atteindre 20 000 connectés.
2. **P0 — Faux token LiveKit** : déjà corrigé dans ce scan (`src/config/api.js`).
3. **P1 — Canal de présence global** (partie 3.2) : à repenser ensemble (sharding ou approche moins temps-réel).
4. **P1 — Relier ou retirer les écrans orphelins** (partie 2) : au minimum, brancher un point d'entrée pour regarder un live (sinon la fonctionnalité "Live" ne sert à rien côté audience), et décider si les groupes de discussion doivent être lancés ou retirés du code.
5. **P2 — Nettoyage dépendances** : retirer les 3 packages inutilisés.
6. **Hors code — Infrastructure LiveKit** : confirmer avec qui gère le déploiement LiveKit que la capacité (nombre de nœuds / palier LiveKit Cloud) suit l'objectif de 20 000 utilisateurs.

Dis-moi par lequel tu veux que je continue.
