-- Avisos por e-mail (Administração): configuração de cada aviso automático e
-- registro de cada envio. O servidor do app (infra/railway/app/rotina.mjs) lê
-- a configuração e grava os envios com a chave de serviço; no app, só
-- administrador vê e altera.
--   avisos_config.config: parâmetros do aviso (envio, conteúdo, visual e textos).
--   Sem linha (ou com campo faltando), vale o padrão do servidor.
create table if not exists public.avisos_config (
  tipo text primary key check (tipo in ('estoque','cas','resumo')),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table if not exists public.avisos_envios (
  id bigint generated always as identity primary key,
  tipo text not null,
  enviado_em timestamptz not null default now(),
  para text[] not null default '{}',
  assunto text,
  teste boolean not null default false,
  ok boolean not null default true,
  erro text
);
create index if not exists avisos_envios_tipo_idx on public.avisos_envios (tipo, enviado_em desc);

alter table public.avisos_config enable row level security;
alter table public.avisos_envios enable row level security;

drop policy if exists "avisos_config_admin_ler" on public.avisos_config;
create policy "avisos_config_admin_ler" on public.avisos_config
  for select to authenticated using (public.epi_admin_is_admin());
drop policy if exists "avisos_config_admin_criar" on public.avisos_config;
create policy "avisos_config_admin_criar" on public.avisos_config
  for insert to authenticated with check (public.epi_admin_is_admin());
drop policy if exists "avisos_config_admin_alterar" on public.avisos_config;
create policy "avisos_config_admin_alterar" on public.avisos_config
  for update to authenticated using (public.epi_admin_is_admin()) with check (public.epi_admin_is_admin());

drop policy if exists "avisos_envios_admin_ler" on public.avisos_envios;
create policy "avisos_envios_admin_ler" on public.avisos_envios
  for select to authenticated using (public.epi_admin_is_admin());

revoke all on public.avisos_config, public.avisos_envios from anon;
grant select, insert, update on public.avisos_config to authenticated;
grant select on public.avisos_envios to authenticated;
grant all on public.avisos_config, public.avisos_envios to service_role;

-- Quem salvou e quando: o banco preenche, o app não escolhe.
create or replace function public.avisos_config_carimbo()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists avisos_config_carimbo on public.avisos_config;
create trigger avisos_config_carimbo before insert or update on public.avisos_config
  for each row execute function public.avisos_config_carimbo();

notify pgrst, 'reload schema';
