# Matrice fonctionnelle de référence — Meetly 2.0

Source : branche main au commit de départ du Sprint 0. Cette matrice est une cartographie initiale fondée sur les noms de fichiers, les routes déclarées et l'inspection ciblée de plusieurs parcours. « À tester » signifie que la présence du code n'est pas une preuve de fonctionnement.

| Domaine | Écrans/fichiers observés | Fonctionnalités à préserver | État Sprint 0 |
|---|---|---|---|
| Authentification | LoginScreen, RegisterScreen, RecentAccountsScreen, AuthContext | Inscription, connexion, comptes récents, session, déconnexion | À tester ; couplé à Supabase dans l'existant |
| Accueil et feed | HomeScreen, PostCard, StoriesBar | Feed, publications, stories, interactions | À inventorier action par action |
| Vidéos courtes | TikTokScreen, VideoPreview | Lecture verticale et navigation vidéo | À tester sur appareil |
| Création de contenu | StudioPostScreen, ImagePicker | Création et publication de médias | À inventorier |
| Profils | ProfileScreen, AccountSettingsScreen, ProfileVisibilityScreen, CertificationsScreen | Profil, paramètres, visibilité, certifications | À inventorier |
| Relations sociales | FriendsScreen, BlockedUsersScreen, SearchResultsScreen | Recherche, amis, blocages | À inventorier |
| Favoris | SavedPostsScreen | Publications enregistrées | À inventorier |
| Messagerie privée | ChatListScreen, ChatScreen | Liste des conversations, texte, pièces jointes, audio, état d'envoi, lecture | À tester sur deux comptes et deux appareils |
| Groupes | CreateGroupScreen, GroupChatScreen, GroupInfoScreen | Création, membres, informations et messages de groupe | À inventorier |
| Appels audio/vidéo | CallScreen, LiveCallScreen, IncomingCallModal, CallAndPushHost | Appel sortant/entrant, accepter/refuser, audio, vidéo, fin et reconnexion | À reconstruire et tester en réel |
| Lives | LiveStreamScreen, LiveViewerScreen, ActiveLivesBar | Démarrer, rejoindre, regarder, quitter et modérer un live | Bloquant : routes LiveRoomScreen appelées mais non déclarées dans AppNavigator au commit examiné |
| Notifications | NotificationScreen, CallAndPushHost, pushNotifications | Notifications sociales, messages, appels entrants | À tester ; montage global du gestionnaire à corriger dans la refonte |
| Internationalisation | I18nContext, LanguagePickerModal, I18nText | Langues, textes traduits et RTL | Couverture partielle documentée par le README |
| Thème et navigation | ThemeContext, BottomTabBar, CustomDrawerContent | Thème, onglets, navigation, gestes | À préserver et moderniser |
| Aide et conformité | HelpScreen, PrivacyPolicyScreen | Aide, politique de confidentialité | À revoir juridiquement et fonctionnellement |
| Administration/modération | Fichiers et fonctions à identifier | Signalements, sanctions, gestion des abus | Inventaire complémentaire requis |

## Constat technique vérifié sur les parcours temps réel

1. `AppNavigator.js` déclare `LiveCallScreen`, `LiveStreamScreen` et `LiveViewerScreen`, mais ne déclare pas de route `LiveRoomScreen`.
2. `LiveStreamScreen.js` appelle `navigation.replace('LiveRoomScreen', ...)`.
3. `LiveViewerScreen.js` appelle également `navigation.replace('LiveRoomScreen', ...)`.
4. `App.js` monte AuthProvider, AppProvider, ThemeProvider et I18nProvider. Le composant `CallAndPushHost` n'apparaît pas dans le code de montage observé dans App.js ou AppNavigator.js.
5. `AuthContext.js`, `AppContext.js`, `ChatScreen.js` et `LiveCallScreen.js` accèdent directement à Supabase. Le découplage devra donc toucher les contextes et écrans, pas uniquement remplacer le fichier de configuration.
6. `ChatScreen.js` combine interface, accès aux données, Realtime, upload et logique de messages. Il faudra extraire ces responsabilités derrière des services/repositories API.
7. `LiveCallScreen.js` gère l'interface LiveKit mais aussi la persistance de session via Supabase. La nouvelle version devra séparer le cycle de vie métier d'appel du client média LiveKit.

## Parcours d'acceptation à détailler

- Compte : inscription, vérification, connexion, récupération, déconnexion, révocation d'un appareil.
- Social : créer/éditer/supprimer publication, visibilité, commentaire, réaction, partage, signalement, blocage.
- Stories : publier, afficher, avancer/reculer, expiration, confidentialité.
- Chat : envoyer/recevoir texte, média, note vocale, pièce jointe, groupe, lecture, pagination, reconnexion.
- Appel : appel entrant/sortant, accepter/refuser, occupé, timeout, annulation, audio, vidéo, haut-parleur, caméra, arrière-plan, perte réseau, reprise.
- Live : démarrer, rejoindre, spectateur, invité, permissions, modération, fin, replay.
- Notifications : permission, token appareil, réception premier plan/arrière-plan, ouverture vers le bon écran, déconnexion.
- Paramètres : langue, thème, confidentialité, sécurité, suppression de compte.

## Règle de mise à jour
Cette matrice doit être enrichie avec les résultats de tests manuels et automatisés. Chaque ligne devra recevoir un identifiant stable, des critères d'acceptation et un statut : non inspecté, inspecté, implémenté, testé, validé. Aucune fonctionnalité ne sera supprimée parce qu'elle semble inutilisée sans confirmation explicite.
