import { useState, useEffect, useMemo, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { fetchCompanyFinancials } from '@/lib/financialDataService';
import { motion } from 'framer-motion';
import { Plus, Building2, LayoutGrid, ArrowLeftRight, Layers, CalendarDays, Banknote, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import BankCard from './BankCard';
import ConnectBankModal from './ConnectBankModal';
import BankConsolidation from './BankConsolidation';
import BankTransactionsTable from './BankTransactionsTable';
import ReconciliationPanel from './ReconciliationPanel';
import TreasuryCalendar from './TreasuryCalendar';
import TreasuryEventsPanel from './TreasuryEventsPanel';


const BANK_EVENT_CHANNEL = 'taxea-open-banking';
const BANK_EVENT_STORAGE_KEY = 'taxea_open_banking_event';
const finalizationRequests = new Map();

function readableBankError(error, fallback) {
  return error?.response?.data?.error || error?.data?.error || error?.message || fallback;
}

function finalizeAuthorizationOnce(key, payload) {
  if (!finalizationRequests.has(key)) {
    const request = (async () => {
      const response = await base44.functions.invoke('openBanking', payload);
      const authorization = response?.data ?? response;
      if (!authorization?.ok) throw new Error(authorization?.error || 'No se pudo completar la autorización bancaria.');
      const accounts = [];
      for (const account of authorization.accounts || []) {
        if (!account.needs_sync) {
          accounts.push(account);
          continue;
        }
        try {
          const response = await base44.functions.invoke('openBanking', {
            action: 'sync', company_id: payload.company_id, bank_account_id: account.id, initial_sync: true,
          });
          const result = response?.data ?? response;
          if (!result?.ok) throw new Error(result?.error);
          accounts.push({ ...result, id: account.id });
        } catch {
          accounts.push({ id: account.id, sync_failed: true });
        }
      }
      return accounts;
    })();
    finalizationRequests.set(key, request);
    request.catch(() => {
      if (finalizationRequests.get(key) === request) finalizationRequests.delete(key);
    });
    window.setTimeout(() => {
      if (finalizationRequests.get(key) === request) finalizationRequests.delete(key);
    }, 120000);
  }
  return finalizationRequests.get(key);
}

function publishBankEvent(event) {
  const message = { ...event, emitted_at: Date.now() };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(BANK_EVENT_CHANNEL);
      channel.postMessage(message);
      channel.close();
    }
  } catch { /* localStorage remains as fallback */ }
  try {
    window.localStorage.setItem(BANK_EVENT_STORAGE_KEY, JSON.stringify(message));
  } catch { /* the callback page still shows its own result */ }
}

const TABS = [
  { id: 'bancos',       label: 'Bancos',         icon: Building2 },
  { id: 'movimientos',  label: 'Movimientos',     icon: LayoutGrid },
  { id: 'conciliacion', label: 'Conciliación',    icon: ArrowLeftRight },
  { id: 'previsiones',  label: 'Previsiones',     icon: Banknote },
  { id: 'calendario',   label: 'Calendario',      icon: CalendarDays },
];

export default function TreasuryCenter({ company }) {
  const [tab, setTab] = useState('bancos');
  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [events, setEvents] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [obligations, setObligations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showConnect, setShowConnect] = useState(false);
  const [reconTx, setReconTx] = useState(null);
  const [syncingBanks, setSyncingBanks] = useState(false);
  const [bankNotice, setBankNotice] = useState(null);
  const [retryCallback, setRetryCallback] = useState(null);
  const loadSequence = useRef(0);

  const companyId = company?.id;

  const loadData = async () => {
    if (!companyId) return;
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const auxiliary = Promise.allSettled([
        base44.entities.TreasuryEvent.filter({ company_id: companyId }),
        fetchCompanyFinancials(companyId),
        base44.entities.TaxObligation.filter({ company_id: companyId }),
      ]);
      const bankResponse = await base44.functions.invoke('openBanking', { action: 'treasury_snapshot', company_id: companyId });
      if (sequence !== loadSequence.current) return;
      const bankData = bankResponse?.data ?? bankResponse;
      if (!bankData?.ok) throw new Error(bankData?.error || 'No se pudieron cargar los datos bancarios.');
      setAccounts(bankData.accounts || []);
      setTransactions(bankData.transactions || []);
      setLoading(false);
      const [evs, financialData, obls] = await auxiliary;
      if (sequence !== loadSequence.current) return;
      if (evs.status === 'fulfilled') setEvents(evs.value || []);
      if (financialData.status === 'fulfilled') setInvoices(financialData.value.invoices);
      if (obls.status === 'fulfilled') setObligations(obls.value || []);
    } catch (error) {
      if (sequence === loadSequence.current) setBankNotice({ type: 'error', text: readableBankError(error, 'No se pudieron cargar los datos de tesorería.') });
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  };

  useEffect(() => {
    setAccounts([]);
    setTransactions([]);
    setEvents([]);
    setInvoices([]);
    setObligations([]);
    setBankNotice(null);
    setRetryCallback(null);
    loadData();
    return () => { loadSequence.current += 1; };
  }, [companyId]);

  useEffect(() => {
    if (!companyId) return;
    let lastEventAt;
    const handleMessage = async (message) => {
      if (!message || message.company_id !== companyId || message.emitted_at === lastEventAt) return;
      lastEventAt = message.emitted_at;
      if (message.type === 'connected' || message.type === 'sync_pending') {
        setBankNotice({ type: message.type === 'connected' ? 'success' : 'error', text: message.text || 'Estado bancario actualizado.' });
        await loadData();
      } else if (message.type === 'error') {
        setBankNotice({ type: 'error', text: message.text || 'No se pudo completar la conexión bancaria.' });
      }
    };
    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(BANK_EVENT_CHANNEL);
        channel.onmessage = event => handleMessage(event.data);
      }
    } catch { channel = null; }
    const onStorage = event => {
      if (event.key !== BANK_EVENT_STORAGE_KEY || !event.newValue) return;
      try { handleMessage(JSON.parse(event.newValue)); } catch { /* ignore malformed local event */ }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      channel?.close();
    };
  }, [companyId]);

  useEffect(() => {
    if (!companyId) return;
    const params = new URLSearchParams(window.location.search);
    const accountId = params.get('bank_account_id');
    const code = params.get('code');
    const state = params.get('state');
    const bankError = params.get('error');
    if (!code && !state && !bankError) return;
    const clearReturn = () => {
      const url = new URL(window.location.href);
      if (url.searchParams.get('state') !== state || url.searchParams.get('code') !== code) return;
      for (const key of ['code', 'state', 'bank_account_id', 'error', 'error_description']) url.searchParams.delete(key);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    };
    if (bankError || !code || !state) {
      const text = bankError === 'access_denied'
        ? 'La autorización se canceló o el banco la denegó. Puedes reintentarlo desde Tesorería.'
        : 'El banco no devolvió una autorización completa. Reintenta la conexión desde Tesorería.';
      setBankNotice({ type: 'error', text });
      publishBankEvent({ type: 'error', company_id: companyId, text });
      clearReturn();
      return;
    }
    let active = true;
    const requestKey = `${companyId}:${state}:${code}`;
    const finalize = async () => {
      if (active) {
        setRetryCallback(null);
        setBankNotice({ type: 'loading', text: 'Finalizando autorización bancaria y descargando movimientos…' });
      }
      try {
        const results = await finalizeAuthorizationOnce(requestKey, {
          action: 'finalize', company_id: companyId, ...(accountId ? { bank_account_id: accountId } : {}), code, state, defer_sync: true,
        });
        const count = results.reduce((sum, item) => sum + Number(item.created || 0), 0);
        const failed = results.filter(item => item.sync_failed).length;
        const text = failed
          ? `Autorización guardada. ${failed} ${failed === 1 ? 'cuenta pendiente' : 'cuentas pendientes'} de actualizar. Usa «Sincronizar» para reintentar la descarga.`
          : `Banco conectado. ${count} movimientos nuevos incorporados sin duplicar los existentes.`;
        publishBankEvent({ type: failed ? 'sync_pending' : 'connected', company_id: companyId, text });
        clearReturn();
        if (active) {
          setBankNotice({ type: failed ? 'error' : 'success', text });
          await loadData();
        }
        if (results.length > failed) {
          await base44.functions.invoke('openBanking', { action: 'auto_reconcile', company_id: companyId }).catch(() => null);
          if (active) loadData();
        }
        if (window.name === 'taxea_open_banking') window.setTimeout(() => window.close(), 1200);
      } catch (error) {
        const text = readableBankError(error, 'No se pudo finalizar la conexión bancaria.');
        publishBankEvent({ type: 'error', company_id: companyId, text });
        if (active) {
          const status = Number(error?.response?.status || error?.status);
          if (!status || status === 429 || status >= 500) setRetryCallback(() => finalize);
          setBankNotice({ type: 'error', text });
          await loadData();
        }
      } finally { clearReturn(); }
    };
    finalize();
    return () => { active = false; };
  }, [companyId]);

  const syncAllBanks = async () => {
    const connected = accounts.filter(account => account.origen_datos === 'open_banking' && account.provider_account_id
      && (['conectado', 'error'].includes(account.estado_conexion)
        || (account.estado_conexion === 'pendiente' && account.autorizacion_completada)));
    if (!connected.length || syncingBanks) {
      setBankNotice({ type: 'error', text: 'No hay cuentas Open Banking activas para sincronizar.' });
      return;
    }
    setSyncingBanks(true);
    setBankNotice({ type: 'loading', text: `Sincronizando ${connected.length} ${connected.length === 1 ? 'cuenta' : 'cuentas'}…` });
    let created = 0;
    let reconciled = 0;
    let reconciledAmount = 0;
    const failures = [];
    for (const account of connected) {
      try {
        const response = await base44.functions.invoke('openBanking', { action: 'sync', company_id: companyId, bank_account_id: account.id });
        const payload = response?.data ?? response;
        if (!payload?.ok) throw new Error(payload?.error || 'Error de sincronización');
        created += Number(payload.created || 0);
        reconciled += Number(payload.auto_reconciliation?.reconciled || 0);
        reconciledAmount += Number(payload.auto_reconciliation?.amount || 0);
      } catch (error) {
        failures.push(`${account.nombre_banco}: ${readableBankError(error, 'No se pudo actualizar la cuenta.')}`);
      }
    }
    await loadData();
    setSyncingBanks(false);
    const reconciliationText = reconciled > 0
      ? ` ${reconciled} facturas conciliadas automáticamente por ${reconciledAmount.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}.`
      : ' No se encontraron nuevas coincidencias seguras para conciliar.';
    setBankNotice(failures.length
      ? { type: 'error', text: `${created} movimientos nuevos. ${failures.join(' · ')}` }
      : { type: 'success', text: `Sincronización completada. ${created} movimientos nuevos; los ya existentes se han omitido.${reconciliationText}` });
  };

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('bank_transaction_id');
    if (!id || !transactions.length) return;
    const target = transactions.find(item => item.id === id && item.company_id === companyId);
    if (!target) return;
    setReconTx(target);
    setTab('conciliacion');
    const url = new URL(window.location.href);
    url.searchParams.delete('bank_transaction_id');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, [transactions, companyId]);

  const pendingConciliation = useMemo(() =>
    transactions.filter(t => t.estado_proveedor !== 'pending' && (t.estado_conciliacion === 'sin_conciliar' || t.estado_conciliacion === 'sugerida_ia')).length,
    [transactions]);

  if (!companyId) {
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-sm text-slate-400">Selecciona una empresa para acceder a Treasury.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-taxea-red/8 border border-taxea-red/20 flex items-center justify-center">
            <Layers className="w-5 h-5 text-taxea-red" />
          </div>
          <div>
            <h2 className="text-lg font-jakarta font-bold text-foreground">Treasury / Tesorería</h2>
            <p className="text-xs text-slate-400">{accounts.length} {accounts.length === 1 ? 'cuenta bancaria' : 'cuentas bancarias'} · {transactions.length} movimientos</p>
          </div>
        </div>
        <div className="flex items-center gap-2">

          <button onClick={syncAllBanks} disabled={syncingBanks} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50 transition-all">
            <RefreshCw className={cn("w-3.5 h-3.5", syncingBanks && 'animate-spin')} /> {syncingBanks ? 'Sincronizando…' : 'Sincronizar bancos'}
          </button>
          <button onClick={() => setShowConnect(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-taxea-red text-white hover:bg-taxea-red/90 transition-all shadow-sm">
            <Plus className="w-4 h-4" /> Conectar banco
          </button>
        </div>
      </div>

      {bankNotice && (
        <div role="status" className={cn("rounded-xl border px-4 py-3 text-sm",
          bankNotice.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' :
          bankNotice.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-blue-200 bg-blue-50 text-blue-700')}>
          {bankNotice.text}
          {retryCallback && <button type="button" className="ml-3 font-semibold underline" onClick={retryCallback}>Reintentar finalización</button>}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-100 rounded-xl p-1 w-fit flex-wrap">
        {TABS.map(t => {
          const Icon = t.icon;
          const badge = t.id === 'conciliacion' && pendingConciliation > 0;
          return (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={cn("relative flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-all",
                tab === t.id ? "bg-white text-foreground shadow-sm" : "text-slate-500 hover:text-slate-700")}>
              <Icon className="w-3.5 h-3.5" />
              {t.label}
              {badge && <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-taxea-red text-white text-[9px] flex items-center justify-center font-bold">{pendingConciliation > 9 ? '9+' : pendingConciliation}</span>}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-8 h-8 border-2 border-taxea-red border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {/* BANCOS */}
          {tab === 'bancos' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
              {accounts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <div className="w-16 h-16 rounded-2xl bg-taxea-red/8 flex items-center justify-center mb-4">
                    <Building2 className="w-8 h-8 text-taxea-red/60" />
                  </div>
                  <p className="text-base font-semibold text-foreground mb-1">Sin cuentas bancarias</p>
                  <p className="text-sm text-slate-400 max-w-xs mb-6">Conecta tus cuentas para ver saldos, movimientos y conciliación en tiempo real.</p>
                  <button onClick={() => setShowConnect(true)}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-taxea-red text-white hover:bg-taxea-red/90 transition-all shadow-sm">
                    <Plus className="w-4 h-4" /> Conectar primer banco
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {accounts.map((acc, i) => (
                      <BankCard key={acc.id} account={acc} companyId={companyId} delay={i * 0.06}
                        onViewMovements={() => setTab('movimientos')}
                        onRefresh={loadData}
                      />
                    ))}
                    <button onClick={() => setShowConnect(true)}
                      className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-200 rounded-2xl p-6 text-slate-300 hover:border-taxea-red/30 hover:text-taxea-red/50 transition-all min-h-[160px]">
                      <Plus className="w-6 h-6" />
                      <span className="text-xs font-medium">Conectar banco</span>
                    </button>
                  </div>
                  <BankConsolidation accounts={accounts} />
                </>
              )}
            </motion.div>
          )}

          {/* MOVIMIENTOS */}
          {tab === 'movimientos' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <BankTransactionsTable transactions={transactions} accounts={accounts} onConciliar={tx => { setReconTx(tx); setTab('conciliacion'); }} />
            </motion.div>
          )}

          {/* CONCILIACIÓN */}
          {tab === 'conciliacion' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <BankTransactionsTable
                transactions={transactions.filter(t => t.estado_proveedor !== 'pending' && ['sin_conciliar', 'sugerida_ia', 'revisar'].includes(t.estado_conciliacion))}
                accounts={accounts}
                onConciliar={tx => setReconTx(tx)}
              />
            </motion.div>
          )}

          {/* PREVISIONES */}
          {tab === 'previsiones' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid lg:grid-cols-2 gap-4">
              <TreasuryEventsPanel events={events} companyId={companyId} accounts={accounts} onRefresh={loadData} />
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  <p className="text-xs text-slate-400 mb-3 font-medium uppercase tracking-wide">Impacto en Cashflow (próx. 30 días)</p>
                  {['cobro_previsto', 'pago_previsto', 'impuesto'].map(tipo => {
                    const total = events.filter(e => e.tipo === tipo).reduce((s, e) => s + (e.importe || 0), 0);
                    const labels = { cobro_previsto: 'Cobros previstos', pago_previsto: 'Pagos previstos', impuesto: 'Impuestos' };
                    const colors = { cobro_previsto: 'text-emerald-600', pago_previsto: 'text-red-500', impuesto: 'text-amber-600' };
                    return (
                      <div key={tipo} className="flex items-center justify-between py-2 border-b border-slate-50 last:border-0">
                        <span className="text-sm text-slate-600">{labels[tipo]}</span>
                        <span className={cn("text-sm font-bold", colors[tipo])}>
                          {new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(total)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}

          {/* CALENDARIO */}
          {tab === 'calendario' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <TreasuryCalendar events={events} obligations={obligations} />
            </motion.div>
          )}
        </>
      )}

      {showConnect && (
        <ConnectBankModal companyId={companyId} onClose={() => setShowConnect(false)}
          onConnected={() => { setShowConnect(false); loadData(); }} />
      )}

      {reconTx && (
        <ReconciliationPanel transaction={reconTx} invoices={invoices}
          onClose={() => setReconTx(null)} onReconciled={loadData} />
      )}
    </div>
  );
}
