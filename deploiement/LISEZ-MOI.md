# Version en ligne (Render + Neon)

Un seul service web (Render) sert l'API **et** le site compilé ; la base PostgreSQL est chez Neon.
Les deux offres gratuites suffisent pour la démo.

| Élément | Où | Réglage |
|---|---|---|
| Base PostgreSQL | Neon (neon.tech) | projet `anneessens`, région Frankfurt |
| Chargement de la base | depuis un Mac du groupe | `bash deploiement/charger-base-en-ligne.sh "<adresse Neon>"` |
| Service web | Render (render.com), « Web Service » relié au dépôt GitHub, branche `main` | Build : `npm run build` · Start : `npm start` |

Variables d'environnement du service Render :

| Variable | Valeur |
|---|---|
| `DATABASE_URL` | l'adresse de connexion Neon (`postgresql://…?sslmode=require`) |
| `JWT_SECRET` | une longue chaîne aléatoire |
| `NODE_ENV` | `production` |
| `PEPPOL_SIMU_INTEGRE` | `1` (la plateforme PEPPOL simulée tourne dans le même service) |

Points à connaître :
- L'offre gratuite de Render met le service en veille après 15 min sans visite : la première ouverture prend environ une minute.
- Chaque `git push` sur `main` redéploie le site automatiquement. La base, elle, ne change que si l'on relance le script de chargement (qui la remet à zéro avec le scénario du prof).
- L'envoi d'e-mails reste désactivé en ligne (pas de `EMAIL_USER` / `EMAIL_PASSWORD`) : les factures sont créées, l'e-mail n'est pas envoyé.
- Comptes de démo : `admin@omc.be`, `comptable@omc.be`, `jean.dupont@example.com` (mots de passe du README).
