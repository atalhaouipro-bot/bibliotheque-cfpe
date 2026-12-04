-- =========================================================
-- BIBLIOTHÈQUE CFPE : enregistrement de l'acceptation du règlement intérieur
-- À exécuter UNE fois dans Supabase > SQL Editor.
-- =========================================================

alter table public.profiles
  add column if not exists rules_accepted_at timestamptz,
  add column if not exists rules_version integer not null default 0;

-- Version du règlement : si vous modifiez le règlement, augmentez ce nombre
-- (Paramètres du site) pour que chacun doive l'accepter à nouveau.
insert into public.settings (key, value, label) values
  ('rules_version', 1, 'Version du règlement intérieur (augmentez ce nombre pour demander à tous de l''accepter à nouveau)')
on conflict (key) do nothing;

create or replace function public.accept_rules()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.';
  end if;
  update public.profiles
     set rules_accepted_at = now(),
         rules_version = public.setting('rules_version')
   where id = auth.uid() and status = 'active';
  perform public.log_activity('accept_rules', jsonb_build_object('version', public.setting('rules_version')));
end;
$$;

revoke all on function public.accept_rules() from public, anon;
grant execute on function public.accept_rules() to authenticated;

-- La vue des membres affiche aussi la date d'acceptation (colonne ajoutée à la fin).
create or replace view public.members_overview with (security_invoker = true) as
select p.id, p.email, p.full_name, p.phone, p.role, p.status, p.suspended_until, p.created_at,
       (select count(*) from public.loans l
         where l.member_id = p.id and l.returned_at is null) as active_loans,
       (select count(*) from public.loans l
         where l.member_id = p.id and l.returned_at is null and l.due_date < current_date) as overdue_loans,
       p.rules_accepted_at
from public.profiles p;

-- Contrôle : doit afficher la ligne rules_version avec la valeur 1.
select key, value from public.settings where key = 'rules_version';
