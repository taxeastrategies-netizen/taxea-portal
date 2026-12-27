import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CalendarDays, FileUp, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const DATE_FORMAT = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' });
const CANARY_DAY = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeZone: 'Atlantic/Canary' });
const OPEN_DIALOG = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], dialog[open]';
const noticeKey = (companyId, reminder) => `${companyId}:${reminder.demo ? 'demo' : 'regular'}:${reminder.period}`;

function displayDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? DATE_FORMAT.format(date) : null;
}

function QuarterlyDates({ reminder }) {
  const cutoff = displayDate(reminder.reviewCutoff);
  const target = displayDate(reminder.target);
  if (!reminder.quarterLabel || (!cutoff && !target)) return null;

  return (
    <section className="space-y-1.5 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm">
      <h3 className="flex items-center gap-2 font-semibold text-foreground">
        <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" />
        Cierre del {reminder.quarterLabel}
      </h3>
      {cutoff && <p className="text-muted-foreground">Para el cierre, Taxea trabajará con la documentación recibida hasta el <strong className="text-foreground">{cutoff}, incluido</strong>. Si aportas algo después, avisa a tu asesor.</p>}
      {target && <p className="text-muted-foreground">Nuestro objetivo interno es preparar y presentar los modelos <strong className="text-foreground">antes del {target}</strong>. Los plazos oficiales están en Calendario y obligaciones.</p>}
    </section>
  );
}

export function MonthlyDocumentReminderNotice({ reminder, onDismiss }) {
  const previousFocus = useRef(null);
  if (!reminder) return null;

  return (
    <Dialog open onOpenChange={open => { if (!open) onDismiss(); }}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-5 sm:rounded-2xl sm:p-6"
        onOpenAutoFocus={() => { previousFocus.current = document.activeElement; }}
        onCloseAutoFocus={event => {
          if (previousFocus.current?.isConnected && previousFocus.current instanceof HTMLElement) {
            event.preventDefault();
            previousFocus.current.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader className="items-start pr-8 text-left">
          <div className="mb-1 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FileUp className="size-6" aria-hidden="true" />
          </div>
          {reminder.demo === true && <span className="text-xs font-medium text-muted-foreground">Vista de demostración</span>}
          <DialogTitle className="text-xl leading-tight">Documentación de {reminder.monthLabel}</DialogTitle>
          <DialogDescription className="pt-1">Sube las facturas de gastos, incorpora las emitidas fuera de Taxea Portal y emite desde Facturas las que tengas pendientes.</DialogDescription>
        </DialogHeader>

        <QuarterlyDates reminder={reminder} />
        {reminder.includeBank === true && (
          <p className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
            <Wallet className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>Comprueba la sincronización del mes en <Link to="/finance/treasury" onClick={onDismiss} className="font-medium text-primary underline-offset-2 hover:underline focus-visible:underline">Tesorería</Link> o sube los extractos de las cuentas sin conexión en <Link to="/documentos" onClick={onDismiss} className="font-medium text-primary underline-offset-2 hover:underline focus-visible:underline">Documentos</Link>.</span>
          </p>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Button asChild className="min-h-11">
            <Link to="/tax-accounting/lector-gastos" onClick={onDismiss}>Subir facturas de gastos <ArrowRight className="size-4" aria-hidden="true" /></Link>
          </Button>
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/tax-accounting/lector-ingresos" onClick={onDismiss}>Importar facturas de ingresos</Link>
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-border pt-1.5">
          <div className="flex flex-wrap items-center gap-x-3">
            <Link to="/tax-accounting/facturas" onClick={onDismiss} className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline-offset-2 hover:underline focus-visible:underline">Ver o emitir facturas</Link>
            <Link to="/tax-accounting/obligaciones" onClick={onDismiss} className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline-offset-2 hover:underline focus-visible:underline">Calendario y obligaciones</Link>
          </div>
          <Button type="button" variant="ghost" onClick={onDismiss} className="min-h-11 px-2">Entendido</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// AppLayout mounts a distinct receiver for each user and company.
export default function MonthlyDocumentReminderReceiver({ companyId, enabled = true }) {
  const [notice, setNotice] = useState(null);
  const [day, setDay] = useState(() => CANARY_DAY.format(new Date()));
  const inFlight = useRef(null);
  const dismissed = useRef(null);

  useEffect(() => {
    if (!companyId || !enabled) return;
    const refreshDay = () => setDay(CANARY_DAY.format(new Date()));
    refreshDay();
    const timer = window.setInterval(refreshDay, 60_000);
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshDay);
    };
  }, [companyId, enabled]);

  useEffect(() => {
    if (!companyId || !enabled) return;
    let active = true;
    let requesting = false;
    let timer = null;
    let backoff = 450;
    let retryCount = 0;
    let ready = null;
    const observer = new MutationObserver(schedule);
    const requestKey = `${companyId}:${day}`;

    function blocked() {
      return document.visibilityState !== 'visible' || Boolean(document.querySelector(OPEN_DIALOG));
    }

    function stop() {
      active = false;
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('visibilitychange', schedule);
    }

    function schedule() {
      if (!active || requesting || timer !== null || blocked()) return;
      timer = window.setTimeout(() => {
        timer = null;
        if (blocked()) return;
        if (ready) {
          stop();
          setNotice({ companyId, reminder: ready });
          return;
        }
        void claim();
      }, backoff);
    }

    async function claim() {
      requesting = true;
      try {
        // Share the same request if StrictMode or the layout restarts the effect.
        if (inFlight.current?.key !== requestKey) {
          const promise = base44.functions.invoke('monthlyDocumentReminders', { action: 'claim_popup', companyId });
          inFlight.current = { key: requestKey, promise };
        }
        const response = await inFlight.current.promise;
        if (!active) return;
        const payload = response?.data ?? response;
        const reminder = payload?.reminder;
        if (payload?.ok !== true || payload.companyId !== companyId || !reminder?.period || !reminder?.monthLabel ||
            dismissed.current === noticeKey(companyId, reminder)) {
          stop();
          return;
        }
        ready = reminder;
        backoff = 0;
      } catch (error) {
        if (!active) return;
        inFlight.current = null;
        const status = Number(error?.response?.status ?? error?.status);
        if (![409, 429].includes(status) || retryCount >= 4) {
          stop();
          return;
        }
        retryCount += 1;
        backoff = (status === 429 ? 1000 : 300) * retryCount;
      }
      requesting = false;
      schedule();
    }

    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'open'] });
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return stop;
  }, [companyId, enabled, day]);

  const activeNotice = enabled && notice?.companyId === companyId ? notice.reminder : null;
  return (
    <MonthlyDocumentReminderNotice reminder={activeNotice} onDismiss={() => {
      dismissed.current = noticeKey(companyId, activeNotice);
      setNotice(null);
    }} />
  );
}
