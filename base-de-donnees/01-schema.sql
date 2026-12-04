-- =========================================================
-- BIBLIOTHÈQUE CFPE — Schéma de la base de données (Supabase / PostgreSQL)
-- À exécuter UNE SEULE FOIS dans Supabase > SQL Editor.
-- Les règles du Règlement intérieur (Art. 6 et 9) sont appliquées
-- par la base elle-même : l'interface ne peut pas les contourner.
-- =========================================================

-- ---------------------------------------------------------
-- 1. PARAMÈTRES DU PRÊT (modifiables par l'administrateur)
-- ---------------------------------------------------------

create table public.settings (
  key   text primary key,
  value integer not null check (value >= 0),
  label text not null
);

insert into public.settings (key, value, label) values
  ('loan_days',       21, 'Durée du prêt, en jours (Art. 6 : 3 semaines)'),
  ('max_loans',        3, 'Documents empruntés en même temps (Art. 6)'),
  ('max_extensions',   1, 'Nombre de prolongations possibles (Art. 6)'),
  ('extension_days',  21, 'Durée d''une prolongation, en jours (Art. 6 : 3 semaines)'),
  ('suspension_days', 21, 'Suspension du droit de prêt après un retard, en jours (Art. 9 : 3 semaines)'),
  ('hold_days',        7, 'Durée de mise de côté d''un document réservé, en jours (à confirmer)'),
  ('max_reservations', 3, 'Réservations actives par emprunteur (à confirmer)');

-- ---------------------------------------------------------
-- 2. PROFILS (un profil par compte, créé automatiquement)
-- ---------------------------------------------------------

create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  email           text not null,
  full_name       text not null default '',
  phone           text,
  role            text not null default 'member'
                  check (role in ('member', 'librarian', 'admin')),
  status          text not null default 'pending'
                  check (status in ('pending', 'active', 'rejected')),
  suspended_until date,   -- date de reprise du droit de prêt (null = pas de suspension)
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 3. CATALOGUE : documents (titres) et exemplaires
-- ---------------------------------------------------------

create table public.documents (
  id         bigint generated always as identity primary key,
  cote       text not null unique,
  title      text not null,
  author     text,
  publisher  text,
  year       integer check (year between 1000 and 2100),
  year_text  text,                 -- année telle qu'écrite dans le catalogue (ex. « 2002-03 »)
  doc_type   text not null,        -- Livre, Revue, Livret / fiche pédagogique…
  language   text not null,        -- Français, Arabe, Anglais…
  theme      text,
  collection text,
  isbn       text,
  remarks    text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index documents_theme_idx on public.documents (theme);
create index documents_language_idx on public.documents (language);

create table public.copies (
  id          bigint generated always as identity primary key,
  document_id bigint not null references public.documents (id) on delete cascade,
  copy_no     integer not null,
  status      text not null default 'available'
              check (status in ('available', 'loaned', 'held', 'repair', 'lost')),
  unique (document_id, copy_no)
);

create index copies_document_idx on public.copies (document_id);

-- ---------------------------------------------------------
-- 4. PRÊTS ET RÉSERVATIONS
-- ---------------------------------------------------------

create table public.loans (
  id          bigint generated always as identity primary key,
  copy_id     bigint not null references public.copies (id),
  member_id   uuid   not null references public.profiles (id),
  loaned_at   date   not null default current_date,
  due_date    date   not null,
  returned_at date,
  extensions  integer not null default 0,
  loaned_by   uuid references public.profiles (id),
  returned_by uuid references public.profiles (id),
  note        text
);

-- Un exemplaire ne peut avoir qu'un seul prêt en cours.
create unique index loans_one_active_per_copy
  on public.loans (copy_id) where returned_at is null;
create index loans_member_idx on public.loans (member_id);

create table public.reservations (
  id          bigint generated always as identity primary key,
  document_id bigint not null references public.documents (id),
  member_id   uuid   not null references public.profiles (id),
  status      text   not null default 'waiting'
              check (status in ('waiting', 'ready', 'fulfilled', 'cancelled', 'expired')),
  created_at  timestamptz not null default now(),
  ready_at    date,
  expires_at  date,
  copy_id     bigint references public.copies (id)   -- exemplaire mis de côté
);

create unique index reservations_one_active_per_member
  on public.reservations (document_id, member_id)
  where status in ('waiting', 'ready');

-- ---------------------------------------------------------
-- 5. JOURNAL D'ACTIVITÉ
-- ---------------------------------------------------------

create table public.activity_log (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  actor   uuid,
  action  text not null,
  details jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------
-- 6. OUTILS INTERNES
-- ---------------------------------------------------------

create function public.setting(p_key text)
returns integer language sql stable security definer set search_path = public as $$
  select value from public.settings where key = p_key;
$$;

create function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active' and role in ('librarian', 'admin')
  );
$$;

create function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active' and role = 'admin'
  );
$$;

create function public.is_active_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and status = 'active'
  );
$$;

create function public.log_activity(p_action text, p_details jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.activity_log (actor, action, details) values (auth.uid(), p_action, p_details);
$$;

-- Libère un exemplaire : il est mis de côté pour la première réservation en attente,
-- sinon il redevient disponible.
create function public.release_copy(p_copy_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_doc bigint;
  v_res public.reservations%rowtype;
begin
  select document_id into v_doc from public.copies where id = p_copy_id for update;

  select * into v_res from public.reservations
  where document_id = v_doc and status = 'waiting'
  order by created_at, id
  limit 1
  for update;

  if found then
    update public.reservations
       set status = 'ready',
           ready_at = current_date,
           expires_at = current_date + public.setting('hold_days'),
           copy_id = p_copy_id
     where id = v_res.id;
    update public.copies set status = 'held' where id = p_copy_id;
  else
    update public.copies set status = 'available' where id = p_copy_id;
  end if;
end;
$$;

-- Création automatique du profil à l'inscription (compte « en attente »).
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    new.email,
    coalesce(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'phone'), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger documents_touch
  before update on public.documents
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------
-- 7. ACTIONS (appelées par l'application)
-- ---------------------------------------------------------

-- Prêt d'un document à un emprunteur (personnel uniquement).
create function public.lend_document(p_cote text, p_member uuid)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_member  public.profiles%rowtype;
  v_doc     public.documents%rowtype;
  v_copy    public.copies%rowtype;
  v_res     public.reservations%rowtype;
  v_has_res boolean := false;
  v_loan_id bigint;
  v_due     date;
begin
  if not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;

  select * into v_member from public.profiles where id = p_member for update;
  if not found or v_member.status <> 'active' then
    raise exception 'Ce compte emprunteur n''est pas actif.';
  end if;

  if v_member.suspended_until is not null and v_member.suspended_until > current_date then
    raise exception 'Emprunteur suspendu jusqu''au % (retard précédent).',
      to_char(v_member.suspended_until, 'DD/MM/YYYY');
  end if;

  if exists (select 1 from public.loans
             where member_id = p_member and returned_at is null and due_date < current_date) then
    raise exception 'Cet emprunteur a au moins un document en retard.';
  end if;

  if (select count(*) from public.loans
      where member_id = p_member and returned_at is null) >= public.setting('max_loans') then
    raise exception 'Limite atteinte : % documents empruntés en même temps.',
      public.setting('max_loans');
  end if;

  select * into v_doc from public.documents where cote = upper(btrim(p_cote));
  if not found then
    raise exception 'Cote inconnue : %.', p_cote;
  end if;

  if exists (select 1 from public.loans l join public.copies c on c.id = l.copy_id
             where l.member_id = p_member and l.returned_at is null and c.document_id = v_doc.id) then
    raise exception 'Cet emprunteur a déjà un exemplaire de ce document.';
  end if;

  -- L'exemplaire mis de côté pour cet emprunteur, sinon un exemplaire disponible.
  select * into v_res from public.reservations
  where document_id = v_doc.id and member_id = p_member and status = 'ready'
  for update;
  v_has_res := found;

  if v_has_res then
    select * into v_copy from public.copies where id = v_res.copy_id for update;
  else
    select * into v_copy from public.copies
    where document_id = v_doc.id and status = 'available'
    order by copy_no limit 1
    for update;
    if not found then
      raise exception 'Aucun exemplaire disponible pour la cote %.', v_doc.cote;
    end if;
  end if;

  v_due := current_date + public.setting('loan_days');

  insert into public.loans (copy_id, member_id, due_date, loaned_by)
  values (v_copy.id, p_member, v_due, auth.uid())
  returning id into v_loan_id;

  update public.copies set status = 'loaned' where id = v_copy.id;

  if v_has_res then
    update public.reservations set status = 'fulfilled' where id = v_res.id;
  end if;

  perform public.log_activity('loan', jsonb_build_object(
    'loan_id', v_loan_id, 'cote', v_doc.cote, 'member', p_member));

  return json_build_object('loan_id', v_loan_id, 'due_date', v_due, 'title', v_doc.title);
end;
$$;

-- Retour d'un document (personnel uniquement). Un retard suspend le droit de prêt (Art. 9).
create function public.return_loan(p_loan_id bigint)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_loan      public.loans%rowtype;
  v_late      boolean;
  v_suspended date;
begin
  if not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;

  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then
    raise exception 'Prêt introuvable.';
  end if;
  if v_loan.returned_at is not null then
    raise exception 'Ce document a déjà été rendu.';
  end if;

  update public.loans
     set returned_at = current_date, returned_by = auth.uid()
   where id = p_loan_id;

  v_late := current_date > v_loan.due_date;

  if v_late then
    update public.profiles
       set suspended_until = greatest(
             coalesce(suspended_until, current_date),
             current_date + public.setting('suspension_days'))
     where id = v_loan.member_id
     returning suspended_until into v_suspended;
  end if;

  perform public.release_copy(v_loan.copy_id);

  perform public.log_activity('return', jsonb_build_object(
    'loan_id', p_loan_id, 'late', v_late, 'member', v_loan.member_id));

  return json_build_object(
    'late', v_late,
    'days_late', greatest(current_date - v_loan.due_date, 0),
    'suspended_until', v_suspended);
end;
$$;

-- Prolongation (l'emprunteur lui-même ou le personnel).
create function public.extend_loan(p_loan_id bigint)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_loan public.loans%rowtype;
  v_doc  bigint;
  v_due  date;
begin
  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then
    raise exception 'Prêt introuvable.';
  end if;

  if not (public.is_staff() or (v_loan.member_id = auth.uid() and public.is_active_member())) then
    raise exception 'Vous ne pouvez pas prolonger ce prêt.';
  end if;

  if v_loan.returned_at is not null then
    raise exception 'Ce document a déjà été rendu.';
  end if;
  if v_loan.due_date < current_date then
    raise exception 'Ce document est en retard : il doit être rendu.';
  end if;
  if v_loan.extensions >= public.setting('max_extensions') then
    raise exception 'La prolongation a déjà été utilisée (Art. 6).';
  end if;

  select document_id into v_doc from public.copies where id = v_loan.copy_id;

  if exists (select 1 from public.reservations
             where document_id = v_doc
               and status in ('waiting', 'ready')
               and member_id <> v_loan.member_id) then
    raise exception 'Ce document est réservé par un autre usager : prolongation impossible (Art. 6).';
  end if;

  v_due := v_loan.due_date + public.setting('extension_days');

  update public.loans
     set due_date = v_due, extensions = extensions + 1
   where id = p_loan_id;

  perform public.log_activity('extend', jsonb_build_object('loan_id', p_loan_id, 'due_date', v_due));

  return json_build_object('due_date', v_due);
end;
$$;

-- Réservation : si un exemplaire est libre, il est mis de côté tout de suite ;
-- sinon l'emprunteur entre dans la file d'attente.
create function public.reserve_document(p_document_id bigint, p_member uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_member public.profiles%rowtype;
  v_copy   public.copies%rowtype;
  v_id     bigint;
  v_status text;
  v_expires date;
begin
  p_member := coalesce(p_member, auth.uid());

  if p_member is distinct from auth.uid() and not public.is_staff() then
    raise exception 'Action non autorisée.';
  end if;
  if not public.is_active_member() then
    raise exception 'Votre compte n''est pas encore actif.';
  end if;

  select * into v_member from public.profiles where id = p_member for update;
  if not found or v_member.status <> 'active' then
    raise exception 'Ce compte emprunteur n''est pas actif.';
  end if;
  if v_member.suspended_until is not null and v_member.suspended_until > current_date then
    raise exception 'Droit de prêt suspendu jusqu''au %.', to_char(v_member.suspended_until, 'DD/MM/YYYY');
  end if;

  if not exists (select 1 from public.documents where id = p_document_id) then
    raise exception 'Document introuvable.';
  end if;

  if exists (select 1 from public.loans l join public.copies c on c.id = l.copy_id
             where l.member_id = p_member and l.returned_at is null and c.document_id = p_document_id) then
    raise exception 'Vous avez déjà un exemplaire de ce document.';
  end if;

  if exists (select 1 from public.reservations
             where document_id = p_document_id and member_id = p_member
               and status in ('waiting', 'ready')) then
    raise exception 'Vous avez déjà réservé ce document.';
  end if;

  if (select count(*) from public.reservations
      where member_id = p_member and status in ('waiting', 'ready')) >= public.setting('max_reservations') then
    raise exception 'Limite atteinte : % réservations actives.', public.setting('max_reservations');
  end if;

  select * into v_copy from public.copies
  where document_id = p_document_id and status = 'available'
  order by copy_no limit 1
  for update;

  if found then
    v_status := 'ready';
    v_expires := current_date + public.setting('hold_days');
    insert into public.reservations (document_id, member_id, status, ready_at, expires_at, copy_id)
    values (p_document_id, p_member, 'ready', current_date, v_expires, v_copy.id)
    returning id into v_id;
    update public.copies set status = 'held' where id = v_copy.id;
  else
    v_status := 'waiting';
    insert into public.reservations (document_id, member_id, status)
    values (p_document_id, p_member, 'waiting')
    returning id into v_id;
  end if;

  perform public.log_activity('reserve', jsonb_build_object(
    'reservation_id', v_id, 'document_id', p_document_id, 'member', p_member, 'status', v_status));

  return json_build_object('reservation_id', v_id, 'status', v_status, 'expires_at', v_expires);
end;
$$;

-- Annulation d'une réservation (l'emprunteur lui-même ou le personnel).
create function public.cancel_reservation(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_res public.reservations%rowtype;
begin
  select * into v_res from public.reservations where id = p_id for update;
  if not found then
    raise exception 'Réservation introuvable.';
  end if;
  if not (public.is_staff() or v_res.member_id = auth.uid()) then
    raise exception 'Action non autorisée.';
  end if;
  if v_res.status not in ('waiting', 'ready') then
    raise exception 'Cette réservation n''est plus active.';
  end if;

  update public.reservations set status = 'cancelled' where id = p_id;

  if v_res.status = 'ready' and v_res.copy_id is not null then
    perform public.release_copy(v_res.copy_id);
  end if;

  perform public.log_activity('cancel_reservation', jsonb_build_object('reservation_id', p_id));
end;
$$;

-- Expire les réservations dont le délai de retrait est dépassé.
create function public.expire_holds()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_res public.reservations%rowtype;
  v_n   integer := 0;
begin
  if auth.uid() is not null and not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;

  for v_res in
    select * from public.reservations
    where status = 'ready' and expires_at < current_date
    order by id
    for update
  loop
    update public.reservations set status = 'expired' where id = v_res.id;
    if v_res.copy_id is not null then
      perform public.release_copy(v_res.copy_id);
    end if;
    v_n := v_n + 1;
  end loop;

  if v_n > 0 then
    perform public.log_activity('expire_holds', jsonb_build_object('count', v_n));
  end if;

  return v_n;
end;
$$;

-- Changement d'état d'un exemplaire : disponible, en réparation, perdu / retiré.
create function public.set_copy_status(p_copy_id bigint, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_copy public.copies%rowtype;
begin
  if not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;
  if p_status not in ('available', 'repair', 'lost') then
    raise exception 'État non valide.';
  end if;

  select * into v_copy from public.copies where id = p_copy_id for update;
  if not found then
    raise exception 'Exemplaire introuvable.';
  end if;
  if v_copy.status in ('loaned', 'held') then
    raise exception 'Impossible : cet exemplaire est emprunté ou mis de côté.';
  end if;

  if p_status = 'available' then
    perform public.release_copy(p_copy_id);
  else
    update public.copies set status = p_status where id = p_copy_id;
  end if;

  perform public.log_activity('copy_status', jsonb_build_object('copy_id', p_copy_id, 'status', p_status));
end;
$$;

-- Ajout d'un exemplaire à un document.
create function public.add_copy(p_document_id bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
begin
  if not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;
  if not exists (select 1 from public.documents where id = p_document_id) then
    raise exception 'Document introuvable.';
  end if;

  insert into public.copies (document_id, copy_no)
  select p_document_id, coalesce(max(copy_no), 0) + 1
  from public.copies where document_id = p_document_id
  returning id into v_id;

  perform public.log_activity('add_copy', jsonb_build_object('copy_id', v_id, 'document_id', p_document_id));
  return v_id;
end;
$$;

-- Validation / refus d'un compte (personnel). Seul un administrateur modifie un compte du personnel.
create function public.set_member_status(p_member uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_target public.profiles%rowtype;
begin
  if not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Statut non valide.';
  end if;

  select * into v_target from public.profiles where id = p_member for update;
  if not found then
    raise exception 'Compte introuvable.';
  end if;
  if v_target.role <> 'member' and not public.is_admin() then
    raise exception 'Seul un administrateur peut modifier ce compte.';
  end if;

  update public.profiles set status = p_status where id = p_member;
  perform public.log_activity('member_status', jsonb_build_object('member', p_member, 'status', p_status));
end;
$$;

-- Levée d'une suspension (personnel).
create function public.clear_suspension(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;
  update public.profiles set suspended_until = null where id = p_member;
  perform public.log_activity('clear_suspension', jsonb_build_object('member', p_member));
end;
$$;

-- Attribution d'un rôle (administrateur uniquement).
create function public.set_member_role(p_member uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_target public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Action réservée à un administrateur.';
  end if;
  if p_role not in ('member', 'librarian', 'admin') then
    raise exception 'Rôle non valide.';
  end if;

  select * into v_target from public.profiles where id = p_member for update;
  if not found then
    raise exception 'Compte introuvable.';
  end if;

  if v_target.role = 'admin' and p_role <> 'admin'
     and (select count(*) from public.profiles where role = 'admin' and status = 'active') <= 1 then
    raise exception 'Il doit rester au moins un administrateur actif.';
  end if;

  update public.profiles set role = p_role where id = p_member;
  perform public.log_activity('member_role', jsonb_build_object('member', p_member, 'role', p_role));
end;
$$;

-- Mise à jour de son propre profil.
create function public.update_my_profile(p_full_name text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.';
  end if;
  update public.profiles
     set full_name = coalesce(nullif(btrim(p_full_name), ''), full_name),
         phone = nullif(btrim(p_phone), '')
   where id = auth.uid();
end;
$$;

-- Chiffres du tableau de bord (personnel).
create function public.dashboard_stats()
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Action réservée au personnel de la bibliothèque.';
  end if;

  return json_build_object(
    'titles',            (select count(*) from public.documents),
    'copies',            (select count(*) from public.copies where status <> 'lost'),
    'available',         (select count(*) from public.copies where status = 'available'),
    'loaned',            (select count(*) from public.loans where returned_at is null),
    'overdue',           (select count(*) from public.loans where returned_at is null and due_date < current_date),
    'held',              (select count(*) from public.reservations where status = 'ready'),
    'waiting',           (select count(*) from public.reservations where status = 'waiting'),
    'pending_accounts',  (select count(*) from public.profiles where status = 'pending'),
    'suspended_members', (select count(*) from public.profiles where suspended_until > current_date)
  );
end;
$$;

-- ---------------------------------------------------------
-- 8. VUES (lecture)
-- ---------------------------------------------------------

-- Catalogue avec disponibilité (visible par les comptes actifs uniquement).
create view public.catalogue as
select d.*,
       coalesce(c.total, 0)     as copies_total,
       coalesce(c.available, 0) as copies_available,
       coalesce(r.waiting, 0)   as reservations_active
from public.documents d
left join (
  select document_id,
         count(*) filter (where status <> 'lost')     as total,
         count(*) filter (where status = 'available') as available
  from public.copies group by document_id
) c on c.document_id = d.id
left join (
  select document_id, count(*) as waiting
  from public.reservations where status in ('waiting', 'ready') group by document_id
) r on r.document_id = d.id
where public.is_active_member();

create view public.loans_detail with (security_invoker = true) as
select l.id, l.member_id, p.full_name, p.email,
       d.id as document_id, d.cote, d.title, d.author,
       c.copy_no, l.loaned_at, l.due_date, l.returned_at, l.extensions,
       (l.returned_at is null and l.due_date < current_date) as is_overdue,
       greatest(current_date - l.due_date, 0) as days_late
from public.loans l
join public.copies c on c.id = l.copy_id
join public.documents d on d.id = c.document_id
join public.profiles p on p.id = l.member_id;

create view public.reservations_detail with (security_invoker = true) as
select r.id, r.member_id, p.full_name, p.email,
       d.id as document_id, d.cote, d.title, d.author,
       r.status, r.created_at, r.ready_at, r.expires_at
from public.reservations r
join public.documents d on d.id = r.document_id
join public.profiles p on p.id = r.member_id;

create view public.members_overview with (security_invoker = true) as
select p.id, p.email, p.full_name, p.phone, p.role, p.status, p.suspended_until, p.created_at,
       (select count(*) from public.loans l
         where l.member_id = p.id and l.returned_at is null) as active_loans,
       (select count(*) from public.loans l
         where l.member_id = p.id and l.returned_at is null and l.due_date < current_date) as overdue_loans
from public.profiles p;

-- ---------------------------------------------------------
-- 9. SÉCURITÉ : RLS (chacun ne voit que ce qu'il a le droit de voir)
-- ---------------------------------------------------------

alter table public.settings     enable row level security;
alter table public.profiles     enable row level security;
alter table public.documents    enable row level security;
alter table public.copies       enable row level security;
alter table public.loans        enable row level security;
alter table public.reservations enable row level security;
alter table public.activity_log enable row level security;

create policy settings_read  on public.settings for select to authenticated using (public.is_active_member());
create policy settings_write on public.settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_staff());

create policy documents_read   on public.documents for select to authenticated using (public.is_active_member());
create policy documents_insert on public.documents for insert to authenticated with check (public.is_staff());
create policy documents_update on public.documents for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy documents_delete on public.documents for delete to authenticated using (public.is_admin());

create policy copies_read on public.copies for select to authenticated using (public.is_active_member());

create policy loans_read on public.loans for select to authenticated
  using (member_id = auth.uid() or public.is_staff());

create policy reservations_read on public.reservations for select to authenticated
  using (member_id = auth.uid() or public.is_staff());

create policy activity_read on public.activity_log for select to authenticated using (public.is_staff());

-- Droits d'accès aux tables : le strict nécessaire.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.settings, public.profiles, public.copies, public.loans,
                public.reservations, public.activity_log to authenticated;
grant select, insert, update, delete on public.documents to authenticated;
grant update on public.settings to authenticated;
grant select on public.catalogue, public.loans_detail, public.reservations_detail,
                public.members_overview to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Droits d'exécution des fonctions : jamais pour les visiteurs non connectés.
do $$
declare f record;
begin
  for f in select oid::regprocedure as sig from pg_proc where pronamespace = 'public'::regnamespace loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

grant execute on function
  public.setting(text), public.is_staff(), public.is_admin(), public.is_active_member(),
  public.lend_document(text, uuid), public.return_loan(bigint), public.extend_loan(bigint),
  public.reserve_document(bigint, uuid), public.cancel_reservation(bigint),
  public.expire_holds(), public.set_copy_status(bigint, text), public.add_copy(bigint),
  public.set_member_status(uuid, text), public.clear_suspension(uuid),
  public.set_member_role(uuid, text), public.update_my_profile(text, text),
  public.dashboard_stats()
to authenticated;

-- =========================================================
-- APRÈS L'INSCRIPTION DE TON COMPTE (page d'inscription de la plateforme),
-- exécute ceci UNE fois pour devenir administrateur :
--
--   update public.profiles
--      set role = 'admin', status = 'active'
--    where email = 'TON-ADRESSE-EMAIL';
-- =========================================================
