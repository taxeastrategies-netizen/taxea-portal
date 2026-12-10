import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { AlertCircle, BarChart2, MessageSquare, RefreshCw, Send, Sparkles } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import MensajeChat from '@/components/asistente/MensajeChat';
import SugerenciasRapidas from '@/components/asistente/SugerenciasRapidas';
import { Button } from '@/components/ui/button';
import NoCompanyState from '@/components/ui/NoCompanyState';
import { Textarea } from '@/components/ui/textarea';

const MAX_QUESTION_LENGTH = 4000;
const AVISO_LEGAL = 'Respuestas orientativas. Para confirmar cómo se aplica una norma a tu caso, solicita una revisión a Taxea.';
const BIENVENIDA = {
  id: 'welcome',
  rol: 'assistant',
  contenido: 'Puedo orientarte sobre **IVA, IGIC, IRPF, gastos deducibles, facturación y modelos tributarios**. ¿Qué necesitas saber?',
};

function horaActual() {
  return new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function errorConsulta(error) {
  const status = Number(error?.response?.status || error?.status);
  if (status === 429) return 'Has alcanzado el límite de consultas. Vuelve a intentarlo más tarde.';
  if ([401, 403, 404].includes(status)) return 'Comprueba que tienes una sesión activa y acceso a la empresa seleccionada.';
  if (status === 413) return 'Acorta la consulta a 4.000 caracteres como máximo.';
  return 'No se ha podido obtener una respuesta. Tu pregunta sigue en el cuadro de texto para volver a intentarlo.';
}

function ConversacionFiscal({ companyId, isAdmin, sessionId, onNuevaConversacion }) {
  const [mensajes, setMensajes] = useState([BIENVENIDA]);
  const [input, setInput] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [mostrarSugerencias, setMostrarSugerencias] = useState(true);
  const chatRef = useRef(null);
  const textareaRef = useRef(null);
  const scrollBottom = useRef(true);
  const enviando = useRef(false);
  const activa = useRef(true);

  useEffect(() => {
    activa.current = true;
    return () => { activa.current = false; };
  }, []);

  useEffect(() => {
    const chat = chatRef.current;
    if (chat && scrollBottom.current) chat.scrollTop = chat.scrollHeight;
  }, [mensajes, cargando, mostrarSugerencias]);

  const enviar = async (texto = input) => {
    const pregunta = texto.trim();
    if (!pregunta || enviando.current) return;
    if (pregunta.length > MAX_QUESTION_LENGTH) {
      setError('Acorta la consulta a 4.000 caracteres como máximo.');
      return;
    }

    enviando.current = true;
    scrollBottom.current = true;
    setMostrarSugerencias(false);
    setError('');
    setInput('');
    setCargando(true);

    const idPregunta = crypto.randomUUID();
    const historial = mensajes
      .filter(mensaje => mensaje.id !== BIENVENIDA.id)
      .slice(-6)
      .map(({ rol, contenido }) => ({ rol, contenido }));
    setMensajes(prev => [...prev, { id: idPregunta, rol: 'user', contenido: pregunta, hora: horaActual() }]);

    try {
      const { data } = await base44.functions.invoke('asistenteFiscal', {
        pregunta,
        company_id: companyId,
        historial,
        sesion_id: sessionId,
      });
      if (!activa.current) return;
      if (typeof data?.respuesta !== 'string' || !data.respuesta.trim()) throw new Error('CONSULTA_SIN_RESPUESTA');

      setMensajes(prev => [...prev, {
        id: crypto.randomUUID(),
        rol: 'assistant',
        contenido: data.respuesta,
        hora: horaActual(),
        nivel_riesgo: data.nivel_riesgo,
        impuesto: data.impuesto_detectado,
        estado_evidencia: data.estado_evidencia,
        fecha_consulta: data.fecha_consulta,
        fuentes_usadas: data.fuentes_usadas,
        derivar_asesor: data.derivar_asesor === true,
        consulta_id: data.consulta_id,
      }]);
    } catch (requestError) {
      if (!activa.current) return;
      setMensajes(prev => prev.filter(mensaje => mensaje.id !== idPregunta));
      setInput(pregunta);
      setError(errorConsulta(requestError));
      textareaRef.current?.focus();
    } finally {
      enviando.current = false;
      if (activa.current) setCargando(false);
    }
  };

  const solicitarRevision = async (consultaId) => {
    const { data } = await base44.functions.invoke('asistenteFiscal', {
      action: 'request_review',
      company_id: companyId,
      consulta_id: consultaId,
    });
    if (data?.ok !== true || data.reviewRequested !== true) throw new Error('REVISION_NO_CONFIRMADA');
  };

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[410px] max-h-[900px] flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-card px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Sparkles aria-hidden="true" className="h-5 w-5" />
          </div>
          <h1 className="font-jakarta text-lg font-bold leading-tight text-foreground">Asistente Fiscal Taxea</h1>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <Button variant="outline" size="sm" asChild>
              <Link to="/admin-asistente" className="gap-2 text-xs">
                <BarChart2 aria-hidden="true" className="h-3.5 w-3.5" />
                Panel admin
              </Link>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onNuevaConversacion}
            aria-label="Nueva conversación"
            title="Nueva conversación"
            className="h-10 w-10"
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <div
        ref={chatRef}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-background px-4 py-4"
        onScroll={(event) => {
          const element = event.currentTarget;
          scrollBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
        }}
      >
        <div role="log" aria-label="Conversación fiscal" className="space-y-4">
          {mensajes.map(mensaje => (
            <MensajeChat key={mensaje.id} mensaje={mensaje} companyId={companyId} onSolicitarRevision={solicitarRevision} />
          ))}
        </div>
        {cargando && <p role="status" className="text-sm text-muted-foreground">Preparando respuesta…</p>}
        {mostrarSugerencias && !cargando && <SugerenciasRapidas onSelect={enviar} />}
      </div>

      <form
        className="shrink-0 border-t border-border/60 bg-card px-4 pb-4 pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          void enviar();
        }}
      >
        <div className="mb-2 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <AlertCircle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div>
            <p id="aviso-fiscal">{AVISO_LEGAL}</p>
            <p id="aviso-privacidad-fiscal">Describe el caso sin NIF, IBAN, nombres de terceros ni otros datos identificativos.</p>
          </div>
        </div>
        {error && <p role="alert" className="mb-2 text-sm text-destructive">{error}</p>}
        <div className="flex items-end gap-2">
          <label htmlFor="consulta-fiscal" className="sr-only">Consulta fiscal</label>
          <Textarea
            id="consulta-fiscal"
            ref={textareaRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void enviar();
            }}
            placeholder="Escribe tu consulta fiscal"
            aria-describedby="aviso-fiscal aviso-privacidad-fiscal"
            className="max-h-[120px] min-h-11 flex-1 resize-none text-base"
            rows={1}
            maxLength={MAX_QUESTION_LENGTH}
            readOnly={cargando}
          />
          <Button
            type="submit"
            size="icon"
            className="h-11 w-11 shrink-0"
            aria-label="Enviar consulta"
            disabled={!input.trim() || cargando}
          >
            <Send aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
        {!mostrarSugerencias && (
          <button
            type="button"
            onClick={() => setMostrarSugerencias(true)}
            className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary"
          >
            <MessageSquare aria-hidden="true" className="h-3 w-3" />
            Ver preguntas frecuentes
          </button>
        )}
      </form>
    </div>
  );
}

function AsistentePorEmpresa({ companyId, isAdmin }) {
  const [sessionId, setSessionId] = useState(() => crypto.randomUUID());
  return (
    <ConversacionFiscal
      key={sessionId}
      companyId={companyId}
      isAdmin={isAdmin}
      sessionId={sessionId}
      onNuevaConversacion={() => setSessionId(crypto.randomUUID())}
    />
  );
}

export default function AsistenteFiscal() {
  const { company, user, isAdmin } = useOutletContext() || {};
  if (!company?.id) return <NoCompanyState pageName="el asistente fiscal" />;

  return (
    <AsistentePorEmpresa
      key={JSON.stringify([user?.id ?? user?.email, company.id])}
      companyId={company.id}
      isAdmin={isAdmin}
    />
  );
}
