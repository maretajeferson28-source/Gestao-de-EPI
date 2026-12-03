-- Check-list lançado do papel, pelo painel do PC (só administrador).
-- A folha já foi assinada no papel: as assinaturas no app ficam opcionais
-- e a data é a da folha. O que vem do celular continua exigindo as duas.

alter table public.checklists_epi alter column assinatura_responsavel_path drop not null;
alter table public.checklists_epi alter column assinatura_motorista_path drop not null;
alter table public.checklists_epi add column if not exists origem text not null default 'celular';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'checklists_epi_origem_check') then
    alter table public.checklists_epi add constraint checklists_epi_origem_check check (origem in ('celular', 'papel'));
  end if;
end $$;

create or replace function public.epi_salvar_checklist(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_papel boolean := coalesce(p->>'origem', '') = 'papel';
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_data date := v_hoje;
  v_colab public.colaboradores; v_bolsa public.bolsas_epi; v_item jsonb; v_ordem int := 0;
begin
  if auth.uid() is null or not epi_private.pode_algum('{checklist.consultar}') then
    raise exception 'Você não tem permissão para fazer check-list.' using errcode = '42501';
  end if;
  if v_papel then
    if not epi_private.is_admin() then
      raise exception 'Só o administrador lança check-list do papel.' using errcode = '42501';
    end if;
    v_data := nullif(p->>'data', '')::date;
    if v_data is null then raise exception 'Falta a data da folha.'; end if;
    if v_data > v_hoje then raise exception 'A data da folha não pode ser no futuro.'; end if;
  end if;
  select * into v_colab from public.colaboradores where id = nullif(p->>'colaborador_id', '')::uuid;
  if v_colab.id is null then raise exception 'Escolha o motorista.'; end if;
  if nullif(p->>'bolsa_id', '') is not null then
    select * into v_bolsa from public.bolsas_epi where id = (p->>'bolsa_id')::uuid;
    if v_bolsa.id is null then raise exception 'Bolsa não encontrada.'; end if;
  end if;
  if coalesce(trim(p->>'responsavel_nome'), '') = '' then raise exception 'Falta o nome do responsável.'; end if;
  if not v_papel then
    if coalesce(p->>'assinatura_responsavel_path', '') = '' then raise exception 'Falta a assinatura do responsável.'; end if;
    if coalesce(p->>'assinatura_motorista_path', '') = '' then raise exception 'Falta a assinatura do motorista.'; end if;
  end if;
  if jsonb_typeof(p->'itens') <> 'array' or jsonb_array_length(p->'itens') = 0 then raise exception 'O check-list está sem itens.'; end if;

  insert into public.checklists_epi(id, data, origem, colaborador_id, motorista_nome, bolsa_id, numero_bolsa, responsavel_nome, observacoes,
      assinatura_responsavel_path, assinatura_motorista_path)
    values (v_id, v_data, case when v_papel then 'papel' else 'celular' end, v_colab.id, v_colab.nome, v_bolsa.id,
      coalesce(lpad(v_bolsa.numero::text, 2, '0'), nullif(trim(coalesce(p->>'numero_bolsa', '')), '')),
      trim(p->>'responsavel_nome'), nullif(trim(coalesce(p->>'observacoes', '')), ''),
      nullif(p->>'assinatura_responsavel_path', ''), nullif(p->>'assinatura_motorista_path', ''));
  for v_item in select * from jsonb_array_elements(p->'itens') loop
    if coalesce(trim(v_item->>'descricao'), '') = '' then continue; end if;
    if coalesce(v_item->>'condicao', '') not in ('ok', 'trocar', 'na') then
      raise exception 'Marque OK, Trocar ou N/A em %.', v_item->>'descricao';
    end if;
    insert into public.checklists_epi_itens(checklist_id, ordem, descricao, extra, observacao, ca, quantidade, condicao)
      values (v_id, v_ordem, trim(v_item->>'descricao'), coalesce((v_item->>'extra')::boolean, false),
        nullif(trim(coalesce(v_item->>'observacao', '')), ''), nullif(trim(coalesce(v_item->>'ca', '')), ''),
        nullif(replace(v_item->>'quantidade', ',', '.'), '')::numeric, v_item->>'condicao');
    v_ordem := v_ordem + 1;
  end loop;
  return v_id;
end;
$$;
revoke all on function public.epi_salvar_checklist(jsonb) from public, anon;
grant execute on function public.epi_salvar_checklist(jsonb) to authenticated;

notify pgrst, 'reload schema';
