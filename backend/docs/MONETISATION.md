# Monétisation Meetly : exploitation

## Ordre de mise en service
1. Pull request, CI verte. 2. Sauvegarde Neon (branche). 3. Migrations Neon puis Supabase. 4. Backend. 5. Application.

## Variables Render (tout est fermé par défaut)
| Variable | Rôle |
|---|---|
| ADMIN_USER_IDS | administrateurs |
| SUPABASE_SERVICE_ROLE_KEY | purge, créateurs, badge (secret) |
| REWARDS_ENABLED, REWARDS_ALLOWED_USER_IDS | récompenses et missions (testeurs adultes) |
| CREATOR_ELIGIBLE_USER_IDS | partage publicitaire |
| PAYMENTS_ENABLED | paiements (après branchement du prestataire) |
| RETENTION_MESSAGES_MODE, RETENTION_POSTS_MODE | off, dry-run, delete |
| RETENTION_HOLD_CONVERSATION_IDS, RETENTION_HOLD_POST_IDS | gels |
| FRAUD_BLOCKED_USER_IDS, FRAUD_MIN_ACCOUNT_HOURS | antifraude |
| AD_CPM_MICROS, REWARD_PRICE_MICROS, REWARD_USER_MICROS, MISSION_FEE_BPS | tarifs de test |
| PREMIUM_PRICE_MICROS, BADGE_PRICE_MICROS, CREATOR_SUB_PRICE_MICROS, MIN_PAYOUT_MICROS | prix |

## Règles
- Une erreur d'argent se corrige par une opération inverse, jamais en modifiant le registre.
- Retrait en attente sans réponse : vérifier chez le prestataire avant toute action. Ne jamais rembourser à l'aveugle.
- Gains « en attente » : contrôle humain puis POST /admin/earnings/release.
- Contestation : relever l'identifiant du compte et de la transaction, examiner fraud_alerts et le registre, répondre par écrit.
- Incident : remettre les variables d'activation à off ; le registre reste intact.
