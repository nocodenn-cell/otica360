import React, { useMemo } from 'react';
import { useApp } from '../contexts/AppContext';
import { formatCurrency, formatDate, isOverdue, isToday, ORIGIN_LABELS } from '../utils/format';
import { TrendingUp, Users, ShoppingCart, Target, CalendarCheck, AlertTriangle, DollarSign, BarChart3, ArrowRight } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid } from 'recharts';
import { usePrefersReducedMotion, CHART_ANIMATION } from '../utils/motion';

const CHART_COLORS = ['#2456d6', '#0f9f8f', '#f59e0b', '#8b5cf6', '#ef4444', '#64748b'];

const SALE_STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  completed: { label: 'Concluída', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  cancelled: { label: 'Cancelada', cls: 'bg-red-50 text-red-700 ring-red-600/20' },
  pending: { label: 'Pendente', cls: 'bg-amber-50 text-amber-700 ring-amber-600/20' },
};

function StatTile({ label, value, icon: Icon, tone, index }: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  index: number;
}) {
  return (
    <div className="stagger-in lift surface p-4" style={{ animationDelay: `${Math.min(index, 7) * 40}ms` }}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tone}`}>
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <p className="mt-2 text-xl font-semibold tracking-tight text-gray-900 tabular-nums">{value}</p>
    </div>
  );
}

export default function Dashboard() {
  const { state } = useApp();
  const reducedMotion = usePrefersReducedMotion();
  const chartAnimation = { isAnimationActive: !reducedMotion, animationDuration: CHART_ANIMATION.duration, animationEasing: CHART_ANIMATION.easing };
  const { sales, customers, leads, followUps, quotes } = state;

  const stats = useMemo(() => {
    const validSales = sales.filter(s => s.status === 'completed');
    const totalRevenue = validSales.reduce((sum, s) => sum + s.total, 0);
    const avgTicket = validSales.length > 0 ? totalRevenue / validSales.length : 0;
    const activeLeads = leads.filter(l => !['won', 'lost'].includes(l.stage));
    const wonLeads = leads.filter(l => l.stage === 'won');
    const lostLeads = leads.filter(l => l.stage === 'lost');
    const conversionRate = (wonLeads.length + lostLeads.length) > 0
      ? (wonLeads.length / (wonLeads.length + lostLeads.length)) * 100 : 0;
    const pendingFollowUps = followUps.filter(f => f.status === 'pending' || f.status === 'scheduled');
    const overdueFollowUps = followUps.filter(f => (f.status === 'pending' || f.status === 'scheduled') && isOverdue(f.scheduledDate));
    const todayFollowUps = followUps.filter(f => isToday(f.scheduledDate));
    const pendingQuotes = quotes.filter(q => q.status === 'draft' || q.status === 'sent');

    return { totalRevenue, avgTicket, totalSales: validSales.length, totalCustomers: customers.length, activeLeads: activeLeads.length, conversionRate, pendingFollowUps: pendingFollowUps.length, overdueFollowUps: overdueFollowUps.length, todayFollowUps: todayFollowUps.length, pendingQuotes: pendingQuotes.length };
  }, [sales, customers, leads, followUps, quotes]);

  const salesByOrigin = useMemo(() => {
    const map: Record<string, number> = {};
    sales.filter(s => s.status === 'completed').forEach(s => {
      const key = s.origin || 'unknown';
      map[key] = (map[key] || 0) + s.total;
    });
    return Object.entries(map)
      .map(([name, value]) => ({ name, label: (ORIGIN_LABELS as Record<string, string>)[name] ?? name, value }))
      .sort((a, b) => b.value - a.value);
  }, [sales]);

  const originTotal = salesByOrigin.reduce((sum, o) => sum + o.value, 0);

  const monthlySales = useMemo(() => {
    const map: Record<string, number> = {};
    sales.filter(s => s.status === 'completed').forEach(s => {
      const month = s.date.substring(0, 7);
      map[month] = (map[month] || 0) + s.total;
    });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b)).slice(-6).map(([name, value]) => ({ name: name.substring(5) + '/' + name.substring(0, 4), value }));
  }, [sales]);

  const topProducts = useMemo(() => {
    const map: Record<string, { name: string; qty: number; revenue: number }> = {};
    sales.filter(s => s.status === 'completed').forEach(s => {
      s.items.forEach(item => {
        if (!map[item.productId]) map[item.productId] = { name: item.productName, qty: 0, revenue: 0 };
        map[item.productId].qty += item.quantity;
        map[item.productId].revenue += item.total;
      });
    });
    return Object.values(map).sort((a, b) => b.qty - a.qty).slice(0, 5);
  }, [sales]);

  const hasData = sales.length > 0 || customers.length > 0;
  const hasAlerts = stats.overdueFollowUps > 0 || stats.todayFollowUps > 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h2 className="page-title">Dashboard</h2>
          <p className="page-subtitle mt-1">Visão geral do negócio · dados em tempo real</p>
        </div>
      </header>

      {!hasData && (
        <div className="surface border-blue-100 bg-blue-50/60 p-4">
          <p className="font-medium text-blue-900">Bem-vindo ao Ateliê da Ótica!</p>
          <p className="text-sm mt-1 text-blue-800/80">Comece cadastrando seus clientes e registrando vendas para visualizar os indicadores aqui.</p>
        </div>
      )}

      {/* Indicador principal + indicadores de apoio */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="stagger-in xl:col-span-1 rounded-xl bg-[#0b1530] text-white p-5 shadow-lg relative overflow-hidden" style={{ animationDelay: '0ms' }}>
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-slate-300">Faturamento</p>
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center">
              <DollarSign className="w-4 h-4 text-blue-300" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">{formatCurrency(stats.totalRevenue)}</p>
          <p className="mt-1 text-xs text-slate-400">Somente vendas concluídas</p>
          <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-2 gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-400">Vendas</p>
              <p className="text-lg font-semibold tabular-nums">{stats.totalSales}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-400">Ticket médio</p>
              <p className="text-lg font-semibold tabular-nums">{formatCurrency(stats.avgTicket)}</p>
            </div>
          </div>
        </div>

        <div className="xl:col-span-2 grid grid-cols-2 lg:grid-cols-3 gap-4 content-start">
          <StatTile index={0} label="Clientes" value={stats.totalCustomers.toString()} icon={Users} tone="bg-indigo-50 text-indigo-600" />
          <StatTile index={1} label="Leads ativos" value={stats.activeLeads.toString()} icon={Target} tone="bg-orange-50 text-orange-600" />
          <StatTile index={2} label="Conversão" value={`${stats.conversionRate.toFixed(1)}%`} icon={BarChart3} tone="bg-teal-50 text-teal-600" />
          <StatTile index={3} label="Orçamentos abertos" value={stats.pendingQuotes.toString()} icon={ShoppingCart} tone="bg-amber-50 text-amber-600" />
          <StatTile index={4} label="Tarefas atrasadas" value={stats.overdueFollowUps.toString()} icon={AlertTriangle} tone="bg-red-50 text-red-600" />
          <StatTile index={5} label="Tarefas pendentes" value={stats.pendingFollowUps.toString()} icon={CalendarCheck} tone="bg-sky-50 text-sky-600" />
        </div>
      </section>

      {/* Gráficos */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="surface p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="section-title">Vendas mensais</h3>
            <span className="text-xs text-gray-500">Últimos 6 meses</span>
          </div>
          {monthlySales.length > 0 ? (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={monthlySales} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eceff5" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#667085' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#667085' }} axisLine={false} tickLine={false} tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`} width={56} />
                <Tooltip cursor={{ fill: '#f6f8fb' }} formatter={(v: number) => formatCurrency(v)} />
                <Bar dataKey="value" name="Faturamento" fill="#2456d6" radius={[6, 6, 0, 0]} maxBarSize={48} {...chartAnimation} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] flex items-center justify-center text-gray-400 text-sm">Sem dados de vendas</div>
          )}
        </div>

        <div className="surface p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="section-title">Vendas por origem</h3>
            <span className="text-xs text-gray-500">Faturamento</span>
          </div>
          {salesByOrigin.length > 0 ? (
            <div className="flex flex-col items-center gap-4">
              <div className="relative w-full h-[160px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={salesByOrigin} cx="50%" cy="50%" innerRadius={52} outerRadius={76} paddingAngle={2} dataKey="value" stroke="none" {...chartAnimation}>
                      {salesByOrigin.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="w-full space-y-2">
                {salesByOrigin.map((o, i) => (
                  <li key={o.name} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 text-gray-600 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                      <span className="truncate">{o.label}</span>
                    </span>
                    <span className="font-medium text-gray-800 tabular-nums">
                      {originTotal > 0 ? `${((o.value / originTotal) * 100).toFixed(0)}%` : '—'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="h-[200px] flex items-center justify-center text-gray-400 text-sm">Sem dados de vendas</div>
          )}
        </div>
      </section>

      {/* Operação */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="surface p-5">
          <h3 className="section-title mb-4">Produtos mais vendidos</h3>
          {topProducts.length > 0 ? (
            <ol className="divide-y divide-gray-100">
              {topProducts.map((p, i) => (
                <li key={i} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 h-6 rounded-md bg-gray-100 text-gray-600 flex items-center justify-center text-xs font-semibold shrink-0">{i + 1}</span>
                    <span className="text-sm text-gray-800 truncate">{p.name}</span>
                  </div>
                  <div className="text-right shrink-0 pl-3">
                    <span className="text-sm font-medium text-gray-900 tabular-nums">{p.qty} un.</span>
                    <span className="text-xs text-gray-500 ml-2 tabular-nums">{formatCurrency(p.revenue)}</span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-gray-400 text-sm">Nenhuma venda registrada</p>
          )}
        </div>

        <div className="surface p-5">
          <h3 className="section-title mb-4">Acompanhamentos</h3>
          {hasAlerts ? (
            <div className="space-y-2">
              {stats.overdueFollowUps > 0 && (
                <div className="flex items-center gap-2.5 p-3 rounded-lg bg-red-50">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span className="text-sm text-red-800">{stats.overdueFollowUps} tarefa(s) atrasada(s)</span>
                </div>
              )}
              {stats.todayFollowUps > 0 && (
                <div className="flex items-center gap-2.5 p-3 rounded-lg bg-amber-50">
                  <CalendarCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="text-sm text-amber-800">{stats.todayFollowUps} tarefa(s) para hoje</span>
                </div>
              )}
            </div>
          ) : (
            <p className="text-gray-400 text-sm">Nenhuma tarefa atrasada ou para hoje</p>
          )}
        </div>
      </section>

      {/* Últimas vendas */}
      <section className="surface overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="section-title">Últimas vendas</h3>
          <span className="inline-flex items-center gap-1 text-xs text-gray-500">Mais recentes <ArrowRight className="w-3 h-3" /></span>
        </div>
        {sales.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50/70">
                <tr className="text-left border-b border-gray-100">
                  <th className="px-5 py-2.5 font-semibold">Número</th>
                  <th className="px-5 py-2.5 font-semibold">Cliente</th>
                  <th className="px-5 py-2.5 font-semibold">Data</th>
                  <th className="px-5 py-2.5 font-semibold text-right">Total</th>
                  <th className="px-5 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {sales.slice(-5).reverse().map(s => {
                  const st = SALE_STATUS_STYLE[s.status] ?? SALE_STATUS_STYLE.pending;
                  return (
                    <tr key={s.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
                      <td className="px-5 py-3 font-medium text-gray-900">{s.number}</td>
                      <td className="px-5 py-3">{s.customerName || '—'}</td>
                      <td className="px-5 py-3 text-gray-500">{formatDate(s.date)}</td>
                      <td className="px-5 py-3 text-right font-medium tabular-nums">{formatCurrency(s.total)}</td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ring-1 ring-inset ${st.cls}`}>{st.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-5 text-gray-400 text-sm">Nenhuma venda registrada ainda.</p>
        )}
      </section>
    </div>
  );
}
