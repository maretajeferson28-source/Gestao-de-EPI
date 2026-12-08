-- Editar check-list lançado do papel (só administrador).
-- Mesmo salvar de sempre: se o id já existe e o check-list é do papel, troca
-- os dados e os itens em vez de criar outro. Check-list do celular não se edita.
-- A bolsa continua opcional (folha sem número de bolsa).

create or replace function public.epi_salvar_checklist(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_papel boolean := coalesce(p->>'origem', '') = 'papel';
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_data date := v_hoje;
  v_nome text;
  v_existe public.checklists_epi;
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
  select * into v_existe from public.checklists_epi where id = v_id;
  if v_existe.id is not null and (not v_papel or v_existe.origem <> 'papel') then
    raise exception 'Só dá para editar check-list lançado do papel.' using errcode = '42501';
  end if;
  select * into v_colab from public.colaboradores where id = nullif(p->>'colaborador_id', '')::uuid;
  v_nome := coalesce(v_colab.nome, case when v_papel then nullif(regexp_replace(trim(coalesce(p->>'motorista_nome', '')), '\s+', ' ', 'g'), '') end);
  if v_nome is null then raise exception 'Escolha o motorista.'; end if;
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

  if v_existe.id is not null then
    update public.checklists_epi set data = v_data, colaborador_id = v_colab.id, motorista_nome = v_nome,
        bolsa_id = v_bolsa.id, numero_bolsa = lpad(v_bolsa.numero::text, 2, '0'),
        responsavel_nome = trim(p->>'responsavel_nome'), observacoes = nullif(trim(coalesce(p->>'observacoes', '')), '')
      where id = v_id;
    delete from public.checklists_epi_itens where checklist_id = v_id;
  else
    insert into public.checklists_epi(id, data, origem, colaborador_id, motorista_nome, bolsa_id, numero_bolsa, responsavel_nome, observacoes,
        assinatura_responsavel_path, assinatura_motorista_path)
      values (v_id, v_data, case when v_papel then 'papel' else 'celular' end, v_colab.id, v_nome, v_bolsa.id,
        coalesce(lpad(v_bolsa.numero::text, 2, '0'), nullif(trim(coalesce(p->>'numero_bolsa', '')), '')),
        trim(p->>'responsavel_nome'), nullif(trim(coalesce(p->>'observacoes', '')), ''),
        nullif(p->>'assinatura_responsavel_path', ''), nullif(p->>'assinatura_motorista_path', ''));
  end if;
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
