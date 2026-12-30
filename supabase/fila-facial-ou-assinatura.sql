-- Fila de entregas: basta UMA validação do colaborador, facial ou assinatura,
-- como na Entrega avulsa. Antes a confirmação exigia as duas. O resto da função
-- é o mesmo: termo assinado, sala de uniformes e baixa no estoque.
begin;
do $m$
declare v text := pg_get_functiondef('public.epi_confirmar_entrega(uuid,jsonb,text,jsonb)'::regprocedure); n text;
begin
  if position('Faça a facial ou a assinatura' in v) > 0 then return; end if; -- já aplicado
  n := replace(v, $a$  if coalesce(p_validacao->>'assinatura_path', '') = '' then raise exception 'Falta a assinatura do colaborador.'; end if;$a$,
$b$  if coalesce(p_validacao->>'assinatura_path', '') = '' and coalesce((p_validacao->>'facial_ok')::boolean, false) is not true then
    raise exception 'Faça a facial ou a assinatura do colaborador.';
  end if;$b$);
  if n = v then raise exception 'trecho da assinatura não encontrado'; end if;
  v := n;
  n := replace(v, $a$  if coalesce((p_validacao->>'facial_ok')::boolean, false) is not true then raise exception 'Falta a validação facial.'; end if;
$a$, '');
  if n = v then raise exception 'trecho da facial não encontrado'; end if;
  v := n;
  n := replace(v, $a$p_validacao->>'assinatura_path', true, nullif$a$, $b$nullif(p_validacao->>'assinatura_path', ''), nullif(coalesce((p_validacao->>'facial_ok')::boolean, false), false), nullif$b$);
  if n = v then raise exception 'trecho da gravação não encontrado'; end if;
  execute n;
end $m$;
commit;
