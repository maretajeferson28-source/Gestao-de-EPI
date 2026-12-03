-- Check-list de EPI da bolsa do motorista (papel "Check-list EPI's").
-- Preenchido no celular por quem tem a permissão "checklist.consultar"
-- (Perfis → Entregas → Check-list no celular) ou pelo administrador.
-- Cada EPI é marcado OK, Trocar (faltando ou ruim) ou N/A (só nos opcionais).
-- As assinaturas ficam no bucket privado "checklists-epi".
-- Só CRIA coisas novas: não mexe em nenhuma tabela que já existe.

create table if not exists public.checklists_epi (
  id uuid primary key default gen_random_uuid(),
  data date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  colaborador_id uuid not null references public.colaboradores(id) on delete restrict,
  motorista_nome text not null,
  numero_bolsa text,
  responsavel_nome text not null,
  observacoes text,
  assinatura_responsavel_path text not null,
  assinatura_motorista_path text not null,
  created_by uuid default auth.uid(),
  created_by_email text default (auth.jwt()->>'email'),
  created_at timestamptz not null default now()
);
create index if not exists checklists_epi_colab_idx on public.checklists_epi(colaborador_id, data desc);

create table if not exists public.checklists_epi_itens (
  id uuid primary key default gen_random_uuid(),
  checklist_id uuid not null references public.checklists_epi(id) on delete cascade,
  ordem integer not null default 0,
  descricao text not null,
  extra boolean not null default false,
  observacao text,
  ca text,
  quantidade numeric check (quantidade is null or (quantidade >= 0 and quantidade::text not in ('NaN', 'Infinity'))),
  condicao text not null check (condicao in ('ok', 'trocar', 'na'))
);
create index if not exists checklists_epi_itens_chk_idx on public.checklists_epi_itens(checklist_id);

alter table public.checklists_epi enable row level security;
alter table public.checklists_epi_itens enable row level security;
revoke all on public.checklists_epi, public.checklists_epi_itens from public, anon, authenticated;
grant select on public.checklists_epi, public.checklists_epi_itens to authenticated;
grant all on public.checklists_epi, public.checklists_epi_itens to service_role;
-- Leitura: administrador vê tudo; quem preenche vê só os que ele mesmo fez.
drop policy if exists leitura on public.checklists_epi;
create policy leitura on public.checklists_epi for select to authenticated
  using ((select epi_private.is_admin()) or created_by = (select auth.uid()));
drop policy if exists leitura on public.checklists_epi_itens;
create policy leitura on public.checklists_epi_itens for select to authenticated
  using (exists (select 1 from public.checklists_epi c where c.id = checklist_id
                  and ((select epi_private.is_admin()) or c.created_by = (select auth.uid()))));

-- Grava o check-list com todos os itens de uma vez (ou nada).
-- p: { id, colaborador_id, numero_bolsa, responsavel_nome, observacoes,
--      assinatura_responsavel_path, assinatura_motorista_path,
--      itens: [{ descricao, extra, observacao, ca, quantidade, condicao }] }
create or replace function public.epi_salvar_checklist(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_colab public.colaboradores; v_item jsonb; v_ordem int := 0;
begin
  if auth.uid() is null or not epi_private.pode_algum('{checklist.consultar}') then
    raise exception 'Você não tem permissão para fazer check-list.' using errcode = '42501';
  end if;
  select * into v_colab from public.colaboradores where id = nullif(p->>'colaborador_id', '')::uuid;
  if v_colab.id is null then raise exception 'Escolha o motorista.'; end if;
  if coalesce(trim(p->>'responsavel_nome'), '') = '' then raise exception 'Falta o nome do responsável.'; end if;
  if coalesce(p->>'assinatura_responsavel_path', '') = '' then raise exception 'Falta a assinatura do responsável.'; end if;
  if coalesce(p->>'assinatura_motorista_path', '') = '' then raise exception 'Falta a assinatura do motorista.'; end if;
  if jsonb_typeof(p->'itens') <> 'array' or jsonb_array_length(p->'itens') = 0 then raise exception 'O check-list está sem itens.'; end if;

  insert into public.checklists_epi(id, colaborador_id, motorista_nome, numero_bolsa, responsavel_nome, observacoes,
      assinatura_responsavel_path, assinatura_motorista_path)
    values (v_id, v_colab.id, v_colab.nome, nullif(trim(coalesce(p->>'numero_bolsa', '')), ''), trim(p->>'responsavel_nome'),
      nullif(trim(coalesce(p->>'observacoes', '')), ''), p->>'assinatura_responsavel_path', p->>'assinatura_motorista_path');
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

-- Assinaturas: quem pode fazer check-list envia; só o administrador lê.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('checklists-epi', 'checklists-epi', false, 2097152, array['image/png'])
  on conflict (id) do nothing;
drop policy if exists checklists_epi_envio on storage.objects;
create policy checklists_epi_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'checklists-epi' and (select epi_private.pode_algum('{checklist.consultar}')));
drop policy if exists checklists_epi_admin on storage.objects;
create policy checklists_epi_admin on storage.objects for all to authenticated
  using (bucket_id = 'checklists-epi' and (select epi_private.is_admin()))
  with check (bucket_id = 'checklists-epi' and (select epi_private.is_admin()));

notify pgrst, 'reload schema';
