import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Briefcase, Building2, FileText, Landmark, LoaderCircle, StickyNote } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import NoCompanyState from '@/components/ui/NoCompanyState';
import PageHeader from '@/components/ui/PageHeader';
import ContractHistoryPortal from '@/components/ContractHistoryPortal';
import { Button } from '@/components/ui/button';

const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' });
const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
};

function FieldList({ fields }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
      {fields.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className="mt-1 whitespace-pre-line text-sm text-foreground [overflow-wrap:anywhere]">{value ?? 'Sin informar'}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({ title, icon: Icon, children }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">
      <h2 className="mb-4 flex items-center gap-3 font-jakarta text-base font-semibold text-foreground">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

const available = (fields) => fields.filter(([, value]) => value != null && value !== '');

function CompanyIdentity({ identity }) {
  const { fiscalName, commercialName, taxId, entityType, address, municipality, province, postalCode, country, email, phone, website } = identity;
  const place = [postalCode, municipality].filter(Boolean).join(' ');
  const domicile = [address, [place, province, country].filter(Boolean).join(', ')].filter(Boolean).join('\n');
  return (
    <Section title="Identificación y contacto" icon={Building2}>
      <FieldList fields={[
        ['Nombre fiscal', fiscalName || null], ['NIF / CIF', taxId || null],
        ...available([['Nombre comercial', commercialName === fiscalName ? '' : commercialName], ['Tipo de entidad', entityType], ['Domicilio fiscal', domicile], ['Correo electrónico', email], ['Teléfono', phone], ['Sitio web', website]]),
      ]} />
    </Section>
  );
}

function FiscalProfile({ profile }) {
  return (
    <Section title="Perfil fiscal" icon={Landmark}>
      {profile ? (
        <>
          <p className="mb-4 inline-flex rounded-full border border-border bg-secondary/60 px-3 py-1 text-xs font-medium text-foreground">{profile.status || 'Estado sin informar'}</p>
          <FieldList fields={available([
            ['Territorio', profile.territory], ['Administración', profile.authority],
            ['Impuesto indirecto', profile.indirectTax], ['Periodicidad', profile.filingFrequency],
            ['Régimen de tributación', profile.incomeTaxRegime], ['Vigente desde', formatDate(profile.effectiveFrom)],
          ])} />
          {formatDate(profile.updatedAt) && <p className="mt-4 text-xs text-muted-foreground">Última actualización {formatDate(profile.updatedAt)}</p>}
        </>
      ) : <p className="text-sm text-muted-foreground">Perfil fiscal pendiente de configurar.</p>}
    </Section>
  );
}

function Activities({ activities }) {
  return (
    <Section title="Actividades económicas" icon={Briefcase}>
      {activities.length ? (
        <ul className="grid gap-3 lg:grid-cols-2">
          {activities.map((activity) => (
            <li key={activity.id} className="min-w-0 rounded-lg border border-border bg-secondary/25 p-4">
              <h3 className="mb-3 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{activity.name || 'Actividad económica'}</h3>
              <FieldList fields={available([
                ['IAE', activity.iae], ['CNAE', activity.cnae], ['Tipo de actividad', activity.type],
                ['Territorio', activity.territory], ['Impuesto indirecto', activity.indirectTax],
                ['Régimen', activity.regime], ['Deducción', activity.deduction],
                ['Prorrata', typeof activity.prorata === 'number' ? `${activity.prorata} %` : activity.prorata],
                ['Inicio de actividad', formatDate(activity.startDate)],
              ])} />
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">No hay actividades económicas registradas.</p>}
    </Section>
  );
}

function TaxModels({ models }) {
  return (
    <Section title="Modelos tributarios confirmados" icon={FileText}>
      {models.length ? (
        <ul className="divide-y divide-border">
          {models.map((model) => (
            <li key={`${model.authority}:${model.code}`} className="grid min-w-0 gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="flex min-w-0 items-start gap-3 text-sm">
                <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 font-semibold text-primary">{model.code}</span>
                <span className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">{model.name || `Modelo ${model.code}`}</span>
              </div>
              <p className="text-xs text-muted-foreground">{[model.authority, model.frequency].filter(Boolean).join(' · ')}</p>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">Obligaciones tributarias pendientes de configurar.</p>}
    </Section>
  );
}

export default function FichaSocietaria() {
  const { company, user, loadingCompany } = useOutletContext() || {};
  const companyId = company?.id;
  const userId = user?.id;
  const dossier = useQuery({
    queryKey: ['client-dossier', userId, companyId],
    enabled: Boolean(userId && companyId && !loadingCompany),
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const response = await base44.functions.invoke('fiscalOperations', { action: 'client_dossier', companyId });
      const data = response?.data ?? response;
      if (!data?.ok || data.companyId !== companyId || !data.identity || !Array.isArray(data.activities) || !Array.isArray(data.models)) {
        throw new Error('No se pudo verificar la ficha de esta empresa.');
      }
      return data;
    },
  });

  const pending = loadingCompany || Boolean(userId && companyId && dossier.isPending);
  if (!pending && !companyId) return <NoCompanyState pageName="tu ficha societaria" />;

  const data = dossier.isSuccess && dossier.data?.companyId === companyId && userId ? dossier.data : null;
  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader title="Ficha societaria" subtitle="Consulta los datos de tu empresa, su perfil fiscal y las obligaciones configuradas." />
      {pending ? (
        <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Cargando ficha societaria…
        </p>
      ) : data ? (
        <div className="space-y-4 sm:space-y-5">
          <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
            <CompanyIdentity identity={data.identity} />
            <FiscalProfile profile={data.profile} />
          </div>
          <Activities activities={data.activities} />
          <TaxModels models={data.models} />
          <ContractHistoryPortal key={`${userId}:${companyId}`} userId={userId} companyId={companyId} />
          {data.note?.text && (
            <Section title="Nota de tu asesor" icon={StickyNote}>
              <p className="whitespace-pre-wrap text-sm text-foreground [overflow-wrap:anywhere]">{data.note.text}</p>
              {formatDate(data.note.updatedAt) && <p className="mt-3 text-xs text-muted-foreground">Actualizada el {formatDate(data.note.updatedAt)}</p>}
            </Section>
          )}
        </div>
      ) : (
        <div role="alert" className="rounded-xl border border-border bg-card p-5 text-sm text-foreground">
          <p>No se pudo cargar la ficha societaria.</p>
          {userId && <Button type="button" className="mt-3" variant="outline" disabled={dossier.isFetching} onClick={() => dossier.refetch()}>Volver a intentar</Button>}
        </div>
      )}
    </div>
  );
}

