# Site de la Bibliothèque CFPE : mise en ligne

Ce dossier contient le site complet (4 fichiers : index.html, style.css, app.js, config.js).
Il n'y a rien à installer ni à compiler.

## 1. Relier le site à votre base Supabase
1. Dans Supabase : Project Settings > API. Copiez l'URL du projet et la clé "publishable" (ou "anon").
2. Ouvrez `config.js` avec le Bloc-notes et remplacez les deux valeurs entre guillemets. Enregistrez.
   (Ne mettez jamais la clé "service_role".)

## 2. Réglages Supabase (une seule fois)
- Authentication > Providers > Email : décochez "Confirm email".
  Les nouveaux comptes sont de toute façon validés à la main par la bibliothèque,
  et l'envoi d'e-mails gratuit de Supabase est très limité.
- Authentication > URL Configuration : mettez l'adresse du site (étape 3) dans "Site URL"
  (nécessaire pour le lien « mot de passe oublié »).

## 3. Mettre le site en ligne (gratuit)
Option la plus simple : Netlify.
1. Allez sur app.netlify.com/drop (créez un compte gratuit si besoin).
2. Glissez-déposez le DOSSIER contenant les 4 fichiers.
3. Netlify donne une adresse (https://xxxx.netlify.app). Vous pouvez la renommer dans Site settings.
Autres options équivalentes : Cloudflare Pages ou GitHub Pages.

## 4. Premier test
1. Ouvrez l'adresse, connectez-vous avec votre compte administrateur : vous arrivez sur le Tableau de bord.
2. Créez un 2e compte (autre e-mail) via « Créer un compte » : il apparaît dans « Comptes à valider ».
3. Validez-le, puis faites un prêt de test (Prêts / retours) et un retour.

## Rôles
- Emprunteur : catalogue, recherche, réservation, prolongation, historique.
- Bibliothécaire : + tableau de bord, prêts/retours, réservations, membres, ajout et modification de documents.
- Administrateur : + rôles des comptes, paramètres du prêt, journal.
Pour nommer un bibliothécaire : Membres > colonne Rôle (administrateur uniquement).

## À savoir
- Le catalogue n'est visible qu'après connexion et validation du compte.
- Un projet Supabase gratuit se met en pause après environ 7 jours sans aucune visite : il se réactive depuis le tableau de bord Supabase.
