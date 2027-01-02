import { Link } from 'react-router-dom';
import { RefreshCw, Download, Share2, Settings, TrendingUp, Activity } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import ReportingPeriodSelect from '@/components/shared/ReportingPeriodSelect';

export default function FinanceHeader({ company, year, setYear, period, setPeriod, options, lastSync, loading, onRefresh }) {
  const companyName = company?.nombre_comercial || company?.razon_social || 'Mi Empresa';

  return (
    <div className="flex flex-col gap-4">
      {/* Top row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-lg shadow-blue-500/20">
            <TrendingUp className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-medium">Finanzas y tesorería</span>
              <span className="text-xs text-muted-foreground/40">/</span>
              <span className="text-xs font-semibold text-foreground">Dashboard</span>
            </div>
            <h1 className="text-xl font-jakarta font-bold text-foreground leading-tight">{companyName}</h1>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20">
            <Activity className="w-3 h-3 text-emerald-500" />
            <span className="text-xs font-semibold text-emerald-600">Lectura del periodo</span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs h-8"><Link to="/tax-accounting/libros"><Download className="w-3.5 h-3.5" />Libros e informes</Link></Button>
          <Button disabled title="Descarga un informe desde Libros e informes para compartirlo" variant="outline" size="sm" className="gap-1.5 text-xs h-8">
            <Share2 className="w-3.5 h-3.5" />
            Compartir
          </Button>
          <Button asChild variant="outline" size="icon" className="h-8 w-8"><Link to="/ajustes" aria-label="Abrir ajustes"><Settings className="w-3.5 h-3.5" /></Link></Button>
        </div>
      </div>

      {/* Period selector + sync info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ReportingPeriodSelect id="finance-dashboard" year={year} onYearChange={setYear} period={period} onPeriodChange={setPeriod} options={options} />

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <div className={cn("w-1.5 h-1.5 rounded-full", loading ? "bg-amber-400 animate-pulse" : "bg-emerald-400")} />
          <span>
            {loading ? "Sincronizando..." : lastSync ? `Actualizado ${formatDistanceToNow(lastSync, { locale: es, addSuffix: true })}` : 'Sin actualización verificada'}
          </span>
          <button aria-label="Actualizar datos financieros" onClick={onRefresh} disabled={loading} className="p-1 hover:text-foreground transition-colors rounded">
            <RefreshCw className={cn("w-3 h-3", loading && "animate-spin")} />
          </button>
        </div>
      </div>
    </div>
  );
}
