-- ============================================================
-- Ótica360 — Migration 007: proteção de estoque e vendas
-- PROPOSTA — não aplicar na nuvem sem revisão e aprovação.
--
-- Regra: saldo de estoque, status de venda e importação legada só mudam
-- por RPC SECURITY DEFINER (roda como dono, ignora os grants do
-- authenticated). Os grants de tabela/coluna fecham a escrita direta.
--
-- Depende de 002 (current_org_id, current_user_role, is_org_admin),
-- 005 (stock_movements, RPCs de estoque) e 003 (create_sale_with_items).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Grants: escrita direta fechada
-- ------------------------------------------------------------

-- Produtos: sem INSERT direto (saldo inicial passa pela RPC) e sem
-- UPDATE de stock_quantity. Apenas campos de cadastro.
REVOKE INSERT ON public.products FROM authenticated;
REVOKE UPDATE ON public.products FROM authenticated;
GRANT UPDATE (name, category, price, cost, code, active, min_stock, updated_at)
  ON public.products TO authenticated;

-- Vendas: criação só por create_sale_with_items; status só por
-- set_sale_status / cancel_sale_with_stock. Sem exclusão direta, que
-- apagaria o histórico de estoque ligado à venda.
REVOKE INSERT, UPDATE, DELETE ON public.sales FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.sale_items FROM authenticated;

-- Movimentações: já limitadas a INSERT/SELECT na 005; sem UPDATE/DELETE.
REVOKE UPDATE, DELETE ON public.stock_movements FROM authenticated;

-- ------------------------------------------------------------
-- 2. RPC: criar produto (com saldo inicial controlado)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_product_with_stock(
  p_data JSONB,
  p_initial_stock INTEGER DEFAULT 0
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID := public.current_org_id();
  v_role TEXT := public.current_user_role();
  v_product public.products;
BEGIN
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'sem organização na sessão';
  END IF;
  IF v_role NOT IN ('owner', 'admin', 'operator') THEN
    RAISE EXCEPTION 'papel sem permissão para cadastrar produtos';
  END IF;
  IF NULLIF(BTRIM(p_data->>'name'), '') IS NULL THEN
    RAISE EXCEPTION 'nome do produto é obrigatório';
  END IF;
  IF p_initial_stock IS NULL OR p_initial_stock < 0 THEN
    RAISE EXCEPTION 'estoque inicial deve ser um inteiro não negativo';
  END IF;

  INSERT INTO public.products (
    organization_id, name, category, price, cost, code, active,
    stock_quantity, min_stock
  )
  VALUES (
    v_org,
    BTRIM(p_data->>'name'),
    COALESCE(p_data->>'category', ''),
    COALESCE((p_data->>'price')::NUMERIC, 0),
    COALESCE((p_data->>'cost')::NUMERIC, 0),
    COALESCE(p_data->>'code', ''),
    COALESCE((p_data->>'active')::BOOLEAN, TRUE),
    p_initial_stock,
    COALESCE((p_data->>'min_stock')::INTEGER, 0)
  )
  RETURNING * INTO v_product;

  IF p_initial_stock > 0 THEN
    INSERT INTO public.stock_movements (
      organization_id, product_id, product_name, type, quantity,
      balance_after, reference_id, reference_type, movement_date, notes, created_by
    )
    VALUES (
      v_org, v_product.id, v_product.name, 'entry', p_initial_stock,
      p_initial_stock, NULL, 'manual', CURRENT_DATE, 'Estoque inicial', auth.uid()
    );
  END IF;

  INSERT INTO public.audit_logs (organization_id, user_id, action, entity, entity_id, details)
  VALUES (v_org, auth.uid(), 'CREATE', 'product', v_product.id,
          jsonb_build_object('name', v_product.name, 'initial_stock', p_initial_stock));

  RETURN v_product;
END;
$$;

-- ------------------------------------------------------------
-- 3. RPC: mudar status de venda (exceto cancelamento)
-- Cancelamento tem RPC própria, com estorno de estoque.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_sale_status(p_sale_id UUID, p_status TEXT)
RETURNS public.sales
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID := public.current_org_id();
  v_role TEXT := public.current_user_role();
  v_sale public.sales;
BEGIN
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'sem organização na sessão';
  END IF;
  IF v_role NOT IN ('owner', 'admin', 'operator') THEN
    RAISE EXCEPTION 'papel sem permissão para alterar vendas';
  END IF;
  IF p_status NOT IN ('completed', 'pending', 'refunded') THEN
    RAISE EXCEPTION 'status inválido ou que exige cancelamento próprio';
  END IF;

  SELECT * INTO v_sale
    FROM public.sales
   WHERE id = p_sale_id AND organization_id = v_org
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'venda fora da organização';
  END IF;
  IF v_sale.status = 'cancelled' THEN
    RAISE EXCEPTION 'venda cancelada não muda de status';
  END IF;

  UPDATE public.sales
     SET status = p_status, updated_at = NOW()
   WHERE id = v_sale.id
   RETURNING * INTO v_sale;

  INSERT INTO public.audit_logs (organization_id, user_id, action, entity, entity_id, details)
  VALUES (v_org, auth.uid(), 'UPDATE', 'sale', v_sale.id,
          jsonb_build_object('status', p_status));

  RETURN v_sale;
END;
$$;

-- ------------------------------------------------------------
-- 4. RPC: importação legada em lotes, idempotente
-- Cada lote é uma transação. ON CONFLICT (id) DO NOTHING torna o
-- reenvio seguro. Não toca em saldo: produtos entram com o
-- stock_quantity do legado, e stock_movements entram como histórico.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.import_legacy_chunk(p_table TEXT, p_rows JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org UUID := public.current_org_id();
  v_role TEXT := public.current_user_role();
  v_rows JSONB;
  v_foreign INTEGER;
  v_count INTEGER;
BEGIN
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'sem organização na sessão';
  END IF;
  IF v_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'apenas owner ou admin podem importar o acervo legado';
  END IF;
  IF p_table NOT IN ('message_templates', 'customers', 'products', 'stock_movements',
                     'leads', 'sales', 'sale_items', 'quotes', 'quote_items',
                     'follow_up_tasks', 'message_events', 'marketing_campaigns') THEN
    RAISE EXCEPTION 'tabela legada não permitida: %', p_table;
  END IF;
  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'lote legado inválido';
  END IF;

  -- A organização vem da sessão, nunca do payload.
  SELECT COALESCE(jsonb_agg(elem || jsonb_build_object('organization_id', v_org)), '[]'::jsonb)
    INTO v_rows
    FROM jsonb_array_elements(p_rows) AS elem;

  -- Id já existente em outra organização: recusa o lote inteiro.
  EXECUTE format(
    'SELECT COUNT(*) FROM public.%I t
      WHERE t.id IN (SELECT (e->>''id'')::UUID FROM jsonb_array_elements($1) e)
        AND t.organization_id <> $2', p_table)
    INTO v_foreign USING v_rows, v_org;
  IF v_foreign > 0 THEN
    RAISE EXCEPTION 'registro legado já pertence a outra organização (%)', p_table;
  END IF;

  EXECUTE format(
    'INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(NULL::public.%I, $1)
       ON CONFLICT (id) DO NOTHING', p_table, p_table)
    USING v_rows;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN v_count;
END;
$$;

-- ------------------------------------------------------------
-- 5. Permissões das RPCs
-- ------------------------------------------------------------

REVOKE ALL ON FUNCTION public.create_product_with_stock(JSONB, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_product_with_stock(JSONB, INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_product_with_stock(JSONB, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.set_sale_status(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_sale_status(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_sale_status(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.import_legacy_chunk(TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.import_legacy_chunk(TEXT, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.import_legacy_chunk(TEXT, JSONB) TO authenticated;
