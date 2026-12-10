-- Notas Fiscais: editar os vínculos de uma nota já salva, linha por linha.
-- Mexe só em EPI, C.A./C.I. e quantidade para estoque de cada item. A nota,
-- o XML, as quantidades e os valores da nota ficam como estão.
--   p_itens: [{ "id": uuid, "epi_id": uuid|null, "ca": text|null, "quantidade_estoque": numeric|null, "fora": bool }]
-- "fora": linha que não é EPI (ex.: talabarte do kit do cinto). Fica fora do
-- estoque de propósito e não conta como "sem vínculo" (dados->>'fora').
create or replace function public.epi_nfe_editar_itens(p_nota uuid, p_itens jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_item jsonb;
  v_id uuid;
  v_epi uuid;
  v_qtd numeric;
  v_ca text;
  v_fora boolean;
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
$$;
revoke all on function public.epi_nfe_editar_itens(uuid,jsonb) from public, anon;
grant execute on function public.epi_nfe_editar_itens(uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
