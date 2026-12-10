import { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { CheckCircle, Copy, ExternalLink, Globe, ThumbsDown, ThumbsUp, UserCircle } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import RiesgoBadge from './RiesgoBadge';

const OFFICIAL_HOSTS = new Set([
  'boe.es', 'www.boe.es',
  'agenciatributaria.gob.es', 'sede.agenciatributaria.gob.es', 'www1.agenciatributaria.gob.es',
  'www2.agenciatributaria.gob.es', 'agenciatributaria.es', 'www.agenciatributaria.es',
  'gobiernodecanarias.org', 'www.gobiernodecanarias.org', 'www3.gobiernodecanarias.org',
  'hacienda.gob.es', 'www.hacienda.gob.es', 'petete.tributos.hacienda.gob.es', 'petete.hacienda.gob.es',
  'serviciostelematicosext.hacienda.gob.es',
  'seg-social.es', 'www.seg-social.es', 'sede.seg-social.gob.es', 'importass.seg-social.es',
  'portal.seg-social.gob.es', 'revista.seg-social.es',
  'sepe.es', 'www.sepe.es', 'sede.sepe.gob.es', 'icac.gob.es', 'www.icac.gob.es',
  'poderjudicial.es', 'www.poderjudicial.es', 'curia.europa.eu', 'juris.curia.europa.eu', 'eur-lex.europa.eu',
]);

const FECHA_CONSULTA = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' });

function urlOficial(valor) {
  if (typeof valor !== 'string') return null;
  try {
    const url = new URL(valor);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !OFFICIAL_HOSTS.has(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function EvidenciaFiscal({ estado, fuentes, fecha }) {
  const comprobadas = estado === 'verificada' && Array.isArray(fuentes)
    ? fuentes.map(fuente => ({ ...fuente, url: urlOficial(fuente?.url) }))
      .filter(fuente => fuente.url && typeof fuente.nombre === 'string' && fuente.nombre.trim())
    : [];
  const fechaValida = typeof fecha === 'string' && Number.isFinite(Date.parse(fecha));

  if (!estado && !fechaValida) return null;

  return (
    <div className="mt-3 space-y-1.5 border-t border-border/50 pt-2 text-xs">
      {comprobadas.length > 0 ? (
        <>
          <p className="flex items-center gap-1 font-semibold text-foreground">
            <Globe aria-hidden="true" className="h-3 w-3" /> Fuentes comprobadas
          </p>
          <ul className="space-y-1.5">
            {comprobadas.map((fuente, indice) => (
              <li key={`${fuente.url}-${indice}`} className="min-w-0">
                <a
                  href={fuente.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 break-words font-medium text-primary underline-offset-2 hover:underline"
                >
                  {fuente.nombre}
                  <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
                </a>
                {typeof fuente.tipo === 'string' && <p className="text-muted-foreground">{fuente.tipo}</p>}
                {typeof fuente.descripcion === 'string' && <p className="break-words text-muted-foreground">{fuente.descripcion}</p>}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="font-medium text-muted-foreground">
          {estado === 'criterio_interno'
            ? 'Orientación general basada en criterio interno revisado por Taxea.'
            : 'Orientación general con evidencia insuficiente. Puedes solicitar una revisión a Taxea.'}
        </p>
      )}
      {fechaValida && (
        <p className="text-muted-foreground">
          Consulta del <time dateTime={fecha}>{FECHA_CONSULTA.format(new Date(fecha))}</time>
        </p>
      )}
    </div>
  );
}

const COMPONENTES_MARKDOWN = {
  p: ({ children }) => <p className="my-1.5 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="my-2 ml-4 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 ml-4 list-decimal space-y-1">{children}</ol>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  h2: ({ children }) => <h2 className="mb-1 mt-3 text-sm font-semibold">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1 mt-2 text-sm font-semibold">{children}</h3>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-primary/40 pl-3 italic text-muted-foreground">{children}</blockquote>
  ),
  a: ({ children }) => <span>{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
};

function AccionesConsulta({ mensaje, companyId, onSolicitarRevision }) {
  const [copiado, setCopiado] = useState(false);
  const [valoracion, setValoracion] = useState(null);
  const [valorando, setValorando] = useState(false);
  const [solicitando, setSolicitando] = useState(false);
  const [solicitada, setSolicitada] = useState(false);
  const [errorAccion, setErrorAccion] = useState('');
  const votoEnCurso = useRef(false);
  const revisionEnCurso = useRef(false);

  const copiar = async () => {
    setErrorAccion('');
    try {
      await navigator.clipboard.writeText(mensaje.contenido);
      setCopiado(true);
    } catch {
      setErrorAccion('No se pudo copiar. Puedes seleccionar el texto de la respuesta.');
    }
  };

  const valorar = async (valor) => {
    if (!companyId || !mensaje.consulta_id || votoEnCurso.current || valoracion === valor) return;
    votoEnCurso.current = true;
    setValorando(true);
    setErrorAccion('');
    try {
      const { data } = await base44.functions.invoke('valorarConsulta', {
        company_id: companyId,
        consulta_id: mensaje.consulta_id,
        valoracion: valor,
      });
      if (data?.error) throw new Error('VALORACION_NO_CONFIRMADA');
      setValoracion(valor);
    } catch {
      setErrorAccion('No se pudo guardar tu valoración. Vuelve a intentarlo.');
    } finally {
      votoEnCurso.current = false;
      setValorando(false);
    }
  };

  const solicitarRevision = async () => {
    if (!mensaje.consulta_id || !onSolicitarRevision || revisionEnCurso.current || solicitada) return;
    revisionEnCurso.current = true;
    setSolicitando(true);
    setErrorAccion('');
    try {
      await onSolicitarRevision(mensaje.consulta_id);
      setSolicitada(true);
    } catch {
      setErrorAccion('No se pudo confirmar la solicitud. Puedes volver a intentarlo.');
    } finally {
      revisionEnCurso.current = false;
      setSolicitando(false);
    }
  };

  return (
    <div className="space-y-1.5">
      {mensaje.consulta_id && onSolicitarRevision && (
        solicitada ? (
          <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <CheckCircle aria-hidden="true" className="h-4 w-4 text-primary" /> Revisión solicitada a Taxea.
          </p>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={solicitarRevision} disabled={solicitando}>
            {solicitando ? 'Registrando solicitud…' : 'Solicitar revisión a Taxea'}
          </Button>
        )
      )}
      <div className="flex flex-wrap items-center gap-1">
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={copiar} aria-label="Copiar respuesta">
          {copiado ? <CheckCircle aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
        </Button>
        {copiado && <span role="status" className="sr-only">Respuesta copiada.</span>}
        {mensaje.consulta_id && (
          <>
            <Button
              type="button"
              variant={valoracion === 'util' ? 'secondary' : 'ghost'}
              size="icon"
              className="h-10 w-10"
              onClick={() => valorar('util')}
              aria-label="Respuesta útil"
              aria-pressed={valoracion === 'util'}
              disabled={valorando}
            >
              <ThumbsUp aria-hidden="true" className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant={valoracion === 'no_util' ? 'secondary' : 'ghost'}
              size="icon"
              className="h-10 w-10"
              onClick={() => valorar('no_util')}
              aria-label="Respuesta no útil"
              aria-pressed={valoracion === 'no_util'}
              disabled={valorando}
            >
              <ThumbsDown aria-hidden="true" className="h-4 w-4" />
            </Button>
          </>
        )}
        {mensaje.hora && <span className="ml-1 text-xs text-muted-foreground">{mensaje.hora}</span>}
      </div>
      {errorAccion && <p role="alert" className="text-xs text-destructive">{errorAccion}</p>}
    </div>
  );
}

export default function MensajeChat({ mensaje, companyId, onSolicitarRevision }) {
  if (mensaje.rol === 'user') {
    return (
      <div className="flex justify-end gap-2">
        <div className="min-w-0 max-w-[85%]">
          <div className="whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">
            {mensaje.contenido}
          </div>
          <div className="mt-1 pr-1 text-right text-xs text-muted-foreground">{mensaje.hora}</div>
        </div>
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
          <UserCircle aria-hidden="true" className="h-4 w-4 text-primary" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-2">
      <div aria-hidden="true" className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
        T
      </div>
      <div className="min-w-0 max-w-[92%] space-y-2 sm:max-w-[88%]">
        <div className={cn(
          'break-words rounded-2xl rounded-tl-sm border px-4 py-3 text-sm leading-relaxed text-foreground',
          mensaje.derivar_asesor ? 'border-destructive/30 bg-destructive/5' : 'border-border/60 bg-card',
        )}>
          <ReactMarkdown skipHtml urlTransform={() => ''} components={COMPONENTES_MARKDOWN}>
            {mensaje.contenido}
          </ReactMarkdown>
          <EvidenciaFiscal estado={mensaje.estado_evidencia} fuentes={mensaje.fuentes_usadas} fecha={mensaje.fecha_consulta} />
        </div>

        {(mensaje.nivel_riesgo || mensaje.derivar_asesor || (mensaje.impuesto && mensaje.impuesto !== 'general')) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {mensaje.nivel_riesgo && <RiesgoBadge nivel={mensaje.nivel_riesgo} compact />}
            {mensaje.derivar_asesor && (
              <span className="rounded-full border border-destructive/30 px-2 py-0.5 text-xs text-destructive">Requiere revisión de Taxea</span>
            )}
            {mensaje.impuesto && mensaje.impuesto !== 'general' && (
              <span className="rounded-full border border-border/60 bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{mensaje.impuesto}</span>
            )}
          </div>
        )}
        {mensaje.id !== 'welcome' && <AccionesConsulta mensaje={mensaje} companyId={companyId} onSolicitarRevision={onSolicitarRevision} />}
      </div>
    </div>
  );
}
