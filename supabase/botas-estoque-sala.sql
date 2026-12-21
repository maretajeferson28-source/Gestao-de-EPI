-- Botas: estoque único na Sala de Uniformes Novos (21/12/2026).
--
-- Um EPI com `deposito_estoque_id` (hoje só o Calçado de Segurança) deixa de
-- contar estoque por notas/entradas/entregas e passa a mostrar o que a sala
-- tem, por C.A. e tamanho. Assim a sala e a Sala de EPI são o mesmo número:
--   * nota vinculada a esse EPI soma no tamanho certo da sala (tamanho lido
--     da descrição, "T40" / "TAM 39", ou escolhido na nota);
--   * entrega pelo modo EPI desconta o tamanho na sala (mesmo gatilho das
--     entregas de uniforme);
--   * o + e − da sala continuam como ajuste.
-- A Sala de Usados não entra. As notas que já existiam ficam como estão
-- (`nfe_entradas.sala_legado`): a contagem atual da sala já inclui o que
-- elas trouxeram, mesmo se forem reenviadas.

begin;

-- 1. Configuração ------------------------------------------------------------
alter table public.epis
  add column if not exists deposito_estoque_id uuid references public.depositos(id),
  add column if not exists minimo_por_tamanho integer check (minimo_por_tamanho is null or minimo_por_tamanho >= 0);

comment on column public.epis.deposito_estoque_id is
  'Sala de uniforme que guarda o estoque deste EPI por C.A. e tamanho (botas). Nulo = estoque pelas notas.';
comment on column public.epis.minimo_por_tamanho is
  'Com esta quantidade ou menos num tamanho, o item aparece como Acabando.';

alter table public.nfe_entrada_itens
  add column if not exists tamanho text,
  add column if not exists sala_item_id uuid references public.deposito_itens(id) on delete set null,
  add column if not exists sala_qtd integer;

alter table public.nfe_entradas
  add column if not exists sala_legado boolean not null default false;

comment on column public.nfe_entrada_itens.tamanho is 'Tamanho escolhido na nota quando a descrição não traz.';
comment on column public.nfe_entrada_itens.sala_item_id is 'Peça da sala que recebeu esta linha da nota.';
comment on column public.nfe_entrada_itens.sala_qtd is 'Quantidade que esta linha somou na sala.';
comment on column public.nfe_entradas.sala_legado is
  'Nota de bota anterior ao estoque único: o que ela trouxe já está na contagem da sala (vale também se a nota for reenviada).';

alter table public.deposito_movimentos drop constraint if exists deposito_movimentos_motivo_check;
alter table public.deposito_movimentos add constraint deposito_movimentos_motivo_check
  check (motivo = any (array['carga_inicial','entrada_inicial','ajuste','entrega','estorno','nota']));

update public.epis
   set deposito_estoque_id = '20c0e64b-8926-4588-a876-86dfc02c213f', minimo_por_tamanho = 2
 where id = 'a4fbe54a-885f-4151-b1dc-be56672bd290';

update public.nfe_entradas n set sala_legado = true
 where exists (select 1 from public.nfe_entrada_itens i join public.epis e on e.id = i.epi_id
                where i.nfe_entrada_id = n.id and e.deposito_estoque_id is not null);

-- 2. Leitura do estoque -------------------------------------------------------
create or replace function public.epi_tamanho_da_descricao(p text)
returns text language sql immutable set search_path to '' as $$
  select (regexp_match(upper(coalesce(p, '')), '(?:^|[^A-Z0-9])T(?:AM(?:ANHO)?)?\.?\s*:?\s*(\d{2})(?:[^0-9]|$)'))[1]
$$;

-- Peças da sala de cada EPI de bota, por C.A. e tamanho.
create or replace function epi_private.estoque_sala()
returns table(epi_id uuid, ca text, tamanho text, quantidade integer, minimo integer, item_id uuid)
language sql stable security definer set search_path to '' as $$
  select e.id, public.epi_ca_norm(di.ca), nullif(trim(di.tamanho), ''), coalesce(di.quantidade, 0), e.minimo_por_tamanho, di.id
    from public.epis e
    join public.deposito_itens di on di.deposito_id = e.deposito_estoque_id
   where e.deposito_estoque_id is not null
     and exists (select 1 from public.epi_variantes v
                  where v.epi_id = e.id and public.epi_ca_norm(v.ca) = public.epi_ca_norm(di.ca))
$$;

-- Saldo por EPI. Bota: saldo = sala; saídas = entregas registradas (informativo).
create or replace function epi_private.saldos_item()
returns table(epi_id uuid, entradas numeric, saidas numeric, saldo numeric, tam_zerados integer, tam_baixos integer)
language sql stable security definer set search_path to '' as $$
  with ent as (
    select x.epi_id, sum(x.qtd) qtd from (
      select i.epi_id, i.quantidade_estoque qtd from public.nfe_entrada_itens i
        join public.nfe_entradas n on n.id = i.nfe_entrada_id
       where n.status = 'entrada' and i.quantidade_estoque is not null and i.epi_id is not null
      union all
      select m.epi_id, m.quantidade from public.estoque_entradas_manuais m
    ) x group by x.epi_id
  ), sai as (
    select m.epi_id, sum(m.quantidade) qtd, sum(m.quantidade) filter (where m.contabiliza_estoque) qtd_conta
      from public.movimentacoes_epi m where m.epi_id is not null group by m.epi_id
  ), sala as (
    select s.epi_id, sum(s.quantidade) qtd,
           count(*) filter (where s.quantidade <= 0)::integer zerados,
           count(*) filter (where s.quantidade > 0 and s.quantidade <= coalesce(s.minimo, -1))::integer baixos
      from epi_private.estoque_sala() s group by s.epi_id
  )
  select e.id,
         case when e.deposito_estoque_id is not null then coalesce(sala.qtd, 0) + coalesce(sai.qtd, 0) else coalesce(ent.qtd, 0) end,
         case when e.deposito_estoque_id is not null then coalesce(sai.qtd, 0) else coalesce(sai.qtd_conta, 0) end,
         case when e.deposito_estoque_id is not null then coalesce(sala.qtd, 0) else coalesce(ent.qtd, 0) - coalesce(sai.qtd_conta, 0) end,
         case when e.deposito_estoque_id is not null then coalesce(sala.zerados, 0) end,
         case when e.deposito_estoque_id is not null then coalesce(sala.baixos, 0) end
    from public.epis e
    left join ent on ent.epi_id = e.id
    left join sai on sai.epi_id = e.id
    left join sala on sala.epi_id = e.id
   where ent.qtd is not null or sai.qtd_conta is not null or sala.qtd is not null or e.estoque_minimo is not null
      or (e.deposito_estoque_id is not null and sai.qtd is not null)
$$;

drop function if exists public.epi_stock_por_item(text);
create function public.epi_stock_por_item(p_busca text default '')
returns table(epi_id uuid, nome text, entradas numeric, saidas numeric, saldo numeric, minimo numeric, tam_zerados integer, tam_baixos integer)
language plpgsql stable set search_path to '' as $function$
begin
  if auth.uid() is null or not epi_private.pode_algum(array['notas.consultar','estoque.consultar','programar.consultar','entregar.consultar','pendencias.consultar','dashboard.consultar']) then
    raise exception 'Somente administradores podem consultar estoque.' using errcode = '42501';
  end if;
  return query
  select e.id, e.nome, s.entradas, s.saidas, s.saldo, e.estoque_minimo, s.tam_zerados, s.tam_baixos
    from epi_private.saldos_item() s join public.epis e on e.id = s.epi_id
   where coalesce(p_busca, '') = '' or public.epi_sem_acento(e.nome) like '%' || public.epi_sem_acento(p_busca) || '%'
   order by
     case when s.saldo <= 0 or coalesce(s.tam_zerados, 0) > 0 then 0
          when (e.estoque_minimo is not null and s.saldo <= e.estoque_minimo) or coalesce(s.tam_baixos, 0) > 0 then 1
          else 2 end,
     e.nome;
end;
$function$;
grant execute on function public.epi_stock_por_item(text) to authenticated;

create or replace function public.epi_stock_summary(p_busca text default '')
returns jsonb language plpgsql stable set search_path to '' as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not epi_private.pode_algum(array['notas.consultar','estoque.consultar','programar.consultar','entregar.consultar','pendencias.consultar','dashboard.consultar']) then raise exception 'Somente administradores podem consultar estoque.' using errcode = '42501'; end if;
  with saldos as (
    select s.* from epi_private.saldos_item() s join public.epis e on e.id = s.epi_id
     where coalesce(p_busca, '') = '' or public.epi_sem_acento(e.nome) like '%' || public.epi_sem_acento(p_busca) || '%'
  ) select jsonb_build_object('entradas', (select coalesce(sum(entradas), 0) from saldos), 'saidas', (select coalesce(sum(saidas), 0) from saldos),
    'saldo', (select coalesce(sum(saldo), 0) from saldos), 'criticos', (select count(*) from saldos where saldo <= 0 or coalesce(tam_zerados, 0) > 0),
    'pendentes', (select count(*) from public.nfe_entrada_itens i join public.nfe_entradas n on n.id = i.nfe_entrada_id where n.status = 'entrada' and (i.epi_id is null or i.quantidade_estoque is null)),
    'notas', (select count(*) from public.nfe_entradas where status = 'entrada')) into v_result;
  return v_result;
end;
$function$;

create or replace function public.epi_stock_por_ca(p_epi uuid)
returns table(ca text, entradas numeric, saidas numeric, saldo numeric)
language plpgsql stable set search_path to '' as $function$
begin
  if auth.uid() is null or not epi_private.pode_algum(array['notas.consultar','estoque.consultar','programar.consultar','entregar.consultar','pendencias.consultar','dashboard.consultar']) then
    raise exception 'Somente administradores podem consultar estoque.' using errcode = '42501';
  end if;
  if exists (select 1 from public.epis e where e.id = p_epi and e.deposito_estoque_id is not null) then
    return query
    with mov as (
      select s.ca, s.quantidade::numeric ent, 0::numeric sai from epi_private.estoque_sala() s where s.epi_id = p_epi
      union all
      select public.epi_ca_norm(m.ca), m.quantidade, m.quantidade from public.movimentacoes_epi m where m.epi_id = p_epi
    )
    select mov.ca, sum(mov.ent), sum(mov.sai), sum(mov.ent) - sum(mov.sai) from mov group by mov.ca order by mov.ca nulls last;
    return;
  end if;
  return query
  with mov as (
    select public.epi_ca_norm(i.ca_detectado) as ca, i.quantidade_estoque as ent, 0::numeric as sai
    from public.nfe_entrada_itens i
    join public.nfe_entradas n on n.id = i.nfe_entrada_id
    where n.status = 'entrada' and i.quantidade_estoque is not null and i.epi_id = p_epi
    union all
    select public.epi_ca_norm(m.ca), m.quantidade, 0 from public.estoque_entradas_manuais m where m.epi_id = p_epi
    union all
    select public.epi_ca_norm(m.ca), 0, m.quantidade from public.movimentacoes_epi m
    where m.contabiliza_estoque and m.epi_id = p_epi
  )
  select mov.ca, sum(mov.ent), sum(mov.sai), sum(mov.ent) - sum(mov.sai)
  from mov group by mov.ca
  order by mov.ca nulls last;
end;
$function$;

-- Quantidade por tamanho (tela de EPIs e entrega).
create or replace function public.epi_stock_por_tamanho(p_epi uuid)
returns table(ca text, tamanho text, quantidade integer, minimo integer)
language plpgsql stable set search_path to '' as $function$
begin
  if auth.uid() is null or not epi_private.pode_algum(array['notas.consultar','estoque.consultar','programar.consultar','entregar.consultar','pendencias.consultar','dashboard.consultar']) then
    raise exception 'Somente administradores podem consultar estoque.' using errcode = '42501';
  end if;
  return query
  select s.ca, s.tamanho, s.quantidade, s.minimo from epi_private.estoque_sala() s
   where s.epi_id = p_epi
   order by s.ca, case when s.tamanho ~ '^\d+$' then lpad(s.tamanho, 4, '0') else s.tamanho end;
end;
$function$;
grant execute on function public.epi_stock_por_tamanho(uuid) to authenticated;

-- 3. Entrega pelo modo EPI desconta o tamanho na sala -------------------------
create or replace function epi_private.entrega_bota_na_sala()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_dep uuid; v_item public.deposito_itens;
begin
  if new.deposito_item_id is not null or new.epi_id is null then return new; end if;
  select deposito_estoque_id into v_dep from public.epis where id = new.epi_id;
  if v_dep is null then return new; end if;
  new.contabiliza_estoque := false; -- o estoque da bota é a sala
  select * into v_item from public.deposito_itens
   where deposito_id = v_dep
     and public.epi_ca_norm(ca) = public.epi_ca_norm(new.ca)
     and upper(trim(coalesce(tamanho, ''))) = upper(trim(coalesce(new.tamanho, '')))
     and trim(coalesce(new.tamanho, '')) not in ('', 'N/A')
   order by quantidade desc limit 1;
  -- Com o tamanho na sala, o gatilho movimentacoes_epi_baixa_sala faz a baixa.
  -- Sem o tamanho (ou sem saldo), a entrega fica registrada sem mexer na sala.
  if v_item.id is not null and v_item.quantidade >= ceil(new.quantidade) then
    new.deposito_item_id := v_item.id;
  end if;
  return new;
end;
$$;

drop trigger if exists movimentacoes_epi_bota_sala on public.movimentacoes_epi;
create trigger movimentacoes_epi_bota_sala before insert on public.movimentacoes_epi
  for each row execute function epi_private.entrega_bota_na_sala();

-- A baixa e o estorno da sala rodam com o dono da função: quem entrega EPI
-- nem sempre tem permissão de mexer nas salas de uniforme.
alter function public.deposito_baixa_entrega() security definer;

-- 4. Nota de bota soma no tamanho certo ----------------------------------------
create or replace function epi_private.nfe_item_na_sala(p_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare r record; v_dep uuid; v_ca text; v_tam text; v_peca text; v_item uuid; v_q integer; v_atual integer; v_novo integer;
begin
  select i.*, n.status, n.sala_legado into r
    from public.nfe_entrada_itens i join public.nfe_entradas n on n.id = i.nfe_entrada_id where i.id = p_id;
  if r.id is null or r.sala_legado then return; end if;

  select deposito_estoque_id into v_dep from public.epis where id = r.epi_id;
  if v_dep is not null and r.status = 'entrada' and coalesce(r.quantidade_estoque, 0) > 0 then
    v_ca := public.epi_ca_norm(r.ca_detectado);
    v_tam := coalesce(nullif(trim(r.tamanho), ''), public.epi_tamanho_da_descricao(r.descricao));
    if v_ca is not null and v_tam is not null then
      select id into v_item from public.deposito_itens
       where deposito_id = v_dep and public.epi_ca_norm(ca) = v_ca and upper(trim(coalesce(tamanho, ''))) = upper(v_tam)
       order by created_at limit 1;
      if v_item is null then
        select peca into v_peca from public.deposito_itens
         where deposito_id = v_dep and public.epi_ca_norm(ca) = v_ca order by created_at limit 1;
        if v_peca is null then select nome into v_peca from public.epis where id = r.epi_id; end if;
        insert into public.deposito_itens(deposito_id, peca, tamanho, quantidade, ca)
          values (v_dep, v_peca, v_tam, 0, v_ca) returning id into v_item;
      end if;
      v_q := ceil(r.quantidade_estoque)::integer;
    end if;
  end if;

  if r.sala_item_id is not distinct from v_item and coalesce(r.sala_qtd, 0) = coalesce(v_q, 0) then return; end if;

  -- desfaz o que a linha tinha somado
  if r.sala_item_id is not null and coalesce(r.sala_qtd, 0) > 0 then
    select quantidade into v_atual from public.deposito_itens where id = r.sala_item_id for update;
    if v_atual is not null then
      v_novo := greatest(0, v_atual - r.sala_qtd);
      if v_novo <> v_atual then
        update public.deposito_itens set quantidade = v_novo, updated_at = now() where id = r.sala_item_id;
        insert into public.deposito_movimentos(item_id, deposito_id, delta, motivo)
          select r.sala_item_id, deposito_id, v_novo - v_atual, 'nota' from public.deposito_itens where id = r.sala_item_id;
      end if;
    end if;
  end if;
  -- soma o que a linha traz agora
  if v_item is not null and v_q > 0 then
    update public.deposito_itens set quantidade = coalesce(quantidade, 0) + v_q, updated_at = now() where id = v_item;
    insert into public.deposito_movimentos(item_id, deposito_id, delta, motivo) values (v_item, v_dep, v_q, 'nota');
  end if;
  update public.nfe_entrada_itens set sala_item_id = v_item, sala_qtd = v_q where id = p_id;
end;
$$;

create or replace function epi_private.nfe_item_sala_gatilho()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_atual integer; v_novo integer;
begin
  if tg_op = 'DELETE' then
    if old.sala_item_id is not null and coalesce(old.sala_qtd, 0) > 0 then
      select quantidade into v_atual from public.deposito_itens where id = old.sala_item_id for update;
      if v_atual is not null then
        v_novo := greatest(0, v_atual - old.sala_qtd);
        if v_novo <> v_atual then
          update public.deposito_itens set quantidade = v_novo, updated_at = now() where id = old.sala_item_id;
          insert into public.deposito_movimentos(item_id, deposito_id, delta, motivo)
            select old.sala_item_id, deposito_id, v_novo - v_atual, 'nota' from public.deposito_itens where id = old.sala_item_id;
        end if;
      end if;
    end if;
    return old;
  end if;
  perform epi_private.nfe_item_na_sala(new.id);
  return new;
end;
$$;

drop trigger if exists nfe_item_sala on public.nfe_entrada_itens;
create trigger nfe_item_sala after insert or update of epi_id, quantidade_estoque, ca_detectado, tamanho, descricao or delete
  on public.nfe_entrada_itens for each row execute function epi_private.nfe_item_sala_gatilho();

create or replace function epi_private.nfe_status_sala_gatilho()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v uuid;
begin
  for v in select id from public.nfe_entrada_itens where nfe_entrada_id = new.id loop
    perform epi_private.nfe_item_na_sala(v);
  end loop;
  return new;
end;
$$;

drop trigger if exists nfe_status_sala on public.nfe_entradas;
create trigger nfe_status_sala after update of status on public.nfe_entradas
  for each row when (old.status is distinct from new.status) execute function epi_private.nfe_status_sala_gatilho();

-- 4b. Editar a nota também grava o tamanho escolhido (bota sem tamanho na descrição).
CREATE OR REPLACE FUNCTION public.epi_nfe_editar_itens(p_nota uuid, p_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_item jsonb;
  v_id uuid;
  v_epi uuid;
  v_qtd numeric;
  v_ca text;
  v_fora boolean;
  v_tam text;
  v_n integer := 0;
begin
  if auth.uid() is null or not public.epi_admin_is_admin() then
    raise exception 'Somente administradores podem editar notas.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.nfe_entradas where id = p_nota) then
    raise exception 'Nota não encontrada.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' then raise exception 'Itens inválidos.'; end if;
  for v_item in select value from jsonb_array_elements(p_itens) loop
    v_id  := nullif(v_item->>'id','')::uuid;
    v_epi := nullif(v_item->>'epi_id','')::uuid;
    v_qtd := nullif(v_item->>'quantidade_estoque','')::numeric;
    v_ca  := nullif(btrim(coalesce(v_item->>'ca','')),'');
    v_fora := coalesce((v_item->>'fora')::boolean, false);
    v_tam := nullif(btrim(coalesce(v_item->>'tamanho','')),'');
    if v_id is null or not exists (select 1 from public.nfe_entrada_itens where id = v_id and nfe_entrada_id = p_nota) then
      raise exception 'Linha não pertence a esta nota.';
    end if;
    if v_epi is null then
      v_qtd := null; v_ca := null;
    else
      v_fora := false;
      if not exists (select 1 from public.epis where id = v_epi) then raise exception 'EPI não encontrado.'; end if;
      if v_qtd is null or v_qtd <= 0 or v_qtd::text in ('NaN','Infinity','-Infinity') then
        raise exception 'Informe a quantidade para estoque de cada linha ligada a um EPI.';
      end if;
    end if;
    update public.nfe_entrada_itens
       set epi_id = v_epi, quantidade_estoque = v_qtd, ca_detectado = v_ca,
           tamanho = case when v_item ? 'tamanho' then v_tam else tamanho end,
           match_score = case when v_epi is null then null else 1 end,
           dados = (coalesce(dados,'{}'::jsonb) - 'fora') || jsonb_build_object('match_method','manual')
                   || case when v_fora then jsonb_build_object('fora', true) else '{}'::jsonb end
     where id = v_id;
    v_n := v_n + 1;
  end loop;
  update public.nfe_entradas set updated_at = now() where id = p_nota;
  return jsonb_build_object('linhas', v_n,
    'quantidade_estoque', (select coalesce(sum(quantidade_estoque),0) from public.nfe_entrada_itens where nfe_entrada_id = p_nota),
    'pendentes', (select count(*) from public.nfe_entrada_itens where nfe_entrada_id = p_nota and epi_id is null and coalesce((dados->>'fora')::boolean,false) = false));
end;
$function$;

-- 5. Aviso diário de estoque usa a mesma conta -----------------------------------
create or replace function public.epi_relatorio_avisos(p_hoje date default current_date)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_estoque jsonb; v_cas jsonb; v_resumo jsonb;
  v_ini date := p_hoje - 7; v_fim date := p_hoje - 1;
begin
  -- Estoque: zerados, no mínimo ou abaixo, e botas com tamanho zerado ou acabando.
  with itens as (
    select e.nome, s.saldo, e.estoque_minimo minimo, coalesce(s.tam_zerados, 0) zerados, coalesce(s.tam_baixos, 0) baixos
      from epi_private.saldos_item() s join public.epis e on e.id = s.epi_id
     where e.ativo
  )
  select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'saldo', saldo, 'minimo', minimo,
           'situacao', case when saldo <= 0 or zerados > 0 then 'critico' else 'baixo' end)
         order by (saldo <= 0 or zerados > 0) desc, nome), '[]'::jsonb)
    into v_estoque
    from itens where saldo <= 0 or zerados > 0 or baixos > 0 or (minimo is not null and saldo <= minimo);

  -- C.A. ativos de EPIs ativos vencidos ou vencendo em até 30 dias.
  select coalesce(jsonb_agg(jsonb_build_object('epi', e.nome, 'ca', v.ca,
           'fornecedor', coalesce(nullif(trim(v.fornecedor), ''), v.fabricante),
           'validade', v.data_validade, 'dias', v.data_validade - p_hoje)
         order by v.data_validade, e.nome), '[]'::jsonb)
    into v_cas
    from public.epi_variantes v join public.epis e on e.id = v.epi_id
   where v.ativo and e.ativo and v.data_validade is not null and v.data_validade <= p_hoje + 30;

  -- Resumo dos últimos 7 dias (segunda a domingo quando roda na segunda).
  select jsonb_build_object(
    'inicio', v_ini, 'fim', v_fim,
    'entregas', (select count(*) from public.movimentacoes_epi where data between v_ini and v_fim),
    'itens_entregues', (select coalesce(sum(quantidade), 0) from public.movimentacoes_epi where data between v_ini and v_fim),
    'colaboradores_atendidos', (select count(distinct coalesce(colaborador_id::text, colaborador_nome_informado))
                                  from public.movimentacoes_epi where data between v_ini and v_fim),
    'mais_entregues', (select coalesce(jsonb_agg(t order by t.qtd desc, t.nome), '[]'::jsonb) from (
        select coalesce(e.nome, m.epi_nome_original, 'EPI') nome, sum(m.quantidade) qtd
          from public.movimentacoes_epi m left join public.epis e on e.id = m.epi_id
         where m.data between v_ini and v_fim
         group by 1 order by 2 desc, 1 limit 5) t),
    'entradas_manuais', (select coalesce(sum(quantidade), 0) from public.estoque_entradas_manuais where data between v_ini and v_fim),
    'entradas_notas', (select coalesce(sum(i.quantidade_estoque), 0) from public.nfe_entrada_itens i
                         join public.nfe_entradas n on n.id = i.nfe_entrada_id
                        where n.status = 'entrada' and n.created_at::date between v_ini and v_fim),
    'sem_termo', (select coalesce(jsonb_agg(c.nome order by c.nome), '[]'::jsonb) from public.colaboradores c
                   where c.ativo and not exists (select 1 from public.termos_epi t
                                                  where t.colaborador_id = c.id and t.assinatura_path is not null))
  ) into v_resumo;

  return jsonb_build_object('hoje', p_hoje, 'estoque', v_estoque, 'cas', v_cas, 'resumo', v_resumo);
end;
$function$;

revoke all on function epi_private.estoque_sala() from public;
revoke all on function epi_private.saldos_item() from public;
grant execute on function epi_private.estoque_sala() to authenticated, service_role;
grant execute on function epi_private.saldos_item() to authenticated, service_role;
revoke all on function epi_private.nfe_item_na_sala(uuid) from public;

commit;
