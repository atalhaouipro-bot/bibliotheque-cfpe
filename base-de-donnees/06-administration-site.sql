-- Bibliothèque CFPE — CMS administratif
-- Migration additive : ne modifie ni ne supprime les tables métier existantes.
-- À exécuter une seule fois dans Supabase > SQL Editor.

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.site_settings(key, value)
values ('main', jsonb_build_object(
  'site_name', 'Bibliothèque CFPE',
  'tagline', 'Catalogue, réservation et suivi des prêts',
  'logo_url', '',
  'primary_color', '#1F3864',
  'accent_color', '#2E75B6',
  'background_color', '#F4F6FA'
))
on conflict (key) do nothing;

create table if not exists public.site_pages (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  content text not null default '',
  published boolean not null default false,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.site_navigation (
  id bigint generated always as identity primary key,
  route_key text unique,
  label text not null,
  href text not null,
  sort_order integer not null default 0,
  visible boolean not null default true,
  created_at timestamptz not null default now(),
  constraint site_navigation_href_check check (href ~ '^(#/[a-zA-Z0-9_/?=&%-]+|https://[^[:space:]]+)$')
);

insert into public.site_navigation(route_key, label, href, sort_order, visible) values
 ('catalogue','Catalogue','#/catalogue',10,true),
 ('mes-prets','Mes prêts','#/mes-prets',20,true),
 ('mes-reservations','Mes réservations','#/mes-reservations',30,true),
 ('profil','Mon profil','#/profil',40,true),
 ('reglement','Règlement','#/reglement',50,true),
 ('tableau','Tableau de bord','#/tableau',60,true),
 ('prets','Prêts / retours','#/prets',70,true),
 ('reservations','Réservations','#/reservations',80,true),
 ('membres','Membres','#/membres',90,true),
 ('ajouter','Ajouter un document','#/ajouter',100,true),
 ('parametres','Paramètres du prêt','#/parametres',110,true),
 ('journal','Journal','#/journal',120,true)
on conflict (route_key) do nothing;

create table if not exists public.site_rules (
  id bigint generated always as identity primary key,
  section_title text not null,
  article_number integer not null unique,
  content text not null,
  sort_order integer not null default 0
);

insert into public.site_rules(section_title, article_number, content, sort_order) values
 ('I. Dispositions générales',1,'La bibliothèque CFPE est un service chargé de contribuer aux loisirs, à l''information, à la recherche documentaire, à l''éducation permanente et à l''activité culturelle des collaborateurs du centre.',10),
 ('I. Dispositions générales',2,'L''accès à la bibliothèque et la consultation des documents sont libres et ouverts à tous. Il suffit de contacter les personnes chargées de l’organisation et la gestion de la bibliothèque pour qu’elles puissent noter chaque activité en lien avec les ouvrages.',20),
 ('I. Dispositions générales',3,'Tous les collaborateurs du centre sont invités à contribuer à la gestion de la bibliothèque.',30),
 ('II. Prêt',4,'Tout prêt se fait sous la responsabilité de l''emprunteur. En coordination avec les personnes de l’organisation et la gestion de la bibliothèque.',40),
 ('II. Prêt',5,'Les ouvrages et documents de la bibliothèque peuvent être prêtée à domicile sous la responsabilité de l''emprunteur.',50),
 ('II. Prêt',6,'L''emprunteur peut emprunter 3 documents à la fois pour une durée de 3 semaines. Le prêt peut être prolongé 1 fois pour 3 semaines à condition que les documents n''aient pas été réservés par un autre usager.',60),
 ('II. Prêt',7,'L''emprunteur effectue ses demandes (recherche, réservation, prolongation) directement sur le site de la bibliothèque, après y avoir créé son compte. Les collaborateurs disposant d''une adresse e-mail professionnelle @fmps.ma accèdent au site en tant qu''emprunteurs, après confirmation de leur adresse e-mail.',70),
 ('III. Recommandations et interdictions',8,'II est demandé à l’usager de prendre soin des documents empruntés et du matériel mis à leur disposition.',80),
 ('III. Recommandations et interdictions',9,'En cas de retard dans la restitution des documents empruntés, l''emprunteur ne pourra plus emprunter de documents qu’après 3 semaines de suspension.',90),
 ('III. Recommandations et interdictions',10,'En cas de perte ou de détérioration grave d''un document, l’usager doit assurer son remplacement ou le remboursement de sa valeur de rachat.',100),
 ('III. Recommandations et interdictions',11,'Les documents sont exclusivement prêtés pour un usage privé, réservé au centre CFPE. Toute diffusion publique des documents est interdite. Les documents de la bibliothèque ne peuvent être ni vendus ni partagés.',110),
 ('III. Recommandations et interdictions',12,'Les lecteurs sont tenus de respecter le calme à l''intérieur des locaux de la bibliothèque.',120),
 ('IV. Application du règlement',13,'Tout le staff du centre s''engage à se conformer au présent règlement.',130),
 ('IV. Application du règlement',14,'Des infractions graves au règlement ou des négligences répétées peuvent entraîner la suspension temporaire du droit au prêt.',140),
 ('IV. Application du règlement',15,'Les utilisateurs de la bibliothèque sont chargés, sous la gestion et l’organisation des personnes chargées de l’organisation de la bibliothèque, de l''application du présent règlement dont un exemplaire est affiché en permanence dans la bibliothèque.',150)
on conflict (article_number) do nothing;

alter table public.site_settings enable row level security;
alter table public.site_pages enable row level security;
alter table public.site_navigation enable row level security;
alter table public.site_rules enable row level security;

drop policy if exists site_settings_read on public.site_settings;
create policy site_settings_read on public.site_settings for select to authenticated
  using (public.is_active_member());
drop policy if exists site_settings_admin on public.site_settings;
create policy site_settings_admin on public.site_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists site_pages_read on public.site_pages;
create policy site_pages_read on public.site_pages for select to authenticated
  using (published = true or public.is_admin());
drop policy if exists site_pages_admin on public.site_pages;
create policy site_pages_admin on public.site_pages for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists site_navigation_read on public.site_navigation;
create policy site_navigation_read on public.site_navigation for select to authenticated
  using (public.is_active_member());
drop policy if exists site_navigation_admin on public.site_navigation;
create policy site_navigation_admin on public.site_navigation for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists site_rules_read on public.site_rules;
create policy site_rules_read on public.site_rules for select to authenticated
  using (public.is_active_member());
drop policy if exists site_rules_admin on public.site_rules;
create policy site_rules_admin on public.site_rules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.site_settings, public.site_pages,
  public.site_navigation, public.site_rules to authenticated;
grant usage, select on sequence public.site_navigation_id_seq to authenticated;
grant usage, select on sequence public.site_rules_id_seq to authenticated;

-- Espace Storage pour les logos et images de pages.
insert into storage.buckets(id, name, public)
values ('site-assets', 'site-assets', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists site_assets_public_read on storage.objects;
create policy site_assets_public_read on storage.objects for select
  using (bucket_id = 'site-assets');
drop policy if exists site_assets_admin_insert on storage.objects;
create policy site_assets_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'site-assets' and public.is_admin());
drop policy if exists site_assets_admin_update on storage.objects;
create policy site_assets_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'site-assets' and public.is_admin())
  with check (bucket_id = 'site-assets' and public.is_admin());
drop policy if exists site_assets_admin_delete on storage.objects;
create policy site_assets_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-assets' and public.is_admin());

-- Le propriétaire du site peut lire et modifier la configuration. Les politiques RLS
-- ci-dessus limitent toute écriture au rôle admin actif déjà défini par le projet.
