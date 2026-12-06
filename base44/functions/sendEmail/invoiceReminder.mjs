const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const result=(status,error,message)=>Response.json({error,message},{status});

// The company row already exists, so a conditional update is an atomic lease:
// no create-then-check race, no client-writable lock and no financial mutations.
export async function sendInvoiceReminder({service,user,company,invoice,fromEmail,sendEmail,now=Date.now}){
 if(!company?.id||!invoice||invoice.company_id!==company.id||invoice.tipo!=='emitida'||invoice.anulada||invoice.estado_cobro==='cobrada')return result(404,'invoice_unavailable','Factura no disponible para este recordatorio.');
 const recipient=String(invoice.cliente_email||'').trim().toLowerCase();
 if(!EMAIL.test(recipient)||/[\r\n]/.test(recipient))return result(400,'invoice_unavailable','La factura no tiene un destinatario válido.');
 if(!EMAIL.test(String(fromEmail||'')))return result(503,'email_not_configured','El envío de correo no está configurado.');
 const stamp=new Date(now()).toISOString(),dayKey=stamp.slice(0,10),minuteKey=stamp.slice(0,16);
 const token=crypto.randomUUID(),expires=now()+90_000;
 const lock=await service.entities.Company.updateMany({id:company.id,$or:[{reminder_delivery_lock_token:{$in:[null,'']}},{reminder_delivery_lock_expires_at:{$lte:now()}}]},{$set:{reminder_delivery_lock_token:token,reminder_delivery_lock_expires_at:expires}});
 if(Number(lock?.updated)!==1)return result(409,'reminder_busy','Hay un envío en curso. Espera antes de volver a intentarlo.');
 let event,dispatched=false,accepted=false;
 try{
  const usage=await service.entities.CoreIntegrationUsage.filter({companyId:company.id,dayKey,operation:'reminder'},'-created_date',500,0);
  const active=(usage||[]).filter(row=>row.status!=='error');
  if(active.some(row=>row.targetId===invoice.id))return result(409,'reminder_already_requested','Este recordatorio ya se solicitó hoy. Revisa la bandeja de salida.');
  if(active.length>=10||active.filter(row=>row.minuteKey===minuteKey).length>=2)return result(429,'reminder_limit','Límite temporal de recordatorios alcanzado.');
  // Reload under the lease: a payment or annulment may have arrived while waiting.
  const current=await service.entities.Invoice.get(invoice.id);
  if(!current||current.company_id!==company.id||current.tipo!=='emitida'||current.anulada||current.estado_cobro==='cobrada'||String(current.cliente_email||'').trim().toLowerCase()!==recipient)return result(409,'invoice_unavailable','La factura ha cambiado. Actualiza antes de enviar.');
  const number=String(current.numero_factura||'').replace(/[\r\n]/g,' ').slice(0,80);
  const name=String(company.nombre_comercial||company.razon_social||'Taxea').replace(/[\r\n"<>]/g,'').slice(0,100);
  const html='<p>Le recordamos que la factura <strong>'+escapeHtml(number)+'</strong> está pendiente de pago.</p><p>Fecha de vencimiento: '+escapeHtml(String(current.fecha_vencimiento||'no indicada').slice(0,20))+'</p><p>Si ya realizó el pago, ignore este aviso.</p><p>'+escapeHtml(name)+'</p>';
  event=await service.entities.CoreIntegrationUsage.create({userId:String(user.id),companyId:company.id,dayKey,minuteKey,operation:'reminder',targetId:invoice.id,status:'reserved'});
  dispatched=true;
  let data;
  try{
   data=await sendEmail({fromEmail,fromName:name||'Taxea',to:[recipient],cc:[],bcc:[],subject:'Recordatorio de pago — Factura '+number,html,attachments:[]});
   accepted=true;
  }catch(error){
   const code=String(error?.code||'');
   // An explicit rejection is safe to retry once the configuration is fixed.
   if(code==='email_rejected'||code==='email_auth_failed'){
    await service.entities.CoreIntegrationUsage.update(event.id,{status:'error',completedAt:new Date(now()).toISOString()}).catch(()=>{});
    return result(code==='email_auth_failed'?403:502,code,'El proveedor de correo no aceptó el recordatorio. Revisa la configuración antes de repetir.');
   }
   throw error;
  }
  // If persistence fails after the provider accepted, keep the reservation. It
  // blocks automatic retries and the caller receives a truthful success with warning.
  let warning;
  try{await service.entities.CoreIntegrationUsage.update(event.id,{status:'success',completedAt:new Date(now()).toISOString()});}catch{warning='El correo se envió, pero la trazabilidad está pendiente. No repitas el envío.';}
  return Response.json({ok:true,via:'resend',from:fromEmail,id:data.id,attachment_count:0,warning});
 }catch{
  // A reservation persists for the rest of the day after an ambiguous dispatch.
  // Never change invoice amounts, posting, paid state, source PDF or subaccounts.
  if(dispatched&&!accepted)return result(409,'reminder_delivery_uncertain','El proveedor no confirmó el resultado. Revisa la bandeja de salida; el portal no reenviará automáticamente.');
  return result(503,'reminder_unavailable','No se pudo preparar el recordatorio. No se ha enviado.');
 }finally{
  await service.entities.Company.updateMany({id:company.id,reminder_delivery_lock_token:token},{$set:{reminder_delivery_lock_token:'',reminder_delivery_lock_expires_at:0}}).catch(()=>{});
 }
}