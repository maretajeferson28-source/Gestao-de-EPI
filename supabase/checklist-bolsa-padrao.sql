-- Check-list pela bolsa padrão: cada item já vem com o EPI, o C.A. e a
-- quantidade que a bolsa precisa ter. Ao concluir (epi_concluir_checklist), o
-- que faltou, venceu ou estragou vira uma entrega na fila, igual à do Programar.
-- Só CRIA coisas novas: as tabelas e funções que já existem não mudam.
begin;

create table if not exists public.bolsa_padrao (
  id uuid primary key default gen_random_uuid(),
  ordem integer not null default 0,
  nome text not null unique,
  epi_id uuid not null references public.epis(id) on delete restrict,
  variante_id uuid references public.epi_variantes(id) on delete set null,
  quantidade integer not null check (quantidade between 1 and 50),
  pede_tamanho boolean not null default false,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.bolsa_padrao enable row level security;
revoke all on public.bolsa_padrao from public, anon, authenticated;
grant select, insert, update, delete on public.bolsa_padrao to authenticated;
grant all on public.bolsa_padrao to service_role;
drop policy if exists leitura on public.bolsa_padrao;
create policy leitura on public.bolsa_padrao for select to authenticated
  using ((select epi_private.pode_algum('{checklist.consultar}')));
drop policy if exists admin_escrita on public.bolsa_padrao;
create policy admin_escrita on public.bolsa_padrao for all to authenticated
  using ((select epi_private.is_admin())) with check ((select epi_private.is_admin()));

insert into public.bolsa_padrao(ordem, nome, epi_id, variante_id, quantidade, pede_tamanho)
select x.ordem, x.nome, e.id, v.id, x.qtd, x.tam
  from (values
    (1, 'Protetor auricular', 'Protetor Auricular', '11512', 2, false),
    (2, 'Capacete', 'Capacete de Segurança', '31469', 1, false),
    (3, 'Óculos de segurança', 'Óculos de Segurança', '26127', 1, false),
    (4, 'Óculos de ampla visão', 'Óculos de Ampla Visão', '44957', 1, false),
    (5, 'Bota de borracha', 'Bota de Chuva', '32169', 1, true),
    (6, 'Luva de PVC', 'Luva de Segurança', '36581', 2, true),
    (7, 'Máscara panorâmica', 'Máscara Panorâmica', '36729', 1, false),
    (8, 'Filtro', 'Filtros VO/GA', 'CI-0004', 4, false),
    (9, 'Macacão', 'Macacão de Segurança', '20662', 2, true),
    (10, 'Cinto trava queda', 'Cinto Trava Queda', '50903', 1, false),
    (11, 'Colete refletivo', 'Colete Refletivo', 'CI-0005', 1, true),
    (12, 'Fita zebrada', 'Fita Zebrada', 'CI-0009', 1, false),
    (13, 'Lanterna com pilhas', 'Lanterna', 'CI-0007', 1, false),
    (14, 'Suporte de cone', 'Suportes', 'CI-0008', 4, false),
    (15, 'Placa "Perigo Afaste-se"', 'Placas de Sinalização', 'CI-0006', 4, false)
  ) x(ordem, nome, epi, ca, qtd, tam)
  join public.epis e on e.nome = x.epi
  join public.epi_variantes v on v.epi_id = e.id and v.ca = x.ca
on conflict (nome) do nothing;
do $$ begin
  if (select count(*) from public.bolsa_padrao) <> 15 then
    raise exception 'Bolsa padrão com % itens; eram para ser 15.', (select count(*) from public.bolsa_padrao);
  end if;
end $$;

-- Filtro da Super Safety (CI-0003): o estoque conta o pacote, que vem com 2.
alter table public.epi_variantes add column if not exists pecas_por_unidade integer not null default 1 check (pecas_por_unidade between 1 and 100);
update public.epi_variantes v set pecas_por_unidade = 2 from public.epis e
 where e.id = v.epi_id and e.nome = 'Filtros VO/GA' and v.ca = 'CI-0003' and v.pecas_por_unidade <> 2;

-- De qual check-list a entrega nasceu (uma entrega por check-list).
alter table public.entregas_programadas add column if not exists checklist_id uuid references public.checklists_epi(id) on delete set null;
create unique index if not exists entregas_programadas_checklist_idx on public.entregas_programadas(checklist_id) where checklist_id is not null;

-- Salva o check-list e cria a entrega juntos (ou nada).
-- p: o mesmo de epi_salvar_checklist + "entrega": [{ epi_id, variante_id, quantidade, tamanho }] (quantidade na unidade do estoque)
-- Repetir com o mesmo id (sinal caiu na resposta) devolve o que já foi gravado.
create or replace function public.epi_concluir_checklist(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; v_chk public.checklists_epi; v_prog uuid;
  v_item jsonb; v_ordem int := 0; v_qtd numeric; v_epi public.epis; v_var public.epi_variantes;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if auth.uid() is null or not epi_private.pode_algum('{checklist.consultar}') then
    raise exception 'Você não tem permissão para fazer check-list.' using errcode = '42501';
  end if;
  if v_id is null then raise exception 'Check-list sem identificação.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_id::text, 0));
  select * into v_chk from public.checklists_epi where id = v_id and created_by = auth.uid();
  if v_chk.id is not null then
    select id into v_prog from public.entregas_programadas where checklist_id = v_id;
    return jsonb_build_object('checklist', v_id, 'programacao', v_prog);
  end if;

  perform public.epi_salvar_checklist(p - 'origem' - 'entrega');
  select * into v_chk from public.checklists_epi where id = v_id;

  for v_item in select * from jsonb_array_elements(coalesce(nullif(p->'entrega', 'null'::jsonb), '[]'::jsonb)) loop
    select * into v_epi from public.epis where id = nullif(v_item->>'epi_id', '')::uuid;
    if v_epi.id is null then raise exception 'Item da entrega fora do cadastro.'; end if;
    v_qtd := nullif(v_item->>'quantidade', '')::numeric;
    if v_qtd is null or v_qtd::text in ('NaN', 'Infinity', '-Infinity') or v_qtd <> trunc(v_qtd) or v_qtd not between 1 and 50 then
      raise exception 'Quantidade inválida em %.', v_epi.nome;
    end if;
    select * into v_var from public.epi_variantes
     where id = nullif(v_item->>'variante_id', '')::uuid and epi_id = v_epi.id and ativo;
    if v_var.id is null then raise exception 'Escolha o C.A. de % para a entrega.', v_epi.nome; end if;
    if v_var.data_validade < v_hoje then raise exception 'O C.A. % (%) está vencido e não pode ir para a entrega.', v_var.ca, v_epi.nome; end if;
    if v_prog is null then
      insert into public.entregas_programadas(colaborador_id, data_prevista, observacao, checklist_id)
        values (v_chk.colaborador_id, v_hoje,
          'Check-list da bolsa' || coalesce(' ' || v_chk.numero_bolsa, ''), v_id)
        returning id into v_prog;
    end if;
    insert into public.entregas_programadas_itens(programacao_id, ordem, epi_id, variante_id, ca, quantidade, tamanho)
      values (v_prog, v_ordem, v_epi.id, v_var.id, v_var.ca, v_qtd, nullif(trim(coalesce(v_item->>'tamanho', '')), ''));
    if v_var.pecas_por_unidade > 1 then
      update public.entregas_programadas set observacao = observacao || format(' · %s: %s %s = %s peças', v_epi.nome, v_qtd,
        case when v_qtd = 1 then 'pacote' else 'pacotes' end, v_qtd * v_var.pecas_por_unidade) where id = v_prog;
    end if;
    v_ordem := v_ordem + 1;
  end loop;
  return jsonb_build_object('checklist', v_id, 'programacao', v_prog);
end;
$$;
revoke all on function public.epi_concluir_checklist(jsonb) from public, anon;
grant execute on function public.epi_concluir_checklist(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
