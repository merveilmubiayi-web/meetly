# Sprint 0 — inventaire initial de Meetly

Référence examinée : dépôt `merveilmubiayi-web/meetly`, branche `main`, commit de départ `891322ed950a60e8d97d98d5464200d07782b6e5`. L'arbre GitHub récursif a retourné 270 entrées et n'était pas tronqué.

## 1. Application et configuration constatées

- Application mobile React Native avec Expo.
- Point d'entrée déclaré : `index.js`; racine applicative : `App.js`.
- Dépendances déclarées : Expo `~57.0.25`, React Native `0.86.3`, React `19.2.3`.
- Navigation basée sur React Navigation.
- TypeScript est présent dans les dépendances de développement, mais une grande partie du code applicatif inventorié est en JavaScript.
- Configuration Android : package `com.meetly.app`, version `1.0.0`, versionCode `2`.
- Profils EAS présents dans `eas.json`.
- Scripts package : start, android, ios, web, lint et reset-project. Aucun script de test automatisé n'est déclaré dans le package.json consulté.

Ces éléments décrivent les fichiers versionnés, pas une validation de compilation ou d'exécution.

## 2. Écrans identifiés

29 fichiers d'écran ont été recensés sous `src/screens` :

- Compte et identité : LoginScreen, RegisterScreen, ProfileScreen, AccountSettingsScreen, ProfileVisibilityScreen, RecentAccountsScreen, CertificationsScreen.
- Réseau social : HomeScreen, TikTokScreen, StudioPostScreen, StoryViewer, SavedPostsScreen, SearchResultsScreen, FriendsScreen, BlockedUsersScreen.
- Messagerie : ChatListScreen, ChatScreen, CreateGroupScreen, GroupChatScreen, GroupInfoScreen.
- Temps réel : CallScreen, LiveCallScreen, LiveStreamScreen, LiveViewerScreen, ActiveLivesBar.
- Système : NotificationScreen, HelpScreen, PrivacyPolicyScreen, NotFoundScreen.

Le détail des comportements et des parcours doit être confirmé par inspection de chaque écran et par tests manuels. La présence d'un fichier ne prouve pas que sa fonction marche.

## 3. Composants identifiés

Composants métier et interface recensés notamment :
- BottomTabBar, CustomDrawerContent.
- PostCard, StoriesBar, CommentsModal, VideoPreview.
- VoiceRecorderBar, VoiceNotePlayer.
- IncomingCallModal, CallAndPushHost.
- DialogHost, SkeletonLoader.
- composants de traduction et icônes.

Les composants d'icônes sont nombreux et devront être regroupés dans l'inventaire UI détaillé avant refonte visuelle.

## 4. Contextes et services frontend

Contextes recensés : AppContext, AuthContext, ThemeContext.

Services/configurations recensés :
- `src/config/api.js`
- `src/config/auth.js`
- `src/config/livekit.js`
- `src/lib/supabase.js`
- `src/utils/cloudinaryUpload.js`
- `src/utils/presenceManager.js`
- `src/utils/pushNotifications.js`
- `src/utils/incomingCall.js`
- `src/utils/loginLock.js`
- `src/utils/cache.js`
- `src/utils/audioRecorder.js`

Ces modules seront considérés comme des adaptateurs historiques. Ils ne seront pas réutilisés comme fondation du backend 2.0. Les écrans et composants seront découplés progressivement de ces adaptateurs.

## 5. Dépendances et services historiques constatés

Le package.json contient notamment :
- `@supabase/supabase-js`
- `@livekit/react-native`, `@livekit/react-native-webrtc`, `livekit-client`
- `expo-notifications`, `expo-image-picker`, `expo-video`, `expo-audio`
- `react-native-video`
- navigation, stockage local, animation et UI.

Des fonctions Supabase Edge, migrations SQL et schéma SQL sont présents. Des intégrations Cloudinary et LiveKit sont présentes dans le code historique. Elles ne sont pas considérées comme validées. L'implémentation actuelle des appels doit être remplacée par un parcours contrôlé et testé de bout en bout.

## 6. Anomalies de dépôt à traiter ultérieurement

Éléments observés dans l'arbre :
- `supabase/.temp/` et ses fichiers locaux sont versionnés.
- `expo-server.log` est versionné.
- `desktop.ini` est versionné.
- Deux fichiers Babel existent : `babel.config` et `babel.config.js`.
- Plusieurs fichiers Lottie recensés ont une taille de zéro octet.
- Des fichiers de capture ou images ont des noms en doublon.
- Les migrations SQL sont réparties entre plusieurs emplacements.

Aucune suppression n'est faite pendant le Sprint 0. Il faut d'abord confirmer les dépendances et l'usage de chaque élément.

## 7. Risques et inconnues

- Aucun test automatisé n'est déclaré dans les scripts consultés.
- Le succès de la compilation Android n'a pas été vérifié dans ce Sprint 0.
- Les appels entrants en arrière-plan doivent être testés sur appareils réels et selon les restrictions Android/iOS.
- La disponibilité, la latence et le coût des services tiers doivent être validés avec des essais réels depuis la RDC.
- Le contenu réel des variables d'environnement et des secrets n'est pas audité ici ; aucun secret ne doit être exposé.
- Les fonctionnalités exactes et leurs critères d'acceptation nécessitent une matrice fonctionnelle détaillée.

## 8. Règle de conservation des fonctionnalités

Avant toute modification d'un écran, créer une ligne de matrice indiquant :
- fonctionnalité actuelle ;
- écran et composants concernés ;
- comportement observé ;
- comportement cible ;
- API cible ;
- tests fonctionnels ;
- état de migration.

Une fonctionnalité ne peut être marquée « conservée » que lorsque son équivalent 2.0 passe ses tests.
