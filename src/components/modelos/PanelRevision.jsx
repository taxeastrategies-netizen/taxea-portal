import { useState } from 'react';
import { AlertCircle, CheckCircle2, FileText, RotateCcw, User } from 'lucide-react';
import ProtectedDocumentPreview from '@/components/documentos/ProtectedDocumentPreview';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const fields = [
  { name: 'nif', label: 'NIF, NIE o CIF del contribuyente', maxLength: 40 },
  { name: 'nombre', label: 'Nombre completo o razón social', maxLength: 220 },
  { name: 'modelo', label: 'Número de modelo', placeholder: '303', maxLength: 20 },
  { name: 'anio', label: 'Ejercicio', placeholder: '2026', maxLength: 4, inputMode: 'numeric' },
  { name: 'periodo', label: 'Periodo', placeholder: '4T, 12, 0A', maxLength: 12 },
  { name: 'fechaPresentacion', label: 'Fecha de presentación', type: 'date', maxLength: 10 },
  { name: 'csv', label: 'CSV del justificante', maxLength: 64 },
  { name: 'numeroJustificante', label: 'Número oficial de justificante', maxLength: 40 },
];

export default function PanelRevision({ item, disabled, onEdit, onValidate, onRetry, onIgnore, onOpenDuplicate }) {
  const [values, setValues] = useState({});
  const [confirmed, setConfirmed] = useState(false);

  if (!item) return <p className="p-8 text-sm text-muted-foreground">Selecciona un documento para revisarlo.</p>;

  const form = { ...item.extraction, ...values };
  const terminal = ['confirmado', 'duplicado', 'ignorado'].includes(item.estado);
  const processing = ['pendiente', 'procesando', 'validando', 'archivando'].includes(item.estado);
  const locked = disabled || processing || terminal;

  function edit(name, value) {
    onEdit(item);
    setConfirmed(false);
    setValues((previous) => ({ ...previous, [name]: value }));
  }

  return (
    <div className="space-y-4 p-4">
      <header className="flex items-start gap-2">
        <FileText className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="break-all font-semibold text-foreground">{item.file.name}</h2>
          {item.confidence && <p className="text-xs text-muted-foreground">Confianza de lectura: {item.confidence}</p>}
        </div>
      </header>

      {item.error && <p role="status" className="flex gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm text-foreground">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />{item.error}
      </p>}
      {item.estado === 'confirmado' && <p className="flex items-center gap-2 text-sm text-teal">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Archivado en Documentos.
      </p>}
      {item.estado === 'duplicado' && <div className="flex flex-wrap items-center gap-2 text-sm">
        <p>Este justificante ya está en la cola o en Documentos.</p>
        {item.duplicateOf && <Button type="button" variant="outline" size="sm" onClick={() => onOpenDuplicate(item.duplicateOf)}>
          Ver primera copia
        </Button>}
      </div>}
      {item.estado === 'ignorado' && <p className="text-sm text-muted-foreground">Excluido de la tanda.</p>}

      {item.staged?.reference && (
        <div className="h-80 overflow-hidden rounded-lg border border-border bg-muted/30">
          <ProtectedDocumentPreview reference={item.staged.reference}
            title="Vista privada del justificante" mimeType="application/pdf" className="h-full w-full" />
        </div>
      )}

      {item.company?.id && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
          <User className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p>Empresa identificada por NIF: <strong>{item.company.name}</strong></p>
        </div>
      )}

      {item.staged && !terminal && (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!locked && confirmed) void onValidate(item, { ...form, justificante: true });
        }} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map(({ name, label, type, placeholder, maxLength, inputMode }) => (
              <label className="min-w-0 space-y-1 text-sm font-medium" key={name}>
                <span className="block">{label}</span>
                <Input type={type || 'text'} placeholder={placeholder} maxLength={maxLength} inputMode={inputMode}
                  value={form[name] ?? ''} disabled={locked} onChange={(event) => edit(name, event.target.value)} />
              </label>
            ))}
          </div>
          {!item.ready && (
            <label className="flex items-start gap-2 text-sm text-muted-foreground">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={confirmed} disabled={locked}
                onChange={(event) => setConfirmed(event.target.checked)} />
              He contrastado la identidad y los datos con el justificante oficial de presentación.
            </label>
          )}
          {!item.ready && <Button type="submit" disabled={locked || !confirmed}>Validar justificante</Button>}
          {item.ready && <p className="text-sm text-teal" role="status">Listo para archivar y avisar al publicar la tanda.</p>}
        </form>
      )}

      {!terminal && !processing && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => {
            setValues({}); setConfirmed(false); onRetry(item);
          }}>
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" /> Reintentar OCR
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={locked} onClick={() => onIgnore(item)}>Excluir de la tanda</Button>
        </div>
      )}
    </div>
  );
}
