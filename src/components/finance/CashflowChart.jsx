import { useMemo } from 'react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine
} from 'recharts';
import { format, subMonths, startOfMonth, endOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { TrendingUp } from 'lucide-react';
import { calculateFinancialKPIs } from '@/lib/financialCore';
import { withinWindow, civilDay, reportingMonthWindows } from '@/lib/reportingPeriods.mjs';
const issueDate = row => row.fecha_emision;

function fmt(n) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n || 0);
}

const CustomTooltip = ({ active = false, payload = [], label = '' }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-[#0f1117] border border-white/10 rounded-xl p-3 shadow-2xl min-w-[160px]">
      <p className="text-xs text-white/50 mb-2 font-medium">{label}</p>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-4 mb-1">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full" style={{ background: p.color }} />
            <span className="text-xs text-white/70">{p.name}</span>
          </div>
          <span className="text-xs font-bold text-white">{fmt(p.value)}</span>
        </div>
      ))}
    </div>
  );
};

export default function CashflowChart({ invoices = [], expenses = [], financials, periodWindow, invoiceDate = issueDate }) {
  const hasBankData = Boolean(periodWindow ? financials?.bankActivityKnown : financials?.bankKnown);
  const data = useMemo(() => {
    const windows = periodWindow ? reportingMonthWindows(periodWindow) : Array.from({ length: 7 }, (_, index) => {
      const month = subMonths(new Date(), 6 - index);
      return { start: format(startOfMonth(month), 'yyyy-MM-dd'), end: [format(endOfMonth(month), 'yyyy-MM-dd'), civilDay(new Date())].sort()[0] };
    });
    return windows.map(window => {
      const month = new Date(window.start + 'T12:00:00');
      const bankRows = (financials?.observation?.rows || []).filter(row => withinWindow(row.day, window, window.timeZone));
      const document = calculateFinancialKPIs(invoices.filter(row => withinWindow(invoiceDate(row), window, window.timeZone)), expenses.filter(row => withinWindow(row.fecha, window, window.timeZone)));
      const ingresos = hasBankData ? bankRows.filter(row => row.signedAmount > 0).reduce((sum, row) => sum + row.signedAmount, 0) : document.baseIngresos;
      const gastos = hasBankData ? -bankRows.filter(row => row.signedAmount < 0).reduce((sum, row) => sum + row.signedAmount, 0) : document.baseGastos;
      return { mes: format(month, 'MMM', { locale: es }), Ingresos: Math.round(ingresos * 100) / 100, Gastos: Math.round(gastos * 100) / 100, Neto: Math.round((ingresos - gastos) * 100) / 100 };
    });
  }, [invoices, expenses, financials, hasBankData, periodWindow, invoiceDate]);

  if (financials?.financialError) return <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Gráfico sin verificar: la fuente documental no está disponible. Actualiza los datos.</div>;
  return (
    <div className="bg-card border border-border rounded-2xl p-5 h-full">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-500/10 flex items-center justify-center">
            <TrendingUp className="w-4 h-4 text-blue-500" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">{hasBankData ? 'Movimientos bancarios' : 'Documentos registrados'} · {periodWindow ? 'Periodo seleccionado' : '7 meses'}</h3>
            <p className="text-xs text-muted-foreground">{hasBankData ? 'Entradas y salidas EUR disponibles; no es la PyG' : 'Bases de facturas y gastos; no es flujo de caja ni cierre contable'}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {[
            { color: '#3b82f6', label: 'Ingresos' },
            { color: '#ef4444', label: 'Gastos' },
            { color: '#10b981', label: 'Neto' },
          ].map(({ color, label }) => (
            <div key={label} className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
              <span className="text-xs text-muted-foreground hidden sm:block">{label}</span>
            </div>
          ))}
        </div>
      </div>

      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="gradIngresos" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.25} />
              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gradGastos" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#ef4444" stopOpacity={0.18} />
              <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gradNeto" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#10b981" stopOpacity={0.22} />
              <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="mes" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
          <YAxis
            tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
            axisLine={false} tickLine={false}
            tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}
            width={40}
          />
          <Tooltip content={<CustomTooltip />} />
          <ReferenceLine y={0} stroke="hsl(var(--border))" strokeDasharray="4 4" />
          <Area type="monotone" dataKey="Ingresos" stroke="#3b82f6" strokeWidth={2} fill="url(#gradIngresos)" dot={data.length === 1} activeDot={{ r: 4, fill: '#3b82f6', stroke: '#fff', strokeWidth: 2 }} />
          <Area type="monotone" dataKey="Gastos" stroke="#ef4444" strokeWidth={2} fill="url(#gradGastos)" dot={data.length === 1} activeDot={{ r: 4, fill: '#ef4444', stroke: '#fff', strokeWidth: 2 }} />
          <Area type="monotone" dataKey="Neto" stroke="#10b981" strokeWidth={2.5} fill="url(#gradNeto)" dot={data.length === 1} activeDot={{ r: 4, fill: '#10b981', stroke: '#fff', strokeWidth: 2 }} strokeDasharray="0" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
