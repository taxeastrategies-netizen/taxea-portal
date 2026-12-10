import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

async function requestDossierNote(action, companyId, text) {
  const response = await base44.functions.invoke('fiscalOperations', { action, companyId, ...(text !== undefined ? { text } : {}) });
  const result = response?.data ?? response;
  if (!result?.ok || result.companyId !== companyId) {
    throw new Error(result?.error || 'No se pudo actualizar la anotación.');
  }
  return result.note;
}

export default function ClientDossierNoteEditor({ companyId, userId }) {
  const cache = useQueryClient();
  const noteKey = ['client-dossier-note', userId, companyId];
  const [draft, setDraft] = useState(null);
  const note = useQuery({
    queryKey: noteKey,
    queryFn: () => requestDossierNote('client_dossier_note', companyId, undefined),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (value) => requestDossierNote('client_dossier_save_note', companyId, value),
    onSuccess: (saved) => {
      cache.setQueryData(noteKey, saved);
      cache.invalidateQueries({ queryKey: ['client-dossier', userId, companyId] });
      setDraft(null);
    },
  });
  const original = note.data?.text ?? '';
  const value = draft ?? original;

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div>
        <h4 className="font-semibold text-foreground">Anotación de la ficha societaria</h4>
        <p className="text-xs text-muted-foreground">Este texto será visible para el cliente en su ficha.</p>
      </div>
      {note.isPending ? <p role="status" className="text-sm text-muted-foreground">Cargando anotación…</p> : note.isError ? (
        <div className="space-y-2" role="alert">
          <p className="text-sm">No se pudo cargar la anotación.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => note.refetch()}>Reintentar</Button>
        </div>
      ) : (
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          if (!save.isPending && value.trim() !== original) save.mutate(value);
        }}>
          <Label htmlFor="client-dossier-note">Texto visible al cliente</Label>
          <Textarea id="client-dossier-note" rows={4} maxLength={2500} disabled={save.isPending} value={value}
            onChange={(event) => { save.reset(); setDraft(event.target.value); }} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" disabled={save.isPending || value.trim() === original}>
              {save.isPending ? 'Guardando…' : 'Guardar anotación'}
            </Button>
            {save.isSuccess && <p role="status" className="text-xs text-muted-foreground">Anotación guardada.</p>}
            {save.isError && <p role="alert" className="text-xs text-destructive">No se pudo guardar la anotación.</p>}
          </div>
        </form>
      )}
    </section>
  );
}
