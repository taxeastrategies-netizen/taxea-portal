import { lazy } from 'react';
import { Navigate, useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { canAccessTaxModule, hasPlatformAdminRole } from '@/lib/taxModuleAccess.mjs';

const TaxDashboard = lazy(() => import('@/components/tax/TaxDashboard'));
const DeductibleExpenses = lazy(() => import('./DeductibleExpenses'));
const Facturas = lazy(() => import('./Facturas'));
const IngresosGastos = lazy(() => import('./IngresosGastos'));
const Presupuestos = lazy(() => import('./Presupuestos'));
const Proformas = lazy(() => import('./Proformas'));
const NotasPredefinidas = lazy(() => import('./NotasPredefinidas'));
const LibroRegistros = lazy(() => import('./LibroRegistros'));
const LectorGastos = lazy(() => import('./LectorGastos'));
const LectorIngresos = lazy(() => import('./LectorIngresos'));
const ObligacionesFiscales = lazy(() => import('./ObligacionesFiscales'));
const AsistenteFiscal = lazy(() => import('./AsistenteFiscal'));
const DetectorFiscal = lazy(() => import('./DetectorFiscal'));
const Notificaciones = lazy(() => import('./Notificaciones'));
const Timeline = lazy(() => import('./Timeline'));
const LaborOcr = lazy(() => import('./LaborOcr'));
const ContabilidadModule = lazy(() => import('@/components/tax/contabilidad/ContabilidadModule'));
const ImpuestosModule = lazy(() => import('@/components/tax/impuestos/ImpuestosModule'));
const RegistroMercantilModule = lazy(() => import('@/components/mercantil/RegistroMercantilModule'));
const AdvisorWorkspace = lazy(() => import('@/components/tax/advisor/AdvisorWorkspace'));

export default function TaxAccounting() {
  const { module } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isPlatformAdmin = hasPlatformAdminRole(user?.role);

  const handleNavigate = (moduleId) => {
    navigate(`/tax-accounting/${moduleId}`);
  };

  if (!canAccessTaxModule(module, user?.role)) {
    return <Navigate to="/tax-accounting/dashboard" replace />;
  }

  switch (module) {
    case 'gastos-deducibles': return <DeductibleExpenses />;
    case 'asesoria': return isPlatformAdmin ? <AdvisorWorkspace /> : <Navigate to="/tax-accounting/dashboard" replace />;
    case 'facturas': return <Facturas />;
    case 'ingresos-gastos': return <IngresosGastos />;
    case 'presupuestos': return <Presupuestos />;
    case 'proformas': return <Proformas />;

    case 'notas': return <NotasPredefinidas />;
    case 'libros': return <LibroRegistros />;
    case 'lector-gastos': return <LectorGastos />;
    case 'lector-ingresos': return <LectorIngresos />;
    case 'ocr-gastos-revision': return <LectorGastos reviewPage />;
    case 'ocr-ingresos-revision': return <LectorIngresos reviewPage />;
    case 'obligaciones': return <ObligacionesFiscales />;
    case 'asistente': return <AsistenteFiscal />;
    case 'detector-fiscal': return <DetectorFiscal />;
    case 'notificaciones': return <Notificaciones />;
    case 'timeline': return <Timeline />;
    case 'labor-ocr': return <LaborOcr />;
    case 'impuestos': return <ImpuestosModule />;
    case 'contabilidad': return <ContabilidadModule />;
    case 'registro-mercantil': return <RegistroMercantilModule />;
    case 'dashboard':
    default:
      return <TaxDashboard onNavigate={handleNavigate} />;
  }
}
