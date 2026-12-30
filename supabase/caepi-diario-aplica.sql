\set ON_ERROR_STOP on
-- Atualização diária: mexe só nas linhas que mudaram, dentro da base ativa.
-- Não cria segunda cópia, então o banco e o disco não incham. Tudo numa
-- transação: se algo falhar, a base continua exatamente como estava.
begin;
set local statement_timeout = '5min';
set local lock_timeout = '10s';

select pg_try_advisory_xact_lock(hashtext('caepi_import_dataset')) as travou \gset
\if :travou
\else
  do $$ begin raise exception 'Outra importação CAEPI está em andamento'; end $$;
\endif

-- A base tem que ser a mesma que foi comparada.
select exists(
  select 1 from public.caepi_datasets
  where id = :'dataset_id'::uuid and status = 'active' and source_hash = :'hash_anterior' for update
) as mesma_base \gset
\if :mesma_base
\else
  do $$ begin raise exception 'A base CAEPI ativa mudou durante a comparação'; end $$;
\endif

create temp table caepi_sai (record_hash text primary key) on commit drop;
\copy caepi_sai from '__SAI_PATH__' with (format csv);
delete from public.caepi_records r using caepi_sai s
 where r.dataset_id = :'dataset_id'::uuid and r.record_hash = s.record_hash;

\copy public.caepi_records (dataset_id, record_hash, ca, data_validade, situacao, fabricante, cnpj, equipamento, descricao, marca, referencia, norma, laudos, raw) from '__CSV_PATH__' with (format csv, header true, encoding 'UTF8');

select count(*) = :'total_rows'::bigint and count(distinct ca) = :'distinct_cas'::bigint as confere
  from public.caepi_records where dataset_id = :'dataset_id'::uuid \gset
\if :confere
\else
  do $$ begin raise exception 'Contagem CAEPI não bateu com o arquivo oficial'; end $$;
\endif

update public.caepi_datasets
   set source_hash = :'source_hash', source_type = :'source_type', source_url = :'source_url',
       total_rows = :'total_rows'::integer, distinct_cas = :'distinct_cas'::integer,
       ignored_rows = :'ignored_rows'::integer, archive_bytes = :'archive_bytes'::bigint, txt_bytes = :'txt_bytes'::bigint,
       metadata = :'metadata'::jsonb, completed_at = now()
 where id = :'dataset_id'::uuid;

insert into public.caepi_sync_log (resultado, novos, removidos, prontuarios)
select case when :'novos'::integer + :'removidos'::integer = 0 then 'igual' else 'atualizou' end,
       :'novos'::integer, :'removidos'::integer, public.caepi_atualiza_prontuarios()
returning resultado, novos, removidos, prontuarios;
delete from public.caepi_sync_log where em < now() - interval '180 days';

__FIM__;
