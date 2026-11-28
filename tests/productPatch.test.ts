import { describe, it, expect } from 'vitest';
import * as m from '../src/services/db/mappers';
import type { Product } from '../src/types';

// O saldo de estoque não pode ser enviado pelo cliente: a edição não o
// inclui, e a criação o manda à RPC create_product_with_stock.
describe('proteção do saldo de produto no cliente', () => {
  it('o patch de edição nunca carrega stock_quantity', () => {
    const row = m.toDbProductPatch({ name: 'Armação', stockQuantity: 5, minStock: 2 } as Partial<Product>);
    expect(row).not.toHaveProperty('stock_quantity');
    expect(row).toMatchObject({ name: 'Armação', min_stock: 2 });
  });

  it('os dados de criação não carregam saldo (ele vai como parâmetro separado)', () => {
    const row = m.toRpcProductData({ name: 'Lente', price: 10, stockQuantity: 3, minStock: 1 } as Partial<Product>);
    expect(row).not.toHaveProperty('stock_quantity');
    expect(row.min_stock).toBe(1);
    expect(row.name).toBe('Lente');
  });
});
