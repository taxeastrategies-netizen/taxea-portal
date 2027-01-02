import { annulInvoices } from '@/lib/annulInvoices';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import {invoiceEuroAmount,formatInvoiceMoney} from '@/lib/financialSourceTruth';
import ProtectedDocumentLink from '@/components/documentos/ProtectedDocumentLink';
import { useState, useEffect, useMemo } from 'react';
import usePageRefresh from '@/hooks/usePageRefresh';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import NoCompanyState from '@/components/ui/NoCompanyState';
import { base44 } from '@/api/base44Client';
import { Plus, Search, Download, Eye, MoreVertical, FileText, Send, Ban, TrendingUp, CalendarDays, AlertCircle, Repeat, CopyCheck } from 'lucide-react';
import DuplicateCheckModal from '@/components/shared/DuplicateCheckModal';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import InvoiceForm from '@/components/facturas/InvoiceForm';
import InvoiceViewer from '@/components/facturas/InvoiceViewer';
import InvoiceDocumentWorkspace from '@/components/facturas/InvoiceDocumentWorkspace';
import SendInvoiceDocumentModal from '@/components/facturas/SendInvoiceDocumentModal';
import RecurringSection from '@/components/facturas/RecurringSection';
import GenerateRecurringModal from '@/components/facturas/GenerateRecurringModal';
import { exportInvoiceToPdf } from '@/components/facturas/invoicePdfExport';
import { triggerFinancialRefresh } from '@/hooks/useFinancialData';
import useMobileViewport from '@/hooks/useMobileViewport';
import MobileInvoiceList from '@/components/facturas/MobileInvoiceList';
import DataPagination from '@/components/ui/DataPagination';
import { exerciseYears } from '@/lib/exerciseYears.mjs';
import { filterByPeriod, financialRecordQuarter, financialRecordYear } from '@/lib/financialCore';

export default function Facturas() {
  const mobile = useMobileViewport();
  const { company, user, isAdmin, loadingCompany } = useOutletContext() || {};
  const [invoices, setInvoices] = useState([]);
  const [fiscalPendingInvoices, setFiscalPendingInvoices] = useState([]);
  const [search, setSearch] = useState('');
  const [filterEstado, setFilterEstado] = useState('all');
  const [filterTrimestre, setFilterTrimestre] = useState('all');
  const [filterAnio, setFilterAnio] = useState('all');
  const [filterTipo, setFilterTipo] = useState('emitida');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [anularError, setAnularError] = useState('');
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [viewing, setViewing] = useState(null);
  // workspaceInvoice: factura abierta en la vista completa de documento (URL-driven)
  const [searchParams, setSearchParams] = useSearchParams();
  const workspaceInvoiceId = searchParams.get('factura');
  const workspaceInvoice = workspaceInvoiceId ? invoices.find(i => i.id === workspaceInvoiceId) : null;
  const [sendingInvoice, setSendingInvoice] = useState(null);
  const [showAnuladas, setShowAnuladas] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [anulando, setAnulando] = useState(false);
  const [annulIds, setAnnulIds] = useState([]);
  const [annulReason, setAnnulReason] = useState('');
  const [annulNotice, setAnnulNotice] = useState('');

  const [showRecurringView, setShowRecurringView] = useState(false);
  const [showGenerateRecurring, setShowGenerateRecurring] = useState(false);
  const [showDuplicateCheck, setShowDuplicateCheck] = useState(false);

  useEffect(() => {
    if (company?.id) loadInvoices();
    else if (!loadingCompany) setLoading(false);
  }, [company?.id, loadingCompany]);

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [company?.id, search, filterEstado, filterTrimestre, filterAnio, filterTipo, showAnuladas, showRecurringView]);

  const fetchInvoices = async () => {
    const res = await base44.functions.invoke('getCompanyFinancials', { company_id: company.id });
    const finData = res?.data || res;
    setFiscalPendingInvoices(finData?.fiscal_pending_invoices || []);
    return finData?.invoices || [];
  };

  const loadInvoices = async () => {
    setLoading(true);
    setLoadError('');
    try {
      setInvoices(await fetchInvoices());
      return true;
    } catch (error) {
      console.error('[Facturas] Error cargando facturas:', error);
      setLoadError(error?.response?.data?.error || error?.message || 'No se pudieron cargar las facturas.');
      return false;
    } finally {
      setLoading(false);
    }
  };

  usePageRefresh(loadInvoices,['/facturas','/tax-accounting/facturas']);

  const openAnnulment = ids => {
    if (!ids.length || anulando) return;
    setAnularError('');
    setAnnulNotice('');
    setAnnulReason('');
    setAnnulIds(ids);
  };

  const handleAnnulment = async () => {
    if (!annulReason.trim() || !annulIds.length || anulando) return;
    setAnulando(true);
    try {
      const { confirmed, failures } = await annulInvoices(company.id, annulIds, annulReason.trim());
      await loadInvoices();
      setInvoices(previous => previous.map(invoice => confirmed.has(invoice.id) ? { ...invoice, anulada: true } : invoice));
      setSelectedIds(previous => previous.filter(id => !confirmed.has(id)));
      if (confirmed.size) {
        setAnnulNotice(confirmed.size === 1 ? 'Anulación confirmada para 1 factura.' : 'Anulación confirmada para ' + confirmed.size + ' facturas.');
        triggerFinancialRefresh();
      }
      if (failures.size) {
        setAnularError([...failures].map(([id, reason]) => (invoices.find(invoice => invoice.id === id)?.numero_factura || 'Factura seleccionada') + ' · ' + reason).join('\n'));
      }
      setAnnulIds([]);
    } finally {
      setAnulando(false);
    }
  };

  const openNew = () => setShowForm(true);

  const updateEstado = async (id, field, value) => {
    if (field !== 'estado_contable' || value !== 'en_revision') return;
    await base44.functions.invoke('invoiceOperations', {
      action: 'mark_accounting_review',
      company_id: company?.id,
      invoice_id: id,
    });
    loadInvoices();
    triggerFinancialRefresh();
  };

  const handleOpenWorkspace = (inv) => {
    setSearchParams({ factura: inv.id });
  };

  const handleCloseWorkspace = () => {
    const p = new URLSearchParams(searchParams);
    p.delete('factura');
    setSearchParams(p);
    loadInvoices(); // Refrescar listado al volver
  };

  const handleSend = (inv) => {
    setSendingInvoice(inv || workspaceInvoice);
  };

  const handleSent = async () => {
    loadInvoices();
  };

  const handleWorkspaceRefresh = async () => {
    loadInvoices();
  };

  const activas = invoices.filter(i => !i.anulada);

  const today = new Date();
  const currentYear = today.getFullYear();
  const currentQuarter = `T${Math.floor(today.getMonth() / 3) + 1}`;
  const selectedQuarter = filterTrimestre === 'all' ? currentQuarter : filterTrimestre;
  const quarterLabel = filterAnio === 'all' && filterTrimestre === 'all'
    ? 'Trimestre actual'
    : `${selectedQuarter}${filterAnio === 'all' ? ' · Todos los años' : ` · ${filterAnio}`}`;

  const aniosDisponibles = useMemo(() => Array.from(new Set([
    ...exerciseYears(currentYear),
    ...invoices.map(financialRecordYear).filter(Boolean),
  ])).sort((a, b) => b - a), [currentYear, invoices]);

  const kpis = useMemo(() => {
    const tipo = filterByPeriod(activas.filter(i => i.tipo === filterTipo), { year: filterAnio });
    const quarterYear = filterAnio === 'all' && filterTrimestre === 'all' ? currentYear : filterAnio;
    const esteT = filterByPeriod(tipo, { year: quarterYear, quarter: selectedQuarter });
    const pendientes = tipo.filter(i => ['pendiente', 'parcial', 'vencida'].includes(i.estado_cobro));
    const vencidas = tipo.filter(i => i.estado_cobro === 'vencida');
    return {
      total: tipo.length,
      totalValor: tipo.reduce((s, i) => s + invoiceEuroAmount(i,'total_factura'), 0),
      anios: new Set(tipo.map(financialRecordYear).filter(Boolean)).size,
      esteT: esteT.length,
      esteTValor: esteT.reduce((s, i) => s + invoiceEuroAmount(i,'total_factura'), 0),
      pendientes: pendientes.length,
      pendientesValor: pendientes.reduce((s, i) => s + invoiceEuroAmount(i,'importe_pendiente'), 0),
      vencidas: vencidas.length,
    };
  }, [activas, filterTipo, filterAnio, filterTrimestre, currentYear, selectedQuarter]);
  const anuladas = invoices.filter(i => i.anulada);
  const lista = showAnuladas ? anuladas : activas;

  const filtered = lista.filter(i => {
    const matchSearch = !search ||
      i.numero_factura?.toLowerCase().includes(search.toLowerCase()) ||
      i.cliente_nombre?.toLowerCase().includes(search.toLowerCase()) ||
      i.proveedor_nombre?.toLowerCase().includes(search.toLowerCase()) ||
      i.concepto?.toLowerCase().includes(search.toLowerCase());
    const matchEstado = filterEstado === 'all' || i.estado_contable === filterEstado;
    const matchTrimestre = filterTrimestre === 'all' || financialRecordQuarter(i) === filterTrimestre;
    const matchAnio = filterAnio === 'all' || financialRecordYear(i) === Number(filterAnio);
    return matchSearch && matchEstado && matchTrimestre && matchAnio && i.tipo === filterTipo;
  });
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleInvoices = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const renderInvoiceActions = inv => (
    <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleSend(inv)}
                            className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-primary transition-colors"
                            type="button" aria-label={`Enviar factura ${inv.numero_factura || inv.id}`} title="Enviar factura">
                            <Send className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenWorkspace(inv)}
                            className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-teal transition-colors"
                            type="button" aria-label={`Ver factura ${inv.numero_factura || inv.id}`} title="Ver factura">
                            <Eye className="w-4 h-4" />
                          </button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button type="button" aria-label={`Más opciones de la factura ${inv.numero_factura || inv.id}`} className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground">
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                               <DropdownMenuItem onClick={() => handleOpenWorkspace(inv)}>Ver documento definitivo</DropdownMenuItem>
                               <DropdownMenuItem onClick={() => handleSend(inv)}>Enviar por email</DropdownMenuItem>
                               <DropdownMenuItem onClick={() => handleOpenWorkspace(inv)}>{inv.tipo === 'recibida' ? 'Registrar pago' : 'Registrar cobro'}</DropdownMenuItem>
                               {isAdmin && inv.tipo === 'recibida' && (
                                 <>
                                   <DropdownMenuItem onClick={() => updateEstado(inv.id, 'estado_contable', 'en_revision')}>Enviar a revisión contable</DropdownMenuItem>
                                 </>
                               )}
                               {inv.tipo === 'emitida' ? (
                                 <DropdownMenuItem onClick={() => exportInvoiceToPdf(inv, company)}>
                                   <Download className="w-3.5 h-3.5 mr-1.5" /> Descargar PDF
                                 </DropdownMenuItem>
                               ) : inv.archivo_url && (
                                 <DropdownMenuItem asChild>
                                   <ProtectedDocumentLink href={inv.archivo_url} target="_blank" rel="noreferrer" className="flex items-center gap-2" companyId={inv.company_id}>
                                     <Download className="w-3.5 h-3.5" /> Descargar archivo
                                   </ProtectedDocumentLink>
                                 </DropdownMenuItem>
                               )}
                               {!inv.anulada && (
                                 <DropdownMenuItem className="text-red-600 focus:text-red-600" disabled={anulando} onClick={() => openAnnulment([inv.id])}>
                                   <Ban className="w-3.5 h-3.5 mr-1.5" /> Anular factura
                                 </DropdownMenuItem>
                               )}

                             </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
  );

  if (loadingCompany && loading) return (
    <div className="p-12 text-center">
      <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
    </div>
  );
  if (!company && !loadingCompany) return <NoCompanyState pageName="la sección de Facturas" />;

  const fmtNum = n => (n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <>
      {/* ── Listado de facturas ──────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 overflow-y-auto">
        <PageHeader
          title={showRecurringView ? 'Facturas Recurrentes' : 'Facturas'}
          subtitle={showRecurringView ? 'Plantillas de facturación automática' : `${filtered.length} facturas · ${filterTipo === 'emitida' ? 'Emitidas' : 'Recibidas'}`}
        >
          {showRecurringView ? (
            <Button onClick={() => setShowGenerateRecurring(true)} variant="outline" className="h-9">
              <Repeat className="w-4 h-4 mr-1.5" /> Generar pendientes
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setShowDuplicateCheck(true)} className="h-9 gap-2">
                <CopyCheck className="w-4 h-4" /> Chequeo duplicado
              </Button>
              <Button onClick={openNew} className="bg-teal hover:bg-teal-dark h-9">
                <Plus className="w-4 h-4 mr-1.5" /> Nueva Factura
              </Button>
            </>
          )}
        </PageHeader>

        {/* KPI Cards */}
        {!showRecurringView && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <div className="bg-card border border-border rounded-xl p-4 shadow-card">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 bg-taxea-red/10 rounded-lg flex items-center justify-center">
                <FileText className="w-3.5 h-3.5 text-taxea-red" />
              </div>
              <p className="text-xs font-medium text-muted-foreground">{filterTipo === 'emitida' ? 'Facturas Emitidas' : 'Facturas Recibidas'}</p>
            </div>
            <p className="text-3xl font-bold text-foreground mb-1">{kpis.total}</p>
            <p className="text-xs text-muted-foreground">Valor: <span className="font-semibold text-foreground">{fmtNum(kpis.totalValor)} €</span></p>
          </div>

          <div className="bg-card border border-border rounded-xl p-4 shadow-card">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 bg-blue-500/10 rounded-lg flex items-center justify-center">
                <CalendarDays className="w-3.5 h-3.5 text-blue-500" />
              </div>
              <p className="text-xs font-medium text-muted-foreground">Años con facturas</p>
            </div>
            <p className="text-3xl font-bold text-foreground mb-1">{kpis.anios}</p>
            <p className="text-xs text-muted-foreground">Total ejercicios fiscales</p>
          </div>

          <div className="bg-card border border-border rounded-xl p-4 shadow-card">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 bg-amber-500/10 rounded-lg flex items-center justify-center">
                <TrendingUp className="w-3.5 h-3.5 text-amber-500" />
              </div>
              <p className="text-xs font-medium text-muted-foreground">{quarterLabel}</p>
            </div>
            <p className="text-3xl font-bold text-foreground mb-1">{kpis.esteT}</p>
            <p className="text-xs text-muted-foreground">Valor: <span className="font-semibold text-foreground">{fmtNum(kpis.esteTValor)} €</span></p>
          </div>

          <div className="bg-card border border-border rounded-xl p-4 shadow-card">
            <div className="flex items-center gap-2 mb-3">
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${kpis.vencidas > 0 ? 'bg-red-500/10' : 'bg-orange-400/10'}`}>
                <AlertCircle className={`w-3.5 h-3.5 ${kpis.vencidas > 0 ? 'text-red-500' : 'text-orange-400'}`} />
              </div>
              <p className="text-xs font-medium text-muted-foreground">{filterTipo === 'emitida' ? 'Pendientes de cobro' : 'Pendientes de pago'}</p>
            </div>
            <p className={`text-3xl font-bold mb-1 ${kpis.vencidas > 0 ? 'text-red-500' : 'text-foreground'}`}>{kpis.pendientes}</p>
            <p className="text-xs text-muted-foreground">
              Valor: <span className="font-semibold text-foreground">{fmtNum(kpis.pendientesValor)} €</span>
              {kpis.vencidas > 0 && <span className="ml-2 text-red-500 font-medium">{kpis.vencidas} vencidas</span>}
            </p>
          </div>
        </div>
        )}

        {fiscalPendingInvoices.length > 0 && <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <strong>{fiscalPendingInvoices.length} documento(s) incompletos del flujo anterior.</strong> Se completan desde el check del OCR de facturas emitidas o recibidas, reutilizando la factura existente. No se crean copias.
          <div className="mt-2 text-xs">{fiscalPendingInvoices.slice(0, 8).map(inv => inv.numero_factura || inv.id).join(' · ')}{fiscalPendingInvoices.length > 8 ? ' · …' : ''}</div>
        </div>}

        {/* Tipo toggle + estado anuladas */}
        <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="flex gap-1 p-1 bg-secondary rounded-lg w-fit">
          {['emitida', 'recibida'].map(t => (
            <button key={t} onClick={() => { setFilterTipo(t); setShowRecurringView(false); }}
              className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${!showRecurringView && filterTipo === t ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {t === 'emitida' ? 'Emitidas' : 'Recibidas'}
            </button>
          ))}
          <button onClick={() => setShowRecurringView(true)}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all flex items-center gap-1.5 ${showRecurringView ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
            <Repeat className="w-3.5 h-3.5" /> Recurrentes
          </button>
        </div>
        {!showRecurringView && (
          <div className="flex gap-1.5">
            <button onClick={() => setShowAnuladas(false)}
              className={`text-xs px-3 py-1.5 rounded-full border font-medium transition-colors ${!showAnuladas ? 'bg-foreground text-background border-foreground' : 'bg-card text-muted-foreground border-border hover:border-foreground'}`}>
              Activas ({activas.filter(i => i.tipo === filterTipo).length})
            </button>
            <button onClick={() => setShowAnuladas(true)}
              className={`text-xs px-3 py-1.5 rounded-full border font-medium transition-colors ${showAnuladas ? 'bg-red-600 text-white border-red-600' : 'bg-card text-muted-foreground border-border hover:border-red-400'}`}>
              Anuladas ({anuladas.filter(i => i.tipo === filterTipo).length})
            </button>
          </div>
        )}
        </div>

        {/* Filtros */}
        {!showRecurringView && (
        <div className="flex flex-wrap gap-3 mb-5">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Buscar factura..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9 h-9" />
          </div>
          <Select value={filterEstado} onValueChange={setFilterEstado}>
            <SelectTrigger className="w-44 h-9"><SelectValue placeholder="Estado contable" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los estados</SelectItem>
              <SelectItem value="pendiente">Pendiente</SelectItem>
              <SelectItem value="en_revision">En revisión</SelectItem>
              <SelectItem value="revisada">Revisada</SelectItem>
              <SelectItem value="contabilizada">Contabilizada</SelectItem>
              <SelectItem value="rechazada">Rechazada</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterTrimestre} onValueChange={setFilterTrimestre}>
            <SelectTrigger className="w-32 h-9"><SelectValue placeholder="Trimestre" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="T1">T1</SelectItem>
              <SelectItem value="T2">T2</SelectItem>
              <SelectItem value="T3">T3</SelectItem>
              <SelectItem value="T4">T4</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterAnio} onValueChange={setFilterAnio}>
            <SelectTrigger aria-label="Ejercicio" className="w-36 h-9"><SelectValue placeholder="Ejercicio" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los años</SelectItem>
              {aniosDisponibles.map(y => (
                <SelectItem key={y} value={String(y)}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        )}

        {annulNotice && <p role="status" className="mb-4 rounded-lg border border-border p-3 text-sm">{annulNotice}</p>}
        {anularError && (
          <div className="flex items-center gap-2 mb-4 px-4 py-2.5 bg-red-50 border border-red-200 rounded-lg dark:bg-red-950/40 dark:border-red-800">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span role="alert" className="whitespace-pre-line text-sm text-red-700 dark:text-red-300">{anularError}</span>
            <button className="ml-auto text-xs text-red-600 hover:underline" onClick={() => setAnularError('')}>Cerrar</button>
          </div>
        )}

        {/* Bulk action bar */}
        {selectedIds.length > 0 && !showRecurringView && (
          <div className="flex flex-wrap items-center gap-3 mb-4 px-4 py-2.5 bg-red-50 border border-red-200 rounded-lg dark:bg-red-950/40 dark:border-red-800">
            <span className="text-sm font-medium text-red-700 dark:text-red-300">{selectedIds.length} factura(s) seleccionada(s)</span>
            <div className="flex-1" />
            <Button variant="destructive" size="sm" disabled={anulando} onClick={() => openAnnulment(selectedIds)} className="gap-1.5">
              {anulando ? <><div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" /> Anulando...</> : <><Ban className="w-3.5 h-3.5" /> Anular seleccionadas</>}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>Limpiar</Button>
          </div>
        )}

        {/* Recurring view or invoice table */}
        {showRecurringView ? (
          <RecurringSection company={company} user={user} isAdmin={isAdmin} />
        ) : (
        <div className="bg-card rounded-xl border border-border shadow-card overflow-hidden">
          {loading ? (
            <div className="p-12 text-center">
              <div className="w-6 h-6 border-2 border-teal border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="mt-3 text-sm text-muted-foreground">Cargando facturas…</p>
            </div>
          ) : loadError ? (
            <div className="p-10 text-center">
              <AlertCircle className="w-9 h-9 text-red-500 mx-auto mb-3" />
              <p className="font-medium text-foreground">No se pudieron cargar las facturas</p>
              <p className="text-sm text-muted-foreground mt-1 mb-4">{loadError}</p>
              <Button variant="outline" onClick={loadInvoices}>Reintentar</Button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center">
              <FileText className="w-10 h-10 text-muted-foreground mx-auto mb-3 opacity-40" />
              <p className="text-muted-foreground font-medium">No hay facturas</p>
              <p className="text-sm text-muted-foreground mt-1">Crea tu primera factura o sube un PDF</p>
            </div>
          ) : (
            <>
            {mobile ? <MobileInvoiceList invoices={visibleInvoices} selectedIds={selectedIds} selectionDisabled={showAnuladas || anulando}
              allSelected={filtered.length > 0 && filtered.every(invoice => selectedIds.includes(invoice.id))}
              onSelectAll={checked => setSelectedIds(checked ? filtered.map(invoice => invoice.id) : [])}
              onSelect={(id, checked) => setSelectedIds(previous => checked ? [...new Set([...previous, id])] : previous.filter(selected => selected !== id))}
              onOpen={handleOpenWorkspace} renderActions={renderInvoiceActions} /> : <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/50">
                    <th className="w-10 px-4 py-3">
                      <label className="taxea-checkbox-target"><span className="sr-only">Seleccionar todas las facturas filtradas</span><input type="checkbox" disabled={showAnuladas || anulando} className="rounded border-border" checked={filtered.length > 0 && filtered.every(i => selectedIds.includes(i.id))} onChange={e => { if (e.target.checked) setSelectedIds(filtered.map(i => i.id)); else setSelectedIds([]); }} /></label>
                    </th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Nº Factura</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Fecha</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">{filterTipo === 'recibida' ? 'Proveedor' : 'Cliente'}</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Concepto</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground">Base</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground">Total</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden lg:table-cell">Cobro</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground">Estado</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleInvoices.map(inv => (
                    <tr key={inv.id}
                      onClick={() => handleOpenWorkspace(inv)}
                      className={`hover:bg-secondary/30 transition-colors cursor-pointer ${selectedIds.includes(inv.id) ? 'bg-accent/50' : ''}`}>
                      <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                        <label className="taxea-checkbox-target"><span className="sr-only">Seleccionar factura {inv.numero_factura || inv.id}</span><input type="checkbox" disabled={inv.anulada || anulando} className="rounded border-border" checked={selectedIds.includes(inv.id)} onChange={e => { if (e.target.checked) setSelectedIds(prev => [...prev, inv.id]); else setSelectedIds(prev => prev.filter(id => id !== inv.id)); }} /></label>
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">
                         {inv.numero_factura}
                         {inv.anulada && <span className="ml-1.5 text-[9px] font-bold text-red-600 bg-red-100 px-1.5 py-0.5 rounded-full">ANULADA</span>}
                       </td>
                      <td className="px-4 py-3 text-muted-foreground">{inv.fecha_emision}</td>
                      <td className="px-4 py-3 text-foreground">{inv.tipo === 'recibida' ? (inv.proveedor_nombre || inv.cliente_nombre || '—') : (inv.cliente_nombre || '—')}</td>
                      <td className="px-4 py-3 text-muted-foreground hidden md:table-cell max-w-xs truncate">{inv.concepto || '—'}</td>
                      <td className="px-4 py-3 text-right font-medium">{formatInvoiceMoney(inv.base_imponible,inv)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-foreground">{formatInvoiceMoney(inv.total_factura,inv)}</td>
                      <td className="px-4 py-3 hidden lg:table-cell"><StatusBadge status={inv.estado_cobro} /></td>
                      <td className="px-4 py-3"><StatusBadge status={inv.estado_contable} /></td>
                      <td className="px-4 py-3 text-right" onClick={e => e.stopPropagation()}>
                        {renderInvoiceActions(inv)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>}
            <DataPagination page={safePage} pageSize={pageSize} total={filtered.length} onPageChange={setPage} />
          </>
          )}
        </div>
        )}
      </div>

      {/* ── Vista completa de documento (workspace) ─────────────────────── */}
      {workspaceInvoice && (
        <InvoiceDocumentWorkspace
          invoice={workspaceInvoice}
          company={company}
          user={user}
          isAdmin={isAdmin}
          onClose={handleCloseWorkspace}
          onSend={handleSend}
          onRefresh={handleWorkspaceRefresh}
          invoicesList={filtered}
          onNavigate={(inv) => setSearchParams({ factura: inv.id })}
        />
      )}

      {/* ── Modales ───────────────────────────────────────────────────────── */}
      <Dialog open={annulIds.length > 0} onOpenChange={open => { if (!open && !anulando) setAnnulIds([]); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{annulIds.length === 1 ? 'Anular factura' : 'Anular ' + annulIds.length + ' facturas'}</DialogTitle>
            <DialogDescription>Se conservará cada factura y se registrará su contraasiento si está contabilizada.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); handleAnnulment(); }}>
            <label className="block text-sm font-medium" htmlFor="annul-reason">Motivo de anulación</label>
            <Textarea id="annul-reason" value={annulReason} onChange={event => setAnnulReason(event.target.value)} maxLength={500} required disabled={anulando} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={anulando} onClick={() => setAnnulIds([])}>Cancelar</Button>
              <Button type="submit" variant="destructive" disabled={anulando || !annulReason.trim()}>{anulando ? 'Anulando…' : 'Confirmar anulación'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <InvoiceForm
        open={showForm}
        onOpenChange={setShowForm}
        editing={null}
        company={company}
        user={user}
        onSaved={() => { loadInvoices(); triggerFinancialRefresh(); }}
      />

      <InvoiceViewer
        open={!!viewing}
        onOpenChange={v => { if (!v) setViewing(null); }}
        invoice={viewing}
        company={company}
      />

      <SendInvoiceDocumentModal
        open={!!sendingInvoice}
        onOpenChange={v => { if (!v) setSendingInvoice(null); }}
        invoice={sendingInvoice}
        company={company}
        user={user}
        onSent={handleSent}
      />

      <GenerateRecurringModal
        companyId={company?.id}
        open={showGenerateRecurring}
        onOpenChange={setShowGenerateRecurring}
        onDone={loadInvoices}
      />

      <DuplicateCheckModal
        open={showDuplicateCheck}
        onClose={() => { setShowDuplicateCheck(false); loadInvoices(); }}
        companyId={company?.id}
        scope={filterTipo === 'emitida' ? 'invoices_emitida' : 'invoices_recibida'}
        scopeLabel={filterTipo === 'emitida' ? 'Facturas Emitidas' : 'Facturas Recibidas'}
      />

    </>
  );
}
