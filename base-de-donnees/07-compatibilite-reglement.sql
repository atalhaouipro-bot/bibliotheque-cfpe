-- Bibliothèque CFPE — Complément de compatibilité du règlement intérieur
-- Migration additive et idempotente.
-- À exécuter après 06-administration-site.sql si le règlement doit être
-- versionné et accepté depuis l'application.

alter table public.profiles
  add column if not exists rules_version integer not null default 0,
  add column if not exists rules_accepted_at timestamptz;

insert into public.settings (key, value, label)
values ('rules_version', 1, 'Version du règlement intérieur')
on conflict (key) do nothing;

create or replace function public.accept_rules()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_version integer;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.';
  end if;

  select value into v_version
  from public.settings
  where key = 'rules_version';

  if v_version is null then
    raise exception 'La version du règlement intérieur n’est pas configurée.';
  end if;

  update public.profiles
  set rules_version = v_version,
      rules_accepted_at = now()
  where id = auth.uid()
    and status = 'active';

  if not found then
    raise exception 'Profil actif introuvable.';
  end if;
end;
$$;

revoke all on function public.accept_rules() from public, anon;
grant execute on function public.accept_rules() to authenticated;
