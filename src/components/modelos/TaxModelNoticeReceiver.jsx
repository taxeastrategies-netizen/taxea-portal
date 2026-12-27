import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import TaxModelNotice from './TaxModelNotice';

/**
 * Claims each presentation surface once for the signed-in user on the server.
 * The layout mounts this receiver in a keyed user, company and surface scope.
 */
export default function TaxModelNoticeReceiver({ companyId, surface, completionKey, onFinished }) {
  const [documents, setDocuments] = useState([]);
  const inFlight = useRef(null);

  useEffect(() => {
    let active = true;
    let retryTimer;

    async function claim(attempt = 0) {
      try {
        // Keep the first response available when React reruns the effect in StrictMode.
        inFlight.current ??= base44.functions.invoke('taxModelDelivery', {
          action: 'claim_notices', companyId, surface,
        });
        const response = await inFlight.current;
        const notice = response?.data ?? response;
        if (!active) return;
        if (notice?.ok === true && notice.companyId === companyId && Array.isArray(notice.documents)) {
          setDocuments(notice.documents);
          if (notice.documents.length) return;
        }
        onFinished?.(completionKey);
      } catch (error) {
        const status = Number(error?.response?.status ?? error?.status);
        const code = error?.response?.data?.code ?? error?.data?.code;
        if (active && attempt < 4 && status === 409 && code === 'delivery_busy') {
          inFlight.current = null;
          retryTimer = window.setTimeout(() => claim(attempt + 1), 300 * (attempt + 1));
          return;
        }
        if (active) onFinished?.(completionKey);
      }
    }

    void claim();
    return () => {
      active = false;
      window.clearTimeout(retryTimer);
    };
  }, [companyId, surface, completionKey, onFinished]);

  return <TaxModelNotice surface={surface} documents={documents} onDismiss={() => {
    setDocuments([]);
    onFinished?.(completionKey);
  }} />;
}
