import { ArrowRight, Bell, FileCheck2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const DOCUMENTS_PATH = '/documentos';
const MAX_INLINE = 3;

const periodLabel = period => ['ANUAL', '0A'].includes(period) ? 'Anual' : period;
const documentLabel = ({ model, period, year }) => `Modelo ${model} · ${[periodLabel(period), year].filter(Boolean).join(' · ')}`;

export default function TaxModelNotice({ surface, documents, onDismiss }) {
  if (!documents.length) return null;

  const count = documents.length;
  const title = count === 1 ? 'Nuevo modelo presentado' : 'Nuevos modelos presentados';
  const description = count === 1
    ? 'Tu asesor ha archivado un justificante de presentación en Documentos.'
    : `Tu asesor ha archivado ${count} justificantes de presentación en Documentos.`;

  if (surface === 'dashboard') {
    const remaining = count - MAX_INLINE;
    return (
      <section aria-label={title} className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4 sm:items-center">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Bell className="size-5" aria-hidden="true" />
        </div>
        <div role="status" className="min-w-[12rem] flex-1">
          <h2 className="text-sm font-semibold text-foreground">{count} {count === 1 ? 'modelo presentado' : 'modelos presentados'}</h2>
          <p className="mt-1 break-words text-xs text-muted-foreground">
            {documents.slice(0, MAX_INLINE).map(documentLabel).join(' / ')}
            {remaining > 0 && ` y ${remaining} más`}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" asChild className="min-h-10">
          <Link to={DOCUMENTS_PATH} onClick={onDismiss}>Ver documentos <ArrowRight className="size-4" aria-hidden="true" /></Link>
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Cerrar aviso de modelos" onClick={onDismiss} className="size-10 shrink-0">
          <X className="size-4" aria-hidden="true" />
        </Button>
      </section>
    );
  }

  return (
    <Dialog open={true} onOpenChange={open => { if (!open) onDismiss(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-5 sm:rounded-2xl sm:p-6">
        <DialogHeader className="items-start pr-8 text-left">
          <div className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FileCheck2 className="size-6" aria-hidden="true" />
          </div>
          <DialogTitle className="text-xl">{title}</DialogTitle>
          <DialogDescription className="pt-1">{description}</DialogDescription>
        </DialogHeader>
        <ul aria-label="Justificantes presentados" className="max-h-60 space-y-2 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2">
          {documents.map(document => (
            <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background px-3 py-2.5 text-sm">
              <span className="font-semibold text-foreground">Modelo {document.model}</span>
              <span className="text-muted-foreground">{[periodLabel(document.period), document.year].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className="min-h-11" onClick={onDismiss}>Cerrar</Button>
          <Button type="button" asChild className="min-h-11">
            <Link to={DOCUMENTS_PATH} onClick={onDismiss}>Ver documentos <ArrowRight className="size-4" aria-hidden="true" /></Link>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
