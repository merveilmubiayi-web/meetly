# Intégration des réseaux publicitaires Meetly

## Branche de travail
`feat/ads-network-integrations` (créée depuis `main` après fusion de la PR #75).

## Prestataires ciblés
- **Google AdMob** : annonces classiques (bannières, natives, interstitielles) et vidéos récompensées. Les récompenses AdMob doivent rester des avantages internes Meetly non transférables et non convertibles en argent. Ne jamais créditer une récompense AdMob sur un solde retirable.
- **CPX Research** : catalogue de sondages personnalisé par utilisateur, chargé côté backend avec l'identifiant stable Meetly, l'adresse IP et le user-agent. Cache maximum documenté : 120 secondes. Les conversions doivent être validées par postback officiel CPX avant tout crédit.
- **ayeT-Studios** : Offerwall API et Surveywall API côté backend, avec identifiant utilisateur externe stable. Vérifier le postback HMAC SHA-256 et gérer les callbacks de reversal/chargeback. Répondre HTTP 200 uniquement après réception et traitement idempotent du callback.
- **AppLovin MAX** : phase ultérieure de médiation, après validation des comptes et volumes de trafic.

## Architecture d'intégration
1. Le SDK AdMob est intégré au client Expo via son config plugin. Il nécessite une development/production build native (pas Expo Go), les identifiants d'application Android/iOS et le consentement avant initialisation. Utiliser les unités de test jusqu'à validation complète.
2. Les clés CPX et ayeT restent exclusivement dans les secrets Render. L'application mobile ne reçoit que les offres destinées à l'utilisateur connecté et les liens de démarrage.
3. Les postbacks des partenaires sont vérifiés côté NestJS, associés à un identifiant de transaction unique et enregistrés de façon idempotente dans le registre financier existant.
4. Les crédits de sondages/offers restent en attente de contrôle anti-fraude et de validation avant retrait. Les annulations/chargebacks produisent une écriture inverse ; ne jamais modifier/supprimer une écriture existante.
5. Aucun partenaire n'est activé en production avant test de postback, test de doublon, test de reversal, vérification de couverture RDC et confirmation écrite des méthodes de paiement disponibles.

## Configuration à obtenir
### AdMob
- `ADMOB_ANDROID_APP_ID`
- `ADMOB_IOS_APP_ID`
- IDs d'unités publicitaires par format et plateforme (bannières/natives/interstitielles/récompensées).
- Consentement UMP et paramètres de confidentialité configurés.

### CPX Research
- `CPX_APP_ID`
- `CPX_SECURE_HASH`
- URL et paramètres exacts du postback fournis dans le Publisher Dashboard.
- Confirmation de la couverture sondages en République démocratique du Congo et des modalités de paiement éditeur.

### ayeT-Studios
- `AYET_API_KEY`
- `AYET_PLACEMENT_ID` et identifiants des adslots Offerwall/Surveywall.
- Secret/API key de vérification HMAC du callback.
- Confirmation de la couverture RDC et des modalités de paiement éditeur.

## Garde-fous
- AdMob rewarded : MEETLY Coins uniquement si ces coins sont non transférables et non convertibles en argent.
- CPX/ayeT : gains retirable uniquement après confirmation contractuelle du partenaire, validation du postback, contrôles anti-fraude et disponibilité réelle du moyen de paiement en RDC.
- Ne pas réutiliser les gains simulés de campagnes Meetly comme revenus confirmés d'un réseau tiers.
- Les fonctionnalités restent désactivées par défaut tant que les secrets et identifiants ne sont pas configurés.

## Références techniques
- AdMob rewarded policy: https://support.google.com/admob/answer/7313578
- React Native Google Mobile Ads / Expo: https://github.com/invertase/react-native-google-mobile-ads
- CPX Research API: https://cpx-research.com/en/doc.php
- ayeT Publisher API: https://www.ayetstudios.com/openapi/publisher-doc
- ayeT callbacks: https://docs.ayetstudios.com/v/product-docs/callbacks-and-testing/callbacks/offerwall-callbacks
