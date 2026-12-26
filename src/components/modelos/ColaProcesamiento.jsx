import { AlertCircle, CheckCircle2, Copy, FileText, Loader2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

const states = {
  pendiente: { label: 'Pendiente', icon: FileText, color: 'text-muted-foreground' },
  procesando: { label: 'Leyendo el justificante', icon: Loader2, progress: true, color: 'text-muted-foreground' },
  validando: { label: 'Validando el NIF', icon: Loader2, progress: true, color: 'text-muted-foreground' },
  identificado: { label: 'Listo para archivar', icon: CheckCircle2, color: 'text-teal' },
  revision: { label: 'Revisión requerida', icon: AlertCircle, color: 'text-foreground' },
  error: { label: 'Error de procesamiento', icon: AlertCircle, color: 'text-destructive' },
  archivando: { label: 'Archivando', icon: Loader2, progress: true, color: 'text-muted-foreground' },
  confirmado: { label: 'Archivado', icon: CheckCircle2, color: 'text-teal' },
  duplicado: { label: 'Duplicado', icon: Copy, color: 'text-muted-foreground' },
  ignorado: { label: 'Excluido', icon: XCircle, color: 'text-muted-foreground' },
};

export default function ColaProcesamiento({ items, selectedId, onSelect }) {
  return (
    <ul className="max-h-[34rem] divide-y divide-border overflow-y-auto" aria-label="Archivos de la tanda">
      {items.map((item) => {
        const state = states[item.estado] || states.pendiente;
        const Icon = state.icon;
        return (
          <li key={item.id}>
            <button type="button" aria-pressed={selectedId === item.id} onClick={() => onSelect(item.id)}
              className={cn('flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-muted/50',
                selectedId === item.id && 'border-l-2 border-teal bg-teal/5')}>
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', state.color,
                state.progress && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-foreground">{item.file.name}</span>
                <span className={cn('mt-0.5 block text-xs', state.color)}>{state.label}</span>
                {item.extraction?.modelo && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {[item.extraction.modelo, item.extraction.periodo, item.extraction.anio].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
