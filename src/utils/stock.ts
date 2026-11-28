import { v4 as uuid } from 'uuid';
import { Product, Sale, SaleItem, StockMovement, StockMovementType, StockStatus } from '../types';

export type StockOperationType = 'entry' | 'adjustment';

export interface StockOperationInput {
  productId: string;
  type: StockOperationType;
  quantity: number;
  date: string;
  notes?: string;
}

export interface StockOperationResult {
  products: Product[];
  movement: StockMovement | null;
}

export function isStockControlled(product: Pick<Product, 'stockQuantity'>): boolean {
  return product.stockQuantity !== null && product.stockQuantity !== undefined;
}

export function stockStatus(product: Pick<Product, 'stockQuantity' | 'minStock'>): StockStatus {
  if (!isStockControlled(product)) return 'uncontrolled';
  if (product.stockQuantity! <= 0) return 'out';
  if (product.minStock > 0 && product.stockQuantity! <= product.minStock) return 'low';
  return 'normal';
}

export function needsRestock(product: Pick<Product, 'stockQuantity' | 'minStock'>): boolean {
  const status = stockStatus(product);
  return status === 'low' || status === 'out';
}

function assertInteger(value: number, message: string): void {
  if (!Number.isInteger(value)) throw new Error(message);
}

function aggregateSaleQuantities(items: SaleItem[]): Map<string, number> {
  const quantities = new Map<string, number>();
  for (const item of items) {
    if (!item.productId) continue;
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  return quantities;
}

export function checkStockAvailability(
  products: Product[],
  items: SaleItem[],
): string | null {
  const byId = new Map(products.map(product => [product.id, product]));
  const quantities = aggregateSaleQuantities(items);

  for (const [productId, requested] of quantities) {
    const product = byId.get(productId);
    if (!product || !isStockControlled(product)) continue;
    const available = product.stockQuantity!;
    if (requested > available) {
      return `Estoque insuficiente para "${product.name}": disponível ${available}, solicitado ${requested}.`;
    }
  }
  return null;
}

export function applySaleStock(
  products: Product[],
  items: SaleItem[],
  saleId: string,
  date: string,
): { products: Product[]; movements: StockMovement[] } {
  const byId = new Map(products.map(product => [product.id, product]));
  const quantities = aggregateSaleQuantities(items);
  const movements: StockMovement[] = [];
  const now = new Date().toISOString();

  for (const [productId, requested] of quantities) {
    const product = byId.get(productId);
    if (!product || !isStockControlled(product)) continue;
    const balanceAfter = product.stockQuantity! - requested;
    byId.set(productId, { ...product, stockQuantity: balanceAfter, updatedAt: now });
    movements.push({
      id: uuid(),
      organizationId: product.organizationId,
      productId,
      productName: product.name,
      type: 'sale',
      quantity: -requested,
      balanceAfter,
      referenceId: saleId,
      referenceType: 'sale',
      date,
      notes: '',
      createdAt: now,
    });
  }

  return {
    products: products.map(product => byId.get(product.id) ?? product),
    movements,
  };
}

export function applyStockOperation(
  products: Product[],
  input: StockOperationInput,
): StockOperationResult {
  const product = products.find(p => p.id === input.productId);
  if (!product) throw new Error('Produto não encontrado.');

  assertInteger(input.quantity, 'Informe uma quantidade inteira.');
  if (input.type === 'entry' && input.quantity <= 0) {
    throw new Error('A quantidade de entrada deve ser maior que zero.');
  }
  if (input.type === 'adjustment' && input.quantity < 0) {
    throw new Error('A quantidade ajustada não pode ser negativa.');
  }

  const current = product.stockQuantity ?? 0;
  const nextQuantity = input.type === 'entry' ? current + input.quantity : input.quantity;
  const delta = nextQuantity - current;

  if (isStockControlled(product) && delta === 0) {
    return { products, movement: null };
  }

  const now = new Date().toISOString();
  const movement: StockMovement = {
    id: uuid(),
    organizationId: product.organizationId,
    productId: product.id,
    productName: product.name,
    type: input.type,
    quantity: delta,
    balanceAfter: nextQuantity,
    referenceId: null,
    referenceType: 'manual',
    date: input.date,
    notes: input.notes ?? '',
    createdAt: now,
  };

  return {
    products: products.map(p => (
      p.id === product.id ? { ...p, stockQuantity: nextQuantity, updatedAt: now } : p
    )),
    movement,
  };
}

export function restoreSaleStock(
  products: Product[],
  sale: Sale,
  existingMovements: StockMovement[],
  date: string,
): { products: Product[]; movements: StockMovement[] } {
  const alreadyRestored = existingMovements.some(
    movement => movement.type === 'cancellation' && movement.referenceId === sale.id,
  );
  if (alreadyRestored) return { products, movements: [] };

  const saleMovements = existingMovements.filter(
    movement => movement.type === 'sale' && movement.referenceId === sale.id,
  );
  if (saleMovements.length === 0) return { products, movements: [] };

  const byId = new Map(products.map(product => [product.id, product]));
  const movements: StockMovement[] = [];
  const now = new Date().toISOString();

  for (const saleMovement of saleMovements) {
    const product = byId.get(saleMovement.productId);
    if (!product) continue;
    const restored = Math.abs(saleMovement.quantity);
    const balanceAfter = (product.stockQuantity ?? 0) + restored;
    byId.set(product.id, { ...product, stockQuantity: balanceAfter, updatedAt: now });
    movements.push({
      id: uuid(),
      organizationId: product.organizationId,
      productId: product.id,
      productName: product.name,
      type: 'cancellation',
      quantity: restored,
      balanceAfter,
      referenceId: sale.id,
      referenceType: 'sale',
      date,
      notes: 'Estorno por cancelamento da venda.',
      createdAt: now,
    });
  }

  return {
    products: products.map(product => byId.get(product.id) ?? product),
    movements,
  };
}

export function sortStockMovements(movements: StockMovement[]): StockMovement[] {
  return [...movements].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    return byDate !== 0 ? byDate : b.createdAt.localeCompare(a.createdAt);
  });
}

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  entry: 'Entrada',
  sale: 'Saída por venda',
  adjustment: 'Ajuste manual',
  cancellation: 'Estorno por cancelamento',
};

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  normal: 'Normal',
  low: 'Estoque baixo',
  out: 'Sem estoque',
  uncontrolled: 'Sem controle',
};
