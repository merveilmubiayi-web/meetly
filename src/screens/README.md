# i18n — comment ça marche, comment l'étendre

## Ce qui est fait
- Une vraie infrastructure de traduction (`I18nContext.js`) : choisir une langue dans
  Paramètres → Langue change immédiatement les textes de l'app (pas seulement une
  préférence enregistrée en base).
- 7 langues entièrement traduites : `fr` (source), `en`, `es`, `pt`, `de`, `it`, `ar`.
- Écrans traduits à ce jour : barre d'onglets du bas, LoginScreen, RegisterScreen,
  et l'écran Paramètres (onglets + section Langue).

## Ce qui NE l'est PAS (honnêteté avant tout)
Le reste de l'app (ChatScreen, ProfileScreen, TikTokScreen, HomeScreen, etc.) contient
encore du texte français écrit en dur. Le sélecteur de langue (44 langues, voir
`src/constants/languages.js`) reste utilisable pour TOUTES les langues — le choix est
toujours enregistré — mais tant qu'une langue n'a pas de fichier ici, l'app continue de
s'afficher en français pour les écrans non encore convertis.

Traduire l'app entière dans 44 langues est un chantier de localisation à part entière
(des dizaines d'écrans, des milliers de chaînes) — au-delà de ce qui peut être fait
correctement en une fois. Ce dossier pose les fondations pour l'étendre écran par écran.

## Étendre à un nouvel écran
1. Ajouter les clés nécessaires dans `fr.js` (et dans chaque langue déjà traduite —
   `en.js`, `es.js`, `pt.js`, `de.js`, `it.js`, `ar.js`).
2. Dans l'écran : `import { useI18n } from '../i18n/I18nContext';` puis `const { t } = useI18n();`
   et remplacer le texte en dur par `t('namespace.cle')`.

## Étendre à une nouvelle langue
1. Copier `en.js` vers `<code>.js` (le code doit correspondre à un `code` de
   `src/constants/languages.js`) et traduire chaque valeur.
2. L'ajouter dans `TRANSLATIONS` (`index.js`).
3. Pour une langue RTL (arabe, hébreu, etc. déjà listées dans `RTL_LANGUAGE_CODES`),
   noter que ce projet n'active PAS le retournement RTL natif de React Native
   (`I18nManager.forceRTL`) : ça demande un redémarrage de l'app et un vrai test de
   chaque écran. Le texte arabe s'affiche correctement, mais la mise en page reste de
   gauche à droite.
