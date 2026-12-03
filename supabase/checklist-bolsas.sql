-- Bolsas de EPI dos motoristas (o controle que existia no Excel).
-- Cada bolsa tem número e dono. A próxima inspeção é a última avaliação
-- + 60 dias + 7 de tolerância (mesma conta da planilha). A última avaliação
-- é o check-list mais novo feito no app; antes disso vale a data do papel
-- (ultima_avaliacao_papel), importada da planilha.
-- Só CRIA coisas novas e troca a função de gravar o check-list.

create table if not exists public.bolsas_epi (
  id uuid primary key default gen_random_uuid(),
  numero integer not null unique check (numero > 0),
  colaborador_id uuid references public.colaboradores(id) on delete set null,
  ultima_avaliacao_papel date,
  nome_planilha text,
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bolsas_epi_colab_idx on public.bolsas_epi(colaborador_id);

alter table public.bolsas_epi enable row level security;
revoke all on public.bolsas_epi from public, anon, authenticated;
grant select on public.bolsas_epi to authenticated;
grant insert, update, delete on public.bolsas_epi to authenticated;
grant all on public.bolsas_epi to service_role;
-- Quem faz check-list precisa ver as bolsas para escolher; só o administrador mexe.
drop policy if exists leitura on public.bolsas_epi;
create policy leitura on public.bolsas_epi for select to authenticated
  using ((select epi_private.pode_algum('{checklist.consultar}')));
drop policy if exists admin_escrita on public.bolsas_epi;
create policy admin_escrita on public.bolsas_epi for all to authenticated
  using ((select epi_private.is_admin())) with check ((select epi_private.is_admin()));

alter table public.checklists_epi add column if not exists bolsa_id uuid references public.bolsas_epi(id) on delete set null;
create index if not exists checklists_epi_bolsa_idx on public.checklists_epi(bolsa_id, data desc);

-- Mesma gravação de antes; agora aceita "bolsa_id" e copia o número da bolsa.
create or replace function public.epi_salvar_checklist(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_colab public.colaboradores; v_bolsa public.bolsas_epi; v_item jsonb; v_ordem int := 0;
begin
  if auth.uid() is null or not epi_private.pode_algum('{checklist.consultar}') then
    raise exception 'Você não tem permissão para fazer check-list.' using errcode = '42501';
  end if;
  select * into v_colab from public.colaboradores where id = nullif(p->>'colaborador_id', '')::uuid;
  if v_colab.id is null then raise exception 'Escolha o motorista.'; end if;
  if nullif(p->>'bolsa_id', '') is not null then
    select * into v_bolsa from public.bolsas_epi where id = (p->>'bolsa_id')::uuid;
    if v_bolsa.id is null then raise exception 'Bolsa não encontrada.'; end if;
  end if;
  if coalesce(trim(p->>'responsavel_nome'), '') = '' then raise exception 'Falta o nome do responsável.'; end if;
  if coalesce(p->>'assinatura_responsavel_path', '') = '' then raise exception 'Falta a assinatura do responsável.'; end if;
  if coalesce(p->>'assinatura_motorista_path', '') = '' then raise exception 'Falta a assinatura do motorista.'; end if;
  if jsonb_typeof(p->'itens') <> 'array' or jsonb_array_length(p->'itens') = 0 then raise exception 'O check-list está sem itens.'; end if;

  insert into public.checklists_epi(id, colaborador_id, motorista_nome, bolsa_id, numero_bolsa, responsavel_nome, observacoes,
      assinatura_responsavel_path, assinatura_motorista_path)
    values (v_id, v_colab.id, v_colab.nome, v_bolsa.id,
      coalesce(lpad(v_bolsa.numero::text, 2, '0'), nullif(trim(coalesce(p->>'numero_bolsa', '')), '')),
      trim(p->>'responsavel_nome'), nullif(trim(coalesce(p->>'observacoes', '')), ''),
      p->>'assinatura_responsavel_path', p->>'assinatura_motorista_path');
  for v_item in select * from jsonb_array_elements(p->'itens') loop
    if coalesce(trim(v_item->>'descricao'), '') = '' then continue; end if;
    if coalesce(v_item->>'condicao', '') not in ('ok', 'trocar', 'na') then
      raise exception 'Marque OK, Trocar ou N/A em %.', v_item->>'descricao';
    end if;
    insert into public.checklists_epi_itens(checklist_id, ordem, descricao, extra, observacao, ca, quantidade, condicao)
      values (v_id, v_ordem, trim(v_item->>'descricao'), coalesce((v_item->>'extra')::boolean, false),
        nullif(trim(coalesce(v_item->>'observacao', '')), ''), nullif(trim(coalesce(v_item->>'ca', '')), ''),
        nullif(v_item->>'quantidade', '')::numeric, v_item->>'condicao');
    v_ordem := v_ordem + 1;
  end loop;
  return v_id;
end;
$$;
revoke all on function public.epi_salvar_checklist(jsonb) from public, anon;
grant execute on function public.epi_salvar_checklist(jsonb) to authenticated;

notify pgrst, 'reload schema';
