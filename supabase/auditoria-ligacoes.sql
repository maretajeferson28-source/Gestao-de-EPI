-- Ligações acertadas na geral do app (29/12/2026). Roda depois de
-- botas-estoque-sala.sql.
--   1. Bota: lançamento manual sem "Tirar do estoque" não mexe na sala, e a
--      bota nova entregue pelo modo Uniforme fica ligada ao EPI (gasto).
--   2. Editar uma entrega que saiu da sala acerta a sala (quantidade, tamanho,
--      C.A. ou EPI trocado).
--   3. Item que só tem um código, e ele é C.I.: linha sem código recebe o C.I.,
--      nas antigas e nas próximas. Item com dois códigos fica como está.

begin;

-- 1. Entrega nova --------------------------------------------------------------
create or replace function epi_private.entrega_bota_na_sala()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_dep uuid; v_item public.deposito_itens; v_epi uuid;
begin
  if new.deposito_item_id is not null then
    -- Modo Uniforme: a peça é uma bota da sala que guarda o estoque do EPI?
    if new.epi_id is null then
      select s.epi_id into v_epi from epi_private.estoque_sala() s where s.item_id = new.deposito_item_id limit 1;
      if v_epi is not null then new.epi_id := v_epi; end if;
    end if;
    return new;
  end if;
  if new.epi_id is null then return new; end if;
  select deposito_estoque_id into v_dep from public.epis where id = new.epi_id;
  if v_dep is null then return new; end if;
  -- "Tirar do estoque" desmarcado: só registra.
  if not new.contabiliza_estoque then return new; end if;
  new.contabiliza_estoque := false; -- o estoque da bota é a sala
  select * into v_item from public.deposito_itens
   where deposito_id = v_dep
     and public.epi_ca_norm(ca) = public.epi_ca_norm(new.ca)
     and upper(trim(coalesce(tamanho, ''))) = upper(trim(coalesce(new.tamanho, '')))
     and trim(coalesce(new.tamanho, '')) not in ('', 'N/A')
   order by quantidade desc limit 1;
  if v_item.id is not null and v_item.quantidade >= ceil(new.quantidade) then
    new.deposito_item_id := v_item.id;
  end if;
  return new;
end;
$$;

-- 2. Entrega editada -------------------------------------------------------------
create or replace function epi_private.entrega_editada_na_sala()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_dep uuid; v_item public.deposito_itens; v_novo uuid; v_qa integer; v_qn integer;
begin
  if (new.quantidade, new.ca, new.tamanho, new.epi_id, new.deposito_item_id)
     is not distinct from (old.quantidade, old.ca, old.tamanho, old.epi_id, old.deposito_item_id) then
    return new;
  end if;
  select deposito_estoque_id into v_dep from public.epis where id = new.epi_id;
  v_novo := new.deposito_item_id;

  if v_dep is not null and (old.deposito_item_id is not null or new.epi_id is distinct from old.epi_id)
     and (new.ca, new.tamanho, new.epi_id) is distinct from (old.ca, old.tamanho, old.epi_id) then
    -- Bota: procura a peça do C.A. e tamanho novos.
    if old.deposito_item_id is not null or old.contabiliza_estoque then
      select id into v_novo from public.deposito_itens
       where deposito_id = v_dep
         and public.epi_ca_norm(ca) = public.epi_ca_norm(new.ca)
         and upper(trim(coalesce(tamanho, ''))) = upper(trim(coalesce(new.tamanho, '')))
         and trim(coalesce(new.tamanho, '')) not in ('', 'N/A')
       order by quantidade desc limit 1;
    end if;
    new.contabiliza_estoque := false;
  elsif v_dep is null and new.epi_id is not null and old.deposito_item_id is not null then
    -- Trocou por um EPI comum: sai da sala e passa a contar no estoque dele.
    v_novo := null;
    new.contabiliza_estoque := true;
  end if;
  new.deposito_item_id := v_novo;

  v_qa := case when old.deposito_item_id is null then 0 else ceil(old.quantidade)::integer end;
  v_qn := case when v_novo is null then 0 else ceil(new.quantidade)::integer end;
  if v_novo is not distinct from old.deposito_item_id and v_qa = v_qn then return new; end if;

  -- Devolve o que tinha saído e tira o que vale agora (o saldo final é conferido).
  if v_qa > 0 then
    update public.deposito_itens set quantidade = quantidade + v_qa, updated_at = now()
     where id = old.deposito_item_id returning * into v_item;
    if v_item.id is not null then
      insert into public.deposito_movimentos(item_id, deposito_id, delta, motivo, movimentacao_id)
        values (v_item.id, v_item.deposito_id, v_qa, 'estorno', new.id);
    end if;
  end if;
  if v_qn > 0 then
    select * into v_item from public.deposito_itens where id = v_novo for update;
    if v_item.quantidade < v_qn then
      raise exception 'Só tem % de % (tam. %) nessa sala.', v_item.quantidade, v_item.peca, coalesce(nullif(v_item.tamanho, ''), '—');
    end if;
    update public.deposito_itens set quantidade = quantidade - v_qn, updated_at = now() where id = v_novo;
    insert into public.deposito_movimentos(item_id, deposito_id, delta, motivo, movimentacao_id)
      values (v_novo, v_item.deposito_id, -v_qn, 'entrega', new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists movimentacoes_epi_edita_sala on public.movimentacoes_epi;
create trigger movimentacoes_epi_edita_sala before update of quantidade, ca, tamanho, epi_id, deposito_item_id
  on public.movimentacoes_epi for each row execute function epi_private.entrega_editada_na_sala();

-- 3. C.I. único do item ------------------------------------------------------------
-- Só devolve quando o item tem um único código cadastrado e ele é C.I.
create or replace function epi_private.ci_unico(p_epi uuid)
returns text language sql stable security definer set search_path to '' as $$
  select min(v.ca) from public.epi_variantes v where v.epi_id = p_epi
  having count(*) = 1 and min(v.ca) ilike 'CI-%'
$$;

create or replace function epi_private.preenche_ci_unico()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.epi_id is null then return new; end if;
  if tg_table_name = 'nfe_entrada_itens' then
    if public.epi_ca_norm(new.ca_detectado) is null then
      new.ca_detectado := coalesce(epi_private.ci_unico(new.epi_id), new.ca_detectado);
    end if;
  elsif public.epi_ca_norm(new.ca) is null then
    new.ca := coalesce(epi_private.ci_unico(new.epi_id), new.ca);
  end if;
  return new;
end;
$$;

drop trigger if exists a_ci_unico on public.movimentacoes_epi;
create trigger a_ci_unico before insert or update of epi_id, ca on public.movimentacoes_epi
  for each row execute function epi_private.preenche_ci_unico();
drop trigger if exists a_ci_unico on public.estoque_entradas_manuais;
create trigger a_ci_unico before insert or update of epi_id, ca on public.estoque_entradas_manuais
  for each row execute function epi_private.preenche_ci_unico();
drop trigger if exists a_ci_unico on public.nfe_entrada_itens;
create trigger a_ci_unico before insert or update of epi_id, ca_detectado on public.nfe_entrada_itens
  for each row execute function epi_private.preenche_ci_unico();

-- Linhas antigas sem código (o total de cada item não muda).
update public.movimentacoes_epi set ca = epi_private.ci_unico(epi_id)
 where public.epi_ca_norm(ca) is null and epi_private.ci_unico(epi_id) is not null;
update public.estoque_entradas_manuais set ca = epi_private.ci_unico(epi_id)
 where public.epi_ca_norm(ca) is null and epi_private.ci_unico(epi_id) is not null;
update public.nfe_entrada_itens set ca_detectado = epi_private.ci_unico(epi_id)
 where public.epi_ca_norm(ca_detectado) is null and epi_private.ci_unico(epi_id) is not null;

revoke all on function epi_private.ci_unico(uuid) from public;
revoke execute on function public.epi_stock_por_item(text) from public, anon;
revoke execute on function public.epi_stock_por_tamanho(uuid) from public, anon;
grant execute on function public.epi_stock_por_item(text) to authenticated, service_role;
grant execute on function public.epi_stock_por_tamanho(uuid) to authenticated, service_role;

commit;
