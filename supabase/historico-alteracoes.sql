-- Histórico de alterações (Administração > Histórico).
-- Um gatilho em cada tabela de cadastro/movimento grava quem incluiu,
-- editou ou apagou o quê, e quando. Na edição guarda só os campos que
-- mudaram (antes e depois). Só administrador lê; ninguém escreve direto.
-- Pode rodar de novo sem problema.

create table if not exists public.historico_alteracoes (
  id bigint generated always as identity primary key,
  em timestamptz not null default now(),
  tabela text not null,
  registro text,
  rotulo text,
  acao text not null check (acao in ('incluiu','editou','apagou')),
  usuario_id uuid,
  usuario_email text,
  antes jsonb,
  depois jsonb
);
create index if not exists historico_alteracoes_em_idx on public.historico_alteracoes (em desc);
create index if not exists historico_alteracoes_tabela_idx on public.historico_alteracoes (tabela, em desc);
create index if not exists historico_alteracoes_registro_idx on public.historico_alteracoes (tabela, registro);

alter table public.historico_alteracoes enable row level security;
drop policy if exists historico_admin_le on public.historico_alteracoes;
create policy historico_admin_le on public.historico_alteracoes
  for select to authenticated using (public.epi_admin_is_admin());
revoke insert, update, delete on public.historico_alteracoes from anon, authenticated;
grant select on public.historico_alteracoes to authenticated;

-- Nome legível do registro, para a lista não mostrar só um código.
create or replace function public.epi_historico_rotulo(p_tabela text, d jsonb)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_colab text; v_epi text;
begin
  if d is null then return null; end if;
  if d ? 'colaborador_id' and d->>'colaborador_id' is not null then
    select nome into v_colab from colaboradores where id = (d->>'colaborador_id')::uuid;
  end if;
  if d ? 'epi_id' and d->>'epi_id' is not null then
    select nome into v_epi from epis where id = (d->>'epi_id')::uuid;
  end if;
  return left(case p_tabela
    when 'movimentacoes_epi' then concat_ws(' · ', coalesce(v_colab, d->>'colaborador_nome_informado'), coalesce(v_epi, d->>'epi_nome_original'), nullif('×' || coalesce(d->>'quantidade', ''), '×'))
    when 'estoque_entradas_manuais' then concat_ws(' · ', v_epi, nullif('×' || coalesce(d->>'quantidade', ''), '×'), d->>'motivo')
    when 'epi_variantes' then concat_ws(' · ', v_epi, nullif('C.A. ' || coalesce(d->>'ca', ''), 'C.A. '))
    when 'nfe_entradas' then concat_ws(' · ', nullif('NF ' || coalesce(d->>'numero', ''), 'NF '), d->>'emitente_nome')
    when 'nfe_entrada_itens' then d->>'descricao'
    when 'termos_epi' then v_colab
    when 'entregas_programadas' then concat_ws(' · ', v_colab, d->>'data_prevista')
    when 'bolsas_epi' then concat_ws(' · ', nullif('Bolsa ' || coalesce(d->>'numero', ''), 'Bolsa '), v_colab)
    when 'checklists_epi' then concat_ws(' · ', coalesce(d->>'motorista_nome', v_colab), d->>'data')
    when 'deposito_itens' then concat_ws(' · ', d->>'peca', d->>'tamanho')
    when 'ordens_servico' then concat_ws(' · ', d->>'funcao', d->>'setor')
    when 'usuarios_autorizados' then coalesce(d->>'nome', d->>'email')
    when 'ciepi_registros' then concat_ws(' · ', d->>'ci', d->>'nome')
    when 'avisos_config' then 'Aviso ' || coalesce(d->>'tipo', '')
    else coalesce(d->>'nome', d->>'descricao', d->>'id')
  end, 200);
exception when others then
  return null; -- rótulo é enfeite: nunca pode travar a gravação
end;
$$;

create or replace function public.epi_historico_gatilho()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- Campos que não entram: carimbos automáticos e textos muito grandes.
  v_fora text[] := array['created_at','updated_at','imagem_updated_at','xml_original','texto'];
  v_old jsonb; v_new jsonb; v_antes jsonb := '{}'; v_depois jsonb := '{}';
  v_claims jsonb; v_uid uuid; v_email text; k text; d jsonb;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old) - v_fora; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new) - v_fora; end if;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if (v_old -> k) is distinct from (v_new -> k) then
        v_antes := v_antes || jsonb_build_object(k, v_old -> k);
        v_depois := v_depois || jsonb_build_object(k, v_new -> k);
      end if;
    end loop;
    if v_depois = '{}'::jsonb then return null; end if; -- nada de verdade mudou
  end if;

  begin v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb; exception when others then v_claims := null; end;
  begin v_uid := nullif(v_claims->>'sub', '')::uuid; exception when others then v_uid := null; end;
  v_email := case when v_claims->>'role' = 'service_role' then 'sistema' else lower(nullif(v_claims->>'email', '')) end;

  d := coalesce(v_new, v_old);
  -- O registro nunca pode impedir a gravação de verdade: se falhar, só avisa no log.
  begin
  insert into historico_alteracoes (tabela, registro, rotulo, acao, usuario_id, usuario_email, antes, depois)
  values (
    tg_table_name,
    coalesce(d->>'id', d->>'email', d->>'tipo'),
    epi_historico_rotulo(tg_table_name, coalesce(to_jsonb(new), to_jsonb(old))),
    case tg_op when 'INSERT' then 'incluiu' when 'UPDATE' then 'editou' else 'apagou' end,
    v_uid, coalesce(v_email, case when v_uid is null then 'sistema' end),
    case tg_op when 'INSERT' then null when 'UPDATE' then v_antes else v_old end,
    case tg_op when 'DELETE' then null when 'UPDATE' then v_depois else v_new end
  );
  exception when others then
    raise warning 'historico_alteracoes: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.epi_historico_gatilho() from public, anon, authenticated;
revoke execute on function public.epi_historico_rotulo(text, jsonb) from public, anon;

do $$
declare t text;
begin
  foreach t in array array[
    'colaboradores','epis','epi_variantes','movimentacoes_epi','estoque_entradas_manuais',
    'nfe_entradas','nfe_entrada_itens','termos_epi','entregas_programadas','bolsas_epi',
    'checklists_epi','depositos','deposito_itens','ordens_servico','usuarios_autorizados',
    'perfis','ciepi_registros','avisos_config'
  ] loop
    execute format('drop trigger if exists zz_historico on public.%I', t);
    execute format('create trigger zz_historico after insert or update or delete on public.%I for each row execute function public.epi_historico_gatilho()', t);
  end loop;
end $$;
