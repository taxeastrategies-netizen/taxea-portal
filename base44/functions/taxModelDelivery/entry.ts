import { createClientFromRequest } from 'npm:@base44/sdk@0.8.48';
import { archiveTaxModelDelivery, inspectTaxModelDelivery, withTaxDeliveryLock } from './archive.mjs';
import { handleTaxModelDelivery } from './delivery.mjs';

const data = response => response?.data ?? response;

Deno.serve(request => handleTaxModelDelivery({
  request,
  makeClient: createClientFromRequest,
  inspect: inspectTaxModelDelivery,
  lock: withTaxDeliveryLock,
  archive: async ({ client, service, actor, companyId, batchId, record, renew }) => {
    const saved = await archiveTaxModelDelivery({
      svc: service, actor, companyId, batchId, stagedAssetId: record.assetId,
      extracted: record.extraction, confirmed: true, renew,
      copyStagedAsset: async (assetId, targetCompanyId) => data(await client.functions.invoke('documentStorage', {
        action: 'assign_staged_asset', assetId, companyId: targetCompanyId,
      })),
      linkDocument: async payload => data(await client.functions.invoke('fiscalCalendarOperations', {
        action: 'link_document', ...payload,
      })),
    });
    return {
      ...saved,
      warning: saved.warning === 'CALENDAR_LINK_PENDING' ? 'El justificante está archivado. El vínculo al calendario sigue pendiente.' : saved.warning,
    };
  },
}));
