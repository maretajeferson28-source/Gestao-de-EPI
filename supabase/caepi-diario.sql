-- Registro da atualização diária do CAEPI (scripts/sync-caepi-to-supabase.mjs,
-- modo diário). Uma linha por execução; o e-mail da manhã (rotina.mjs) lê aqui
-- há quantos dias a base não atualiza. Guarda só os últimos 180 dias.
create table if not exists public.caepi_sync_log (
  id bigint generated always as identity primary key,
  em timestamptz not null default now(),
  resultado text not null check (resultado in ('atualizou','igual','falhou')),
  novos integer not null default 0,
  removidos integer not null default 0,
  prontuarios jsonb not null default '[]'::jsonb,
  mensagem text
);
create index if not exists caepi_sync_log_em_idx on public.caepi_sync_log (em desc);

alter table public.caepi_sync_log enable row level security;
revoke all on public.caepi_sync_log from anon, authenticated;
grant select on public.caepi_sync_log to authenticated;
grant all on public.caepi_sync_log to service_role;
drop policy if exists "caepi_sync_log_admin_ler" on public.caepi_sync_log;
create policy "caepi_sync_log_admin_ler" on public.caepi_sync_log
  for select to authenticated using (public.epi_admin_is_admin());

-- Leva validade e situação oficiais para os prontuários (só C.A.; os C.I. são
-- internos). Mesma escolha da consulta do app: a maior validade, depois a linha
-- mais nova. Só grava o que mudou; o Histórico registra pelo gatilho da tabela.
create or replace function public.caepi_atualiza_prontuarios()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_mudou jsonb;
begin
  with oficial as (
    select v.id, v.ca, v.data_validade as antes_validade, v.situacao as antes_situacao, o.data_validade, o.situacao
    from epi_variantes v
    cross join lateral (
      select r.data_validade, r.situacao
      from caepi_records r
      join caepi_datasets d on d.id = r.dataset_id and d.status = 'active'
      where r.ca = ltrim(regexp_replace(v.ca, '\D', '', 'g'), '0')
      order by r.data_validade desc nulls last, r.id desc
      limit 1
    ) o
    where v.ca ~ '^\s*[0-9.]+\s*$' and o.data_validade is not null and coalesce(o.situacao, '') <> ''
  ), gravou as (
    update epi_variantes v
       set data_validade = o.data_validade, situacao = o.situacao
      from oficial o
     where v.id = o.id
       and (v.data_validade is distinct from o.data_validade
            or upper(coalesce(v.situacao, '')) is distinct from upper(o.situacao))
    returning o.ca, o.antes_validade, o.antes_situacao, o.data_validade, o.situacao
  )
  select coalesce(jsonb_agg(jsonb_build_object('ca', ca, 'antes', antes_validade, 'antes_situacao', antes_situacao,
    'validade', data_validade, 'situacao', situacao) order by ca), '[]'::jsonb) into v_mudou from gravou;
  return v_mudou;
end;
$$;
revoke execute on function public.caepi_atualiza_prontuarios() from public, anon, authenticated;
grant execute on function public.caepi_atualiza_prontuarios() to service_role;
