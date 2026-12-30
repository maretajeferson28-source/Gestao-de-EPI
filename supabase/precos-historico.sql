-- Histórico de preços do C.A. / C.I.
-- 1) Entrada de estoque (nota ou sem nota) com preço diferente atualiza o
--    preço do prontuário (epi_variantes.preco) sozinha.
-- 2) Cada entrega guarda o preço que valia no dia dela (preco_unitario) e
--    não muda mais quando o prontuário muda.
-- Nota antiga lançada atrasada não passa por cima de um preço mais novo.
-- Pode rodar de novo sem problema (o preenchimento inicial só pega o vazio).

-- C.I. mantém o prefixo; C.A. compara só os dígitos (igual ao app).
create or replace function public.epi_ca_chave(p text)
returns text language sql immutable set search_path = '' as $$
  select case when btrim(coalesce(p,'')) ~* '^CI-' then upper(btrim(p))
              else ltrim(regexp_replace(coalesce(p,''),'\D','','g'),'0') end
$$;

-- Preços digitados no prontuário. desde nulo = preço de partida.
create table if not exists public.epi_precos (
  id uuid primary key default gen_random_uuid(),
  variante_id uuid not null references public.epi_variantes(id) on delete cascade,
  preco numeric not null check (preco > 0),
  desde date,
  created_by_email text default (auth.jwt()->>'email'),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists epi_precos_variante_idx on public.epi_precos(variante_id);
alter table public.epi_precos enable row level security;
revoke all on public.epi_precos from public, anon, authenticated;
grant select on public.epi_precos to authenticated;
grant all on public.epi_precos to service_role;
drop policy if exists admin_le on public.epi_precos;
create policy admin_le on public.epi_precos for select to authenticated
  using ((select public.epi_admin_is_admin()));

alter table public.estoque_entradas_manuais add column if not exists preco_unitario numeric
  check (preco_unitario is null or preco_unitario > 0);
alter table public.movimentacoes_epi add column if not exists preco_unitario numeric;
alter table public.movimentacoes_epi add column if not exists preco_estimado boolean;

-- Todos os preços conhecidos de cada C.A./C.I., com a data em que passam a valer.
create or replace view public.epi_precos_eventos with (security_invoker = true) as
  select i.epi_id, public.epi_ca_chave(i.ca_detectado) as chave,
         round(i.valor_total / i.quantidade_estoque, 2) as preco,
         (coalesce(n.data_emissao, n.created_at) at time zone 'America/Sao_Paulo')::date as desde,
         'nota'::text as origem, n.numero as documento, i.created_at
    from public.nfe_entrada_itens i join public.nfe_entradas n on n.id = i.nfe_entrada_id
   where n.status = 'entrada' and i.epi_id is not null and i.quantidade_estoque > 0
     and i.valor_total > 0 and public.epi_ca_chave(i.ca_detectado) <> ''
  union all
  select m.epi_id, public.epi_ca_chave(m.ca), m.preco_unitario, m.data, 'entrada', null, m.created_at
    from public.estoque_entradas_manuais m
   where m.preco_unitario > 0 and public.epi_ca_chave(m.ca) <> ''
  union all
  select v.epi_id, public.epi_ca_chave(v.ca), p.preco, p.desde, 'cadastro', null, p.created_at
    from public.epi_precos p join public.epi_variantes v on v.id = p.variante_id
   where public.epi_ca_chave(v.ca) <> '';
revoke all on public.epi_precos_eventos from public, anon;
grant select on public.epi_precos_eventos to authenticated, service_role;

-- Preço que valia num dia. Sem preço até aquele dia, usa o primeiro conhecido.
-- estimado = não havia compra nem troca registrada até o dia.
create or replace function public.epi_preco_em(p_epi uuid, p_ca text, p_data date, out preco numeric, out estimado boolean)
language sql stable security definer set search_path = '' as $$
  select e.preco, (e.desde is null or e.desde > p_data)
    from public.epi_precos_eventos e
   where e.epi_id = p_epi and e.chave = public.epi_ca_chave(p_ca) and e.chave <> ''
   order by (e.desde is null or e.desde <= p_data) desc,
            case when e.desde <= p_data then e.desde end desc nulls last,
            case when e.desde > p_data then e.desde end asc nulls first,
            e.created_at desc
   limit 1
$$;
revoke all on function public.epi_preco_em(uuid,text,date) from public, anon, authenticated;

-- Entrega: carimba o preço do dia ao gravar, ou se trocar EPI, C.A. ou data.
create or replace function public.epi_preco_na_entrega()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.epi_id is not distinct from old.epi_id
     and new.ca is not distinct from old.ca and new.data is not distinct from old.data then
    return new;
  end if;
  new.preco_unitario := null; new.preco_estimado := null;
  if new.epi_id is not null then
    select p.preco, p.estimado into new.preco_unitario, new.preco_estimado
      from public.epi_preco_em(new.epi_id, new.ca, new.data) p;
  end if;
  return new;
end $$;
drop trigger if exists b_preco on public.movimentacoes_epi;
create trigger b_preco before insert or update on public.movimentacoes_epi
  for each row execute function public.epi_preco_na_entrega();

-- Prontuário recebe o preço mais novo conhecido.
create or replace function public.epi_preco_sincroniza(p_epi uuid, p_ca text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_chave text := public.epi_ca_chave(p_ca); v_preco numeric; v_var uuid;
begin
  if p_epi is null or v_chave = '' then return; end if;
  select e.preco into v_preco from public.epi_precos_eventos e
   where e.epi_id = p_epi and e.chave = v_chave
   order by e.desde desc nulls last, e.created_at desc limit 1;
  if v_preco is null then return; end if;
  select v.id into v_var from public.epi_variantes v
   where v.epi_id = p_epi and public.epi_ca_chave(v.ca) = v_chave
   order by (v.ativo is not false) desc, (v.preco is null), v.created_at limit 1;
  if v_var is null then return; end if;
  perform set_config('epi.preco_auto', '1', true);
  update public.epi_variantes set preco = v_preco, updated_at = now()
   where id = v_var and preco is distinct from v_preco;
  perform set_config('epi.preco_auto', '', true);
  -- Entregas que estavam sem preço ganham o primeiro preço conhecido.
  update public.movimentacoes_epi m set preco_unitario = p.preco, preco_estimado = true
    from (select x.id, (public.epi_preco_em(x.epi_id, x.ca, x.data)).preco
            from public.movimentacoes_epi x
           where x.epi_id = p_epi and x.preco_unitario is null and public.epi_ca_chave(x.ca) = v_chave) p
   where m.id = p.id and p.preco is not null;
end $$;
revoke all on function public.epi_preco_sincroniza(uuid,text) from public, anon, authenticated;

-- Notas e entradas sem nota. Roda no fim da gravação: salvar a nota de novo
-- apaga e recria as linhas, e só o resultado final interessa.
create or replace function public.epi_preco_da_entrada()
returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; r record;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_table_name = 'nfe_entradas' then
    if n->>'status' is distinct from o->>'status' or n->>'data_emissao' is distinct from o->>'data_emissao' then
      for r in select distinct i.epi_id, i.ca_detectado from public.nfe_entrada_itens i
                where i.nfe_entrada_id = (n->>'id')::uuid and i.epi_id is not null loop
        perform public.epi_preco_sincroniza(r.epi_id, r.ca_detectado);
      end loop;
    end if;
    return null;
  end if;
  for r in select distinct (x.j->>'epi_id')::uuid as epi, coalesce(x.j->>'ca_detectado', x.j->>'ca') as ca
             from (values (o), (n)) x(j) where x.j is not null loop
    perform public.epi_preco_sincroniza(r.epi, r.ca);
  end loop;
  return null;
end $$;
drop trigger if exists zy_preco on public.nfe_entrada_itens;
create constraint trigger zy_preco after insert or update or delete on public.nfe_entrada_itens
  deferrable initially deferred for each row execute function public.epi_preco_da_entrada();
drop trigger if exists zy_preco on public.estoque_entradas_manuais;
create constraint trigger zy_preco after insert or update or delete on public.estoque_entradas_manuais
  deferrable initially deferred for each row execute function public.epi_preco_da_entrada();
drop trigger if exists zy_preco on public.nfe_entradas;
create constraint trigger zy_preco after update on public.nfe_entradas
  deferrable initially deferred for each row execute function public.epi_preco_da_entrada();

-- Preço digitado no prontuário também entra no histórico, valendo de hoje em diante.
create or replace function public.epi_preco_do_cadastro()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('epi.preco_auto', true), '') = '1' then return null; end if;
  if new.preco is null or new.preco <= 0 then return null; end if;
  if tg_op = 'UPDATE' and new.preco is not distinct from old.preco then return null; end if;
  insert into public.epi_precos(variante_id, preco, desde) values (new.id, new.preco,
    case when exists (select 1 from public.epi_precos_eventos e
                       where e.epi_id = new.epi_id and e.chave = public.epi_ca_chave(new.ca) and e.chave <> '')
         then (now() at time zone 'America/Sao_Paulo')::date end);
  perform public.epi_preco_sincroniza(new.epi_id, new.ca);
  return null;
end $$;
drop trigger if exists zy_preco on public.epi_variantes;
create trigger zy_preco after insert or update on public.epi_variantes
  for each row execute function public.epi_preco_do_cadastro();

-- Só os gatilhos chamam estas funções.
revoke all on function public.epi_preco_na_entrega() from public, anon, authenticated;
revoke all on function public.epi_preco_da_entrada() from public, anon, authenticated;
revoke all on function public.epi_preco_do_cadastro() from public, anon, authenticated;

-- ---- Partida: preço de hoje como base e entregas antigas carimbadas ----
insert into public.epi_precos(variante_id, preco, desde, created_by_email)
select v.id, v.preco, null, 'preço de partida' from public.epi_variantes v
 where v.preco > 0 and not exists (select 1 from public.epi_precos p where p.variante_id = v.id);

-- Só preenche preço: sala de uniformes e histórico não precisam reagir.
alter table public.movimentacoes_epi disable trigger user;
update public.movimentacoes_epi m set preco_unitario = p.preco, preco_estimado = p.estimado
  from (select x.id, e.preco, e.estimado from public.movimentacoes_epi x
         cross join lateral public.epi_preco_em(x.epi_id, x.ca, x.data) e
         where x.epi_id is not null and x.preco_unitario is null) p
 where m.id = p.id and p.preco is not null;
alter table public.movimentacoes_epi enable trigger user;

-- Prontuário no preço da compra mais nova.
do $$ declare r record; begin
  for r in select distinct epi_id, chave from public.epi_precos_eventos where origem <> 'cadastro' loop
    perform public.epi_preco_sincroniza(r.epi_id, r.chave);
  end loop;
end $$;

notify pgrst, 'reload schema';
