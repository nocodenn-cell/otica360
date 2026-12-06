import { describe, it, expect, beforeEach } from 'vitest';
import {
  addProduct,
  addSale,
  addStockMovement,
  loadState,
  updateSaleStatus,
} from '../src/utils/storage';
import {
  checkStockAvailability,
  needsRestock,
  stockStatus,
} from '../src/utils/stock';
import { AppState, Product } from '../src/types';

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { store = {}; },
  };
})();

Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock });

function productInput(name: string, stockQuantity: number | null, minStock = 0) {
  return {
    name,
    category: 'frames' as const,
    price: 100,
    cost: 50,
    code: '',
    active: true,
    stockQuantity,
    minStock,
  };
}

function saleInput(product: Product, quantity: number) {
  return {
    number: 'V00001',
    customerId: null,
    customerName: 'Cliente',
    date: '2026-11-03',
    items: [{
      id: 'item-1',
      productId: product.id,
      productName: product.name,
      quantity,
      unitPrice: 100,
      discount: 0,
      total: quantity * 100,
    }],
    subtotal: quantity * 100,
    discount: 0,
    total: quantity * 100,
    paymentMethod: 'pix' as const,
    status: 'completed' as const,
    origin: 'unknown' as const,
    responsible: '',
    notes: '',
  };
}

describe('indicadores de estoque', () => {
  it('produto com estoque normal', () => {
    expect(stockStatus({ stockQuantity: 10, minStock: 3 })).toBe('normal');
    expect(needsRestock({ stockQuantity: 10, minStock: 3 })).toBe(false);
  });

  it('produto com estoque baixo', () => {
    expect(stockStatus({ stockQuantity: 3, minStock: 3 })).toBe('low');
    expect(needsRestock({ stockQuantity: 3, minStock: 3 })).toBe(true);
  });

  it('produto sem estoque', () => {
    expect(stockStatus({ stockQuantity: 0, minStock: 0 })).toBe('out');
    expect(needsRestock({ stockQuantity: 0, minStock: 0 })).toBe(true);
  });

  it('produto legado sem controle de estoque', () => {
    expect(stockStatus({ stockQuantity: null, minStock: 0 })).toBe('uncontrolled');
    expect(needsRestock({ stockQuantity: null, minStock: 0 })).toBe(false);
  });
});

describe('compatibilidade com dados antigos', () => {
  it('estado persistido sem campos de estoque carrega como produto sem controle', () => {
    localStorageMock.clear();
    localStorageMock.setItem('atelie_da_otica_data', JSON.stringify({
      organization: { id: 'org-default', name: 'X', createdAt: '2026-01-01T00:00:00Z' },
      user: { id: 'u', organizationId: 'org-default', name: '', email: '', role: 'admin', createdAt: '2026-01-01T00:00:00Z' },
      customers: [], sales: [], leads: [], quotes: [], followUps: [],
      messageEvents: [], messageTemplates: [], campaigns: [], auditLogs: [],
      products: [{ id: 'p1', organizationId: 'org-default', name: 'Antigo', category: 'frames', price: 10, cost: 5, code: '', active: true, createdAt: 'x', updatedAt: 'x' }],
    }));

    const loaded = loadState();
    expect(loaded.products[0].stockQuantity).toBeNull();
    expect(loaded.products[0].minStock).toBe(0);
    expect(loaded.stockMovements).toEqual([]);
  });
});

describe('entrada e ajuste manual', () => {
  let state: AppState;
  let product: Product;

  beforeEach(() => {
    localStorageMock.clear();
    state = loadState();
    state = addProduct(state, productInput('Armação', 2, 1));
    product = state.products[0];
  });

  it('registra entrada de mercadoria e atualiza saldo', () => {
    const next = addStockMovement(state, {
      productId: product.id,
      type: 'entry',
      quantity: 3,
      date: '2026-11-03',
      notes: 'Compra fornecedor',
    });

    expect(next.products[0].stockQuantity).toBe(5);
    expect(next.stockMovements).toHaveLength(1);
    expect(next.stockMovements[0]).toMatchObject({
      productId: product.id,
      type: 'entry',
      quantity: 3,
      balanceAfter: 5,
      referenceType: 'manual',
    });
  });

  it('ajusta a quantidade para cima e para baixo', () => {
    const up = addStockMovement(state, {
      productId: product.id,
      type: 'adjustment',
      quantity: 10,
      date: '2026-11-03',
    });
    expect(up.products[0].stockQuantity).toBe(10);
    expect(up.stockMovements[0].quantity).toBe(8);

    const down = addStockMovement(up, {
      productId: product.id,
      type: 'adjustment',
      quantity: 4,
      date: '2026-11-03',
    });
    expect(down.products[0].stockQuantity).toBe(4);
    expect(down.stockMovements[1].quantity).toBe(-6);
  });

  it('rejeita quantidade inválida sem alterar estado', () => {
    expect(() => addStockMovement(state, {
      productId: product.id,
      type: 'entry',
      quantity: 0,
      date: '2026-11-03',
    })).toThrow(/maior que zero/);
    expect(() => addStockMovement(state, {
      productId: product.id,
      type: 'adjustment',
      quantity: -1,
      date: '2026-11-03',
    })).toThrow(/negativa/);
    expect(() => addStockMovement(state, {
      productId: product.id,
      type: 'entry',
      quantity: 1.5,
      date: '2026-11-03',
    })).toThrow(/inteira/);
  });

  it('permite iniciar controle de produto legado via ajuste', () => {
    const legacyState = addProduct(state, productInput('Legado', null));
    const legacy = legacyState.products[1];
    const next = addStockMovement(legacyState, {
      productId: legacy.id,
      type: 'adjustment',
      quantity: 7,
      date: '2026-11-03',
    });
    expect(next.products[1].stockQuantity).toBe(7);
  });
});

describe('venda e cancelamento', () => {
  let state: AppState;
  let product: Product;

  beforeEach(() => {
    localStorageMock.clear();
    state = loadState();
    state = addProduct(state, productInput('Armação', 5, 2));
    product = state.products[0];
  });

  it('venda concluída baixa o estoque e registra saída', () => {
    const next = addSale(state, saleInput(product, 2));
    expect(next.products[0].stockQuantity).toBe(3);
    expect(next.stockMovements).toHaveLength(1);
    expect(next.stockMovements[0]).toMatchObject({
      type: 'sale',
      quantity: -2,
      balanceAfter: 3,
      referenceId: next.sales[0].id,
      referenceType: 'sale',
    });
  });

  it('agrega itens repetidos do mesmo produto em uma única saída', () => {
    const base = saleInput(product, 2);
    const next = addSale(state, {
      ...base,
      items: [
        ...base.items,
        { ...base.items[0], id: 'item-2', quantity: 1, total: 100 },
      ],
      subtotal: 300,
      total: 300,
    });
    expect(next.products[0].stockQuantity).toBe(2);
    expect(next.stockMovements).toHaveLength(1);
    expect(next.stockMovements[0].quantity).toBe(-3);
  });

  it('bloqueia venda com estoque insuficiente sem gravar venda', () => {
    expect(checkStockAvailability(state.products, saleInput(product, 6).items))
      .toMatch(/Estoque insuficiente/);
    expect(() => addSale(state, saleInput(product, 6))).toThrow(/Estoque insuficiente/);
    expect(state.sales).toHaveLength(0);
    expect(state.products[0].stockQuantity).toBe(5);
  });

  it('permite venda de produto legado sem controle de estoque', () => {
    const legacyState = addProduct(state, productInput('Serviço', null));
    const legacy = legacyState.products[1];
    const next = addSale(legacyState, saleInput(legacy, 99));
    expect(next.sales).toHaveLength(1);
    expect(next.products[1].stockQuantity).toBeNull();
    expect(next.stockMovements).toHaveLength(0);
  });

  it('cancelamento estorna o estoque uma única vez', () => {
    const sold = addSale(state, saleInput(product, 2));
    const saleId = sold.sales[0].id;
    const cancelled = updateSaleStatus(sold, saleId, 'cancelled');

    expect(cancelled.sales[0].status).toBe('cancelled');
    expect(cancelled.products[0].stockQuantity).toBe(5);
    expect(cancelled.stockMovements).toHaveLength(2);
    expect(cancelled.stockMovements[1]).toMatchObject({
      type: 'cancellation',
      quantity: 2,
      balanceAfter: 5,
      referenceId: saleId,
    });

    const again = updateSaleStatus(cancelled, saleId, 'cancelled');
    expect(again.products[0].stockQuantity).toBe(5);
    expect(again.stockMovements).toHaveLength(2);
  });
});
