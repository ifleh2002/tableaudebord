# Tableau de bord — Projets IA

Suivi des projets menés sur Claude, ChatGPT / Codex, Gemini et Google AI Studio (plus les dépôts GitHub).

- Site statique (HTML / CSS / JS, d3 v7, supabase-js v2), sans étape de build.
- Données : table `projets_ia` du projet Supabase `hlpviuaaamahxtuqweux` (dépôt `ifleh2002/tableaudebord`), protégée par RLS (lecture/écriture réservées aux e-mails listés dans `public.admins`).
- Hébergement : Vercel, protégé par l'authentification Vercel.

## Développement local

```sh
npx serve .
```

## Autoriser un compte

Après avoir créé l'accès depuis la page de connexion et confirmé l'e-mail :

```sql
insert into public.admins (email) values ('votre@email.com');
```
