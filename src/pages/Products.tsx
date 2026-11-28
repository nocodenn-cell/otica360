import React, { useState, useMemo } from 'react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { formatCurrency, formatDate, CATEGORY_LABELS } from '../utils/format';
import { Product, ProductCategory, StockMovement } from '../types';
import {
  STOCK_MOVEMENT_LABELS,
  StockOperationType,
  sortStockMovements,
  stockStatus,
} from '../utils/stock';
import {
  Plus, Search, Edit2, X, Package, ArrowDownUp, History,
} from 'lucide-react';

type StockFilter = 'all' | 'restock' | 'out' | 'low' | 'uncontrolled';

interface ProductForm {
  name: string;
  category: ProductCategory;
  price: number;
  cost: number;
  code: string;
  active: boolean;
  stockQuantity: number;
  minStock: number;
}

const EMPTY_FORM: ProductForm = {
  name: '',
  category: 'frames',
  price: 0,
  cost: 0,
  code: '',
  active: true,
  stockQuantity: 0,
  minStock: 0,
};

const STOCK_BADGE_CLASS: Record<string, string> = {
  normal: 'bg-green-100 text-green-700',
  low: 'bg-yellow-100 text-yellow-800',
  out: 'bg-red-100 text-red-700',
  uncontrolled: 'bg-gray-100 text-gray-500',
};

export default function Products() {
  const { state, addProduct, updateProduct, registerStockMovement, showToast } = useApp();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<string[]>([]);
  const [movementTarget, setMovementTarget] = useState<Product | null>(null);
  const [movementType, setMovementType] = useState<StockOperationType>('entry');
  const [movementQty, setMovementQty] = useState(1);
  const [movementNotes, setMovementNotes] = useState('');
  const [movementError, setMovementError] = useState('');

  const counts = useMemo(() => {
    return state.products.reduce(
      (acc, product) => {
        const status = stockStatus(product);
        if (status === 'out') acc.out += 1;
        if (status === 'low') acc.low += 1;
        if (status === 'uncontrolled') acc.uncontrolled += 1;
        return acc;
      },
      { low: 0, out: 0, uncontrolled: 0 },
    );
  }, [state.products]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return state.products
      .filter(p => (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        CATEGORY_LABELS[p.category].toLowerCase().includes(q)
      ))
      .filter(p => {
        if (filter === 'all') return true;
        const status = stockStatus(p);
        if (filter === 'restock') return status === 'low' || status === 'out';
        return status === filter;
      });
  }, [state.products, search, filter]);

  const history = useMemo(
    () => sortStockMovements(state.stockMovements).slice(0, 50),
    [state.stockMovements],
  );

  const referenceLabel = (movement: StockMovement) => {
    if (movement.referenceType === 'sale' && movement.referenceId) {
      const sale = state.sales.find(s => s.id === movement.referenceId);
      return sale ? `Venda ${sale.number}` : `Venda ${movement.referenceId.slice(0, 8)}`;
    }
    return 'Manual';
  };

  const handleSave = async () => {
    const errs: string[] = [];
    if (!form.name.trim()) errs.push('Nome é obrigatório');
    if (form.price <= 0) errs.push('Preço deve ser maior que zero');
    if (!Number.isInteger(form.minStock) || form.minStock < 0) errs.push('Estoque mínimo deve ser um número inteiro não negativo');
    if (!editingId && (!Number.isInteger(form.stockQuantity) || form.stockQuantity < 0)) {
      errs.push('Estoque inicial deve ser um número inteiro não negativo');
    }
    if (errs.length > 0) { setErrors(errs); return; }

    if (editingId) {
      const ok = await updateProduct(editingId, {
        name: form.name,
        category: form.category,
        price: form.price,
        cost: form.cost,
        code: form.code,
        minStock: form.minStock,
      });
      if (!ok) return;
      showToast('Produto atualizado!');
    } else {
      const ok = await addProduct({
        name: form.name,
        category: form.category,
        price: form.price,
        cost: form.cost,
        code: form.code,
        active: form.active,
        stockQuantity: form.stockQuantity,
        minStock: form.minStock,
      });
      if (!ok) return;
    }
    resetForm();
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setShowForm(false);
    setErrors([]);
  };

  const handleEdit = (p: Product) => {
    setForm({
      name: p.name,
      category: p.category,
      price: p.price,
      cost: p.cost,
      code: p.code,
      active: p.active,
      stockQuantity: p.stockQuantity ?? 0,
      minStock: p.minStock,
    });
    setEditingId(p.id);
    setShowForm(true);
  };

  const toggleActive = async (id: string, active: boolean) => {
    const ok = await updateProduct(id, { active: !active });
    if (ok) showToast(active ? 'Produto desativado.' : 'Produto ativado.');
  };

  const openMovement = (product: Product) => {
    setMovementTarget(product);
    setMovementType('entry');
    setMovementQty(1);
    setMovementNotes('');
    setMovementError('');
  };

  const closeMovement = () => {
    setMovementTarget(null);
    setMovementError('');
  };

  const handleMovement = async () => {
    if (!movementTarget) return;
    const target = movementTarget;
    if (!Number.isInteger(movementQty)) {
      setMovementError('Informe uma quantidade inteira.');
      return;
    }
    if (movementType === 'entry' && movementQty <= 0) {
      setMovementError('A quantidade de entrada deve ser maior que zero.');
      return;
    }
    if (movementType === 'adjustment' && movementQty < 0) {
      setMovementError('A quantidade ajustada não pode ser negativa.');
      return;
    }
    if (
      movementType === 'adjustment' &&
      target.stockQuantity !== null &&
      movementQty === target.stockQuantity
    ) {
      showToast('O estoque já está nessa quantidade.');
      return;
    }

    const ok = await registerStockMovement({
      productId: target.id,
      type: movementType,
      quantity: movementQty,
      notes: movementNotes.trim(),
    });
    if (ok) closeMovement();
  };

  const filterButton = (value: StockFilter, label: string, count: number, color: string) => (
    <button
      onClick={() => setFilter(filter === value ? 'all' : value)}
      className={`text-left rounded-xl border p-4 transition-colors ${
        filter === value ? 'border-blue-400 bg-blue-50' : 'border-gray-100 bg-white hover:bg-gray-50'
      }`}
    >
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-2xl font-bold ${color}`}>{count}</p>
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h2 className="page-title">Produtos</h2>
        {can('create') && (
          <button onClick={() => setShowForm(true)} className="flex items-center gap-1 px-3 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">
            <Plus className="w-4 h-4" /> Novo Produto
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {filterButton('out', 'Sem estoque', counts.out, 'text-red-600')}
        {filterButton('low', 'Estoque baixo', counts.low, 'text-yellow-600')}
        {filterButton('restock', 'Precisam de reposição', counts.low + counts.out, 'text-orange-600')}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar produtos..." className="w-full pl-10 pr-4 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
      </div>

      <div className="flex items-center gap-2 text-sm text-gray-500">
        <span>{filtered.length} produto(s)</span>
        {filter !== 'all' && (
          <button onClick={() => setFilter('all')} className="text-blue-600 hover:text-blue-800">Limpar filtro</button>
        )}
      </div>

      <div className="surface overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-gray-400">
            <Package className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p>{state.products.length === 0 ? 'Nenhum produto cadastrado.' : 'Nenhum produto neste filtro.'}</p>
            <p className="text-sm mt-1">Cadastre armações, lentes, óculos de sol e acessórios.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr className="text-left text-gray-500">
                  <th className="px-4 py-3">Produto</th>
                  <th className="px-4 py-3 hidden md:table-cell">Categoria</th>
                  <th className="px-4 py-3 hidden lg:table-cell">Código</th>
                  <th className="px-4 py-3 text-center">Estoque</th>
                  <th className="px-4 py-3 text-center hidden sm:table-cell">Mínimo</th>
                  <th className="px-4 py-3 text-right">Preço</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(p => {
                  const status = stockStatus(p);
                  return (
                    <tr key={p.id} className="border-t border-gray-50 hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-800">{p.name}</td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <span className="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-600">{CATEGORY_LABELS[p.category]}</span>
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-gray-500">{p.code || '—'}</td>
                      <td className="px-4 py-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STOCK_BADGE_CLASS[status]}`}>
                          {status === 'uncontrolled' ? 'Sem controle' : `${p.stockQuantity} un.`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center hidden sm:table-cell text-gray-500">{p.minStock}</td>
                      <td className="px-4 py-3 text-right font-medium">{formatCurrency(p.price)}</td>
                      <td className="px-4 py-3">
                        <button onClick={() => toggleActive(p.id, p.active)} className={`px-2 py-0.5 rounded-full text-xs ${p.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                          {p.active ? 'Ativo' : 'Inativo'}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {can('edit') && (
                            <button
                              onClick={() => openMovement(p)}
                              className="p-1.5 text-gray-400 hover:text-green-600 rounded"
                              title="Movimentar estoque"
                            >
                              <ArrowDownUp className="w-4 h-4" />
                            </button>
                          )}
                          <button onClick={() => handleEdit(p)} className="p-1.5 text-gray-400 hover:text-blue-600 rounded" title="Editar produto">
                            <Edit2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
        <div className="flex items-center gap-2 mb-3">
          <History className="w-5 h-5 text-gray-500" />
          <h3 className="font-semibold text-gray-800">Histórico de movimentações</h3>
          <span className="text-xs text-gray-400">({state.stockMovements.length})</span>
        </div>
        {history.length === 0 ? (
          <p className="text-sm text-gray-400">Nenhuma movimentação registrada.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="py-2 pr-3">Data</th>
                  <th className="py-2 pr-3">Produto</th>
                  <th className="py-2 pr-3">Tipo</th>
                  <th className="py-2 pr-3 text-right">Qtd.</th>
                  <th className="py-2 pr-3 text-right">Saldo</th>
                  <th className="py-2">Referência</th>
                </tr>
              </thead>
              <tbody>
                {history.map(movement => (
                  <tr key={movement.id} className="border-b border-gray-50">
                    <td className="py-2 pr-3 text-gray-600">{formatDate(movement.date)}</td>
                    <td className="py-2 pr-3 text-gray-800">{movement.productName}</td>
                    <td className="py-2 pr-3">
                      <span className="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-600">
                        {STOCK_MOVEMENT_LABELS[movement.type]}
                      </span>
                    </td>
                    <td className={`py-2 pr-3 text-right font-medium ${movement.quantity < 0 ? 'text-red-600' : 'text-green-600'}`}>
                      {movement.quantity > 0 ? '+' : ''}{movement.quantity}
                    </td>
                    <td className="py-2 pr-3 text-right text-gray-600">{movement.balanceAfter ?? '—'}</td>
                    <td className="py-2 text-gray-500">{referenceLabel(movement)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Product Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">{editingId ? 'Editar Produto' : 'Novo Produto'}</h3>
              <button onClick={resetForm}><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            {errors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                {errors.map((e, i) => <p key={i} className="text-sm text-red-700">{e}</p>)}
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">Nome *</label>
                <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Categoria</label>
                <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value as ProductCategory })} className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm">
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">Preço de venda *</label>
                  <input type="number" step="0.01" value={form.price || ''} onChange={e => setForm({ ...form, price: parseFloat(e.target.value) || 0 })} className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Custo (opcional)</label>
                  <input type="number" step="0.01" value={form.cost || ''} onChange={e => setForm({ ...form, cost: parseFloat(e.target.value) || 0 })} className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">{editingId ? 'Estoque atual' : 'Estoque inicial'}</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    disabled={!!editingId}
                    value={editingId ? form.stockQuantity : (form.stockQuantity || 0)}
                    onChange={e => setForm({ ...form, stockQuantity: parseInt(e.target.value, 10) || 0 })}
                    className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm disabled:bg-gray-100 disabled:text-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {editingId && (
                    <p className="text-xs text-gray-400 mt-1">Use &quot;Movimentar&quot; para alterar o saldo.</p>
                  )}
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Estoque mínimo</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={form.minStock}
                    onChange={e => setForm({ ...form, minStock: parseInt(e.target.value, 10) || 0 })}
                    className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Código (opcional)</label>
                <input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={handleSave} className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
                {editingId ? 'Salvar' : 'Cadastrar'}
              </button>
              <button onClick={resetForm} className="px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* Stock Movement Modal */}
      {movementTarget && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">Movimentar estoque</h3>
              <button onClick={closeMovement}><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            <div className="bg-gray-50 rounded-lg p-3 mb-4">
              <p className="font-medium text-gray-800">{movementTarget.name}</p>
              <p className="text-sm text-gray-500">
                Saldo atual: {movementTarget.stockQuantity === null ? 'sem controle' : `${movementTarget.stockQuantity} un.`}
              </p>
            </div>
            {movementError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-3">
                <p className="text-sm text-red-700">{movementError}</p>
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">Tipo</label>
                <select
                  value={movementType}
                  onChange={e => setMovementType(e.target.value as StockOperationType)}
                  className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm"
                >
                  <option value="entry">Entrada</option>
                  <option value="adjustment">Ajuste manual</option>
                </select>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {movementType === 'entry' ? 'Quantidade a adicionar' : 'Nova quantidade em estoque'}
                </label>
                <input
                  type="number"
                  min={movementType === 'entry' ? 1 : 0}
                  step={1}
                  value={movementQty}
                  onChange={e => setMovementQty(e.target.value === '' ? 0 : Number(e.target.value))}
                  className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Observação (opcional)</label>
                <input
                  value={movementNotes}
                  onChange={e => setMovementNotes(e.target.value)}
                  className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={handleMovement} className="flex-1 px-4 py-2.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700">
                Confirmar
              </button>
              <button onClick={closeMovement} className="px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600">Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
