import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const sql = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/005_stock_control.sql'),
  'utf8',
);

describe('migration 005 — controle de estoque', () => {
  it('adiciona colunas de saldo e mínimo com constraints', () => {
    expect(sql).toMatch(/ADD COLUMN stock_quantity INTEGER/i);
    expect(sql).toMatch(/ADD COLUMN min_stock INTEGER NOT NULL DEFAULT 0/i);
    expect(sql).toMatch(/products_stock_quantity_nonnegative/i);
    expect(sql).toMatch(/products_min_stock_nonnegative/i);
  });

  it('cria stock_movements com tipos válidos e vínculo por organização', () => {
    expect(sql).toMatch(/CREATE TABLE public\.stock_movements/i);
    expect(sql).toMatch(/organization_id UUID NOT NULL REFERENCES public\.organizations/i);
    expect(sql).toMatch(/type IN \('entry', 'sale', 'adjustment', 'cancellation'\)/i);
    expect(sql).toMatch(/quantity INTEGER NOT NULL/i);
    expect(sql).toMatch(/balance_after INTEGER/i);
  });

  it('mantém RLS e apenas leitura/inserção para authenticated', () => {
    expect(sql).toMatch(/ALTER TABLE public\.stock_movements ENABLE ROW LEVEL SECURITY/i);
    expect(sql).toMatch(/CREATE POLICY stock_movements_select/i);
    expect(sql).toMatch(/CREATE POLICY stock_movements_insert/i);
    expect(sql).toMatch(/current_org_id\(\)/i);
    expect(sql).toMatch(/current_user_role\(\) IN \('owner', 'admin', 'operator'\)/i);
    expect(sql).toMatch(/REVOKE ALL ON public\.stock_movements FROM anon/i);
    expect(sql).toMatch(/GRANT SELECT, INSERT ON public\.stock_movements TO authenticated/i);
    expect(sql).not.toMatch(/CREATE POLICY stock_movements_(update|delete)/i);
  });

  it('protege contra duplicidade de saída e estorno por venda/produto', () => {
    expect(sql).toMatch(/uq_stock_movements_sale_product/i);
    expect(sql).toMatch(/uq_stock_movements_cancellation_product/i);
    expect(sql.match(/WHERE type = 'sale'/gi)).toBeTruthy();
    expect(sql.match(/WHERE type = 'cancellation'/gi)).toBeTruthy();
  });

  it('create_sale_with_items valida e baixa estoque na mesma transação', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.create_sale_with_items/i);
    expect(sql).toMatch(/FOR UPDATE/i);
    expect(sql).toMatch(/estoque insuficiente/i);
    expect(sql).toMatch(/UPDATE public\.products\s+SET stock_quantity = v_balance/i);
    expect(sql).toMatch(/INSERT INTO public\.stock_movements[\s\S]*'sale'/i);
  });

  it('apply_stock_movement trata entrada e ajuste com lock', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.apply_stock_movement/i);
    expect(sql).toMatch(/p_type NOT IN \('entry', 'adjustment'\)/i);
    expect(sql).toMatch(/FOR UPDATE/i);
    expect(sql).toMatch(/v_new := v_current \+ p_quantity/i);
    expect(sql).toMatch(/v_delta := v_new - v_current/i);
  });

  it('cancel_sale_with_stock é idempotente e estorna via movimentos', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.cancel_sale_with_stock/i);
    expect(sql).toMatch(/IF v_sale\.status = 'cancelled' THEN\s+RETURN v_sale/i);
    expect(sql).toMatch(/SUM\(ABS\(sm\.quantity\)\)/i);
    expect(sql).toMatch(/'cancellation'/i);
    expect(sql).toMatch(/status = 'cancelled'/i);
  });

  it('não executa operações destrutivas de dados existentes', () => {
    expect(sql).not.toMatch(/DROP TABLE/i);
    expect(sql).not.toMatch(/TRUNCATE/i);
    expect(sql).not.toMatch(/DELETE FROM public\.(products|sales)/i);
  });
});
