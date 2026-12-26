export const GUIDE_VERSION = '1';

const SOURCES = {
  irpf: {
    label: 'BOE · Ley del IRPF, arts. 27 a 31',
    url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764#a27',
  },
  directa: {
    label: 'AEAT · Gastos en actividades económicas en estimación directa (Renta 2025)',
    url: 'https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c07-rendimientos-actividades-economicas-estimacion-directa/fase-1-determinacion-rendimiento-neto/gastos-fiscalmente-deducibles.html',
  },
  is: {
    label: 'BOE · Ley del Impuesto sobre Sociedades, arts. 10 a 16',
    url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328#a10',
  },
  amortizacion: {
    label: 'BOE · Amortizaciones, art. 12 de la Ley del Impuesto sobre Sociedades',
    url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328#a12',
  },
  atenciones: {
    label: 'BOE · Gastos no deducibles y atenciones, art. 15 de la Ley del Impuesto sobre Sociedades',
    url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328#a15',
  },
  titulares: {
    label: 'AEAT · Gastos del titular de la actividad en estimación directa',
    url: 'https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c07-rendimientos-actividades-economicas-estimacion-directa/fase-1-determinacion-rendimiento-neto/gastos-fiscalmente-deducibles/gastos-titular-actividad.html',
  },
  afectacion: {
    label: 'AEAT · Criterios de afectación de bienes a la actividad en IRPF',
    url: 'https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c06-rendimientos-actividades-economicas-cuestiones-generales/elementos-patrimoniales-afectos-actividad-economica/criterios-afectacion-bienes-derechos-ejercicio.html',
  },
  modulos: {
    label: 'AEAT · Cómo se determina el rendimiento en estimación objetiva',
    url: 'https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c06-rendimientos-actividades-economicas-cuestiones-generales/metodo-modalidades-determinacion-rendimiento-neto/cuadros-metodos-modalidades-determinacion-estimacion-objetiva.html',
  },
  patrimonio: {
    label: 'AEAT · Reglas generales de cálculo de ganancias y pérdidas patrimoniales',
    url: 'https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c11-ganancias-perdidas-patrimoniales/determinacion-importe-ganancias-perdidas-patrimon-generales/derivadas-transmisiones-onerosas-lucrativas/reglas-generales-calculo.html',
  },
  iva: {
    label: 'AEAT · Qué cuotas de IVA pueden deducirse',
    url: 'https://sede.agenciatributaria.gob.es/Sede/iva/que-iva-soportado-puedo-deducir/que-puedo-deducir.html',
  },
  ivaExenciones: {
    label: 'AEAT · Operaciones exentas de IVA y efectos en la deducción',
    url: 'https://sede.agenciatributaria.gob.es/Sede/iva/calculo-iva-repercutido-clientes/que-casos-no-tengo-que-iva/operaciones-exentas.html',
  },
  ivaEquivalencia: {
    label: 'AEAT · Registro de gastos en recargo de equivalencia',
    url: 'https://sede.agenciatributaria.gob.es/Sede/iva/facturacion-registro/preguntas-frecuentes/libro-registro-facturas-recibidas-iva-irpf.html?faqId=5568ee2ab0eff710VgnVCM100000dc381e0aRCRD',
  },
  suplidos: {
    label: 'BOE · Suplidos y base imponible del IVA, art. 78 de la Ley del IVA',
    url: 'https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740#a78',
  },
  igic: {
    label: 'BOE · Ley 20/1991, deducción del IGIC, arts. 28 y siguientes',
    url: 'https://www.boe.es/buscar/act.php?id=BOE-A-1991-14463#a28',
  },
  repep: {
    label: 'Agencia Tributaria Canaria · Régimen especial del pequeño empresario o profesional',
    url: 'https://www3.gobiernodecanarias.org/tributos/atc/w/regimen-especial-peque%C3%B1o-empresario-o-profesional-repep',
  },
  minorista: {
    label: 'Gobierno de Canarias · Régimen Económico y Fiscal canario',
    url: 'https://www.gobiernodecanarias.org/hacienda/ref/ref_fiscal.html',
  },
};

const CATEGORIES = {
  tools: 'Tecnología y herramientas',
  external: 'Servicios profesionales',
  premises: 'Local y suministros',
  commercial: 'Comercial y clientes',
  purchases: 'Compras y costes directos',
  people: 'Personal y formación',
  travel: 'Desplazamientos',
  finance: 'Seguros y financiación',
  assets: 'Inversiones y amortización',
  taxes: 'Tributos y trámites',
};

const ordinary = 'ordinary';
const conditional = 'conditional';
const review = 'review';

// Each example describes a separate expense, including what supports the link to the business.
function entry(id, title, category, summary, requirements, evidence, status = ordinary, sourceIds = []) {
  return { id, title, category: CATEGORIES[category], summary, requirements, evidence, status, sourceIds };
}

const COMMON = [
  entry('asesoria-fiscal', 'Asesoría fiscal y contable', 'external', 'Cuotas por contabilidad, obligaciones fiscales y cierre del negocio.', 'Separa los servicios de la actividad de las consultas exclusivamente particulares.', 'Factura y encargo o contrato del servicio.'),
  entry('rc', 'Seguro de responsabilidad civil profesional', 'finance', 'Prima por riesgos derivados de prestar servicios o elaborar productos.', 'La póliza debe cubrir la actividad del negocio.', 'Póliza, recibo y periodo asegurado.'),
  entry('material-oficina', 'Papelería y consumibles de oficina', 'purchases', 'Material de archivo, papel, sobres y consumibles utilizados para trabajar.', 'Registra solo las compras destinadas al negocio.', 'Factura con el material desglosado.'),
  entry('software-suscripcion', 'Suscripciones de software de trabajo', 'tools', 'Planes periódicos de ofimática, edición o gestión que se utilizan en los proyectos.', 'Identifica la licencia del negocio y el periodo del servicio.', 'Factura, nombre del plan y usuario profesional.'),
  entry('telefonia', 'Línea de teléfono profesional', 'premises', 'Cuotas y llamadas de la línea dedicada a clientes y proveedores.', 'Acredita el uso profesional. Si la línea es mixta, revisa el tratamiento de la parte privada.', 'Contrato, facturas y asignación del número profesional.', conditional),
  entry('internet', 'Conexión a Internet del centro de trabajo', 'premises', 'Servicio de acceso a Internet del local u oficina.', 'La regla de la vivienda habitual en IRPF se analiza aparte.', 'Contrato con la dirección de instalación y facturas.'),
  entry('dominio-web', 'Dominio y alojamiento de la web', 'tools', 'Registro y mantenimiento del dominio y alojamiento de la web comercial.', 'El dominio y el contenido deben corresponder al negocio.', 'Factura y referencia del dominio.'),
  entry('copias-seguridad', 'Copias de seguridad y custodia digital', 'tools', 'Almacenamiento contratado para recuperar archivos profesionales.', 'Identifica el repositorio de trabajo y excluye el plan personal.', 'Factura y contrato del proveedor.'),
  entry('seguridad-digital', 'Protección de sistemas y accesos', 'tools', 'Antimalware, gestor de contraseñas o supervisión de accesos del negocio.', 'Conserva el alcance cubierto por las licencias o servicios.', 'Factura con el plan y equipos o usuarios cubiertos.'),
  entry('mantenimiento-it', 'Soporte informático y mantenimiento', 'tools', 'Reparación de incidencias y mantenimiento del equipo del negocio.', 'Diferencia un servicio corriente de la mejora de un activo.', 'Factura y parte técnico.'),
  entry('certificado', 'Certificados de firma e identificación digital', 'tools', 'Emisión o renovación de certificados empleados para trámites del negocio.', 'Justifica la finalidad profesional si las credenciales se utilizan también a título personal.', 'Factura e identificación del tipo de certificado.', conditional),
  entry('material-corporativo', 'Diseño e impresión de material comercial', 'commercial', 'Tarjetas, folletos y otros soportes destinados a captar clientes.', 'Conserva muestras o el encargo para justificar su finalidad profesional.', 'Factura, pedido y muestra del material.'),
  entry('publicidad', 'Publicidad y campañas de captación', 'commercial', 'Campañas de pago, promoción en buscadores o compra de espacios de publicidad.', 'Documenta la marca, el público y la finalidad comercial de la campaña.', 'Facturas y resumen de la campaña.'),
  entry('ferias', 'Inscripción y presencia en ferias', 'commercial', 'Entrada profesional, participación o espacio en ferias y congresos del sector.', 'Relaciona el evento con productos, servicios o clientes del negocio.', 'Factura, programa e inscripción.'),
  entry('comisiones-venta', 'Comisiones de intermediación comercial', 'commercial', 'Importes pagados por captar o materializar ventas para la empresa.', 'Concilia cada comisión con las ventas o la liquidación acordada.', 'Contrato, liquidaciones y factura.'),
  entry('atencion-clientes', 'Atenciones a clientes y proveedores', 'commercial', 'Comidas y obsequios de representación vinculados a relaciones comerciales.', 'Acredita destinatario y motivo. Revisa el límite fiscal del 1 % de la cifra de negocios para atenciones y el tratamiento separado del impuesto indirecto.', 'Factura y nota de participantes, empresa y motivo.', review, ['atenciones']),
  entry('formacion', 'Cursos de actualización profesional', 'people', 'Formación relacionada con servicios, procesos o productos de la actividad.', 'Explica la aplicación del curso al negocio actual y revisa cursos ajenos a la actividad.', 'Factura, programa y justificante de asistencia.', conditional),
  entry('publicaciones', 'Publicaciones y documentación técnica', 'people', 'Manuales y bases de conocimiento de la especialidad profesional.', 'Relaciona la temática con los trabajos realizados.', 'Factura, suscripción o referencia de la publicación.'),
  entry('colegiacion', 'Cuotas de colegio o asociación profesional', 'people', 'Cuotas vinculadas al ejercicio profesional o a representación sectorial.', 'Verifica si hay contraprestación profesional y excluye asociaciones de carácter personal.', 'Recibo, detalle de la cuota y vínculo con la actividad.', conditional),
  entry('alquiler-local', 'Alquiler de local, despacho o espacio de trabajo', 'premises', 'Rentas del espacio utilizado para desarrollar la actividad.', 'Verifica si corresponde practicar retención. La fianza no es renta del periodo.', 'Contrato, recibos o facturas y pagos.'),
  entry('electricidad-local', 'Electricidad y otros suministros del local', 'premises', 'Electricidad, climatización, gas, agua y cuotas de suministro del establecimiento.', 'Identifica el local y el periodo. Para una vivienda parcialmente afecta se aplican reglas distintas.', 'Facturas del suministro e identificación del local.'),
  entry('reparaciones-local', 'Reparaciones y conservación del local', 'premises', 'Trabajos para mantener las instalaciones en funcionamiento.', 'Una reforma que amplía capacidad o vida útil puede ser una inversión amortizable.', 'Factura detallada, presupuesto y descripción de la obra.', conditional),
  entry('limpieza-local', 'Limpieza y desinfección del local', 'premises', 'Servicios de limpieza del espacio profesional y sus consumibles propios.', 'Acota el servicio al establecimiento o área de trabajo.', 'Factura y contrato o partes del servicio.'),
  entry('seguridad-local', 'Alarma y vigilancia del local', 'premises', 'Vigilancia, central receptora y control de accesos del establecimiento.', 'Separa la instalación duradera de la cuota periódica de vigilancia.', 'Contrato, factura y ubicación del sistema.'),
  entry('seguro-local', 'Seguro multirriesgo y de inventario', 'finance', 'Cobertura de instalaciones, bienes y existencias del negocio.', 'Desglosa cualquier cobertura que recaiga sobre bienes de uso particular.', 'Póliza, pago y relación de bienes asegurados.'),
  entry('comision-cobro', 'Comisiones de tarjeta y pasarela de pago', 'finance', 'Tarifas de TPV, tarjeta o pasarela por cobrar ventas del negocio.', 'Concilia el cobro bruto y la comisión. Evita anotar únicamente el ingreso neto.', 'Extracto de pasarela y liquidaciones vinculadas a ventas.'),
  entry('gastos-banco', 'Comisiones de la cuenta del negocio', 'finance', 'Mantenimiento y servicios de la cuenta usada para la actividad.', 'Identifica cargos profesionales y revisa separadamente los cargos personales.', 'Extracto y detalle de comisiones.'),
  entry('intereses', 'Intereses de financiación profesional', 'finance', 'Intereses de préstamos o pólizas financiando la actividad.', 'El principal devuelto no es gasto. Revisa afectación, imputación y límites de gastos financieros.', 'Contrato, cuadro de amortización y destino acreditado de los fondos.', review),
  entry('garantias-financieras', 'Comisiones por avales y garantías', 'finance', 'Coste de avales exigidos para contratos o financiación del negocio.', 'Imputa las comisiones al periodo correspondiente. El depósito que se recupera no es gasto.', 'Contrato, liquidación del aval y destino empresarial.', conditional),
  entry('envios', 'Mensajería y envíos profesionales', 'purchases', 'Envío de documentos, muestras, material o pedidos a clientes.', 'Relaciona el envío con el destinatario o expediente.', 'Factura, albarán y número de seguimiento.'),
  entry('transporte-publico', 'Tren, autobús, vuelo o taxi de trabajo', 'travel', 'Desplazamientos por visitas, eventos o encargos concretos.', 'Justifica el itinerario y el motivo profesional; separa extensiones por ocio.', 'Factura o billete, agenda y motivo profesional.', conditional),
  entry('alojamiento', 'Alojamiento durante un viaje profesional', 'travel', 'Pernoctaciones necesarias para un trabajo fuera de la ubicación habitual.', 'Documenta fechas y necesidad del viaje; separa noches y acompañantes privados.', 'Factura del alojamiento, agenda y justificante de viaje.', conditional),
  entry('vehiculos', 'Vehículo, combustible y aparcamiento', 'travel', 'Costes de un vehículo que interviene en la actividad, si se acredita su afectación.', 'Revisa la afectación y las excepciones en IRPF. El tratamiento en IVA o IGIC es independiente. No traslades porcentajes de un impuesto a otro.', 'Facturas, titularidad, calendario e itinerarios profesionales.', review, ['iva', 'afectacion']),
  entry('equipos', 'Equipos informáticos como inversión', 'assets', 'Ordenadores y equipos duraderos para producir o gestionar el trabajo.', 'Determina si se registra como inmovilizado, desde cuándo se utiliza y la amortización aplicable.', 'Factura, inventario de activos y fecha de puesta en uso.', conditional, ['amortizacion']),
  entry('mobiliario', 'Mobiliario y equipamiento del puesto', 'assets', 'Mesas, sillas, mostradores o estanterías usados de forma estable en la actividad.', 'Distingue material corriente de inversión amortizable y registra la afectación.', 'Factura e inventario con ubicación y fecha de uso.', conditional, ['amortizacion']),
  entry('licencia-activo', 'Licencias de software de adquisición duradera', 'assets', 'Adquisición de derechos de uso de un programa que se utiliza durante varios ejercicios.', 'Verifica si cumple los requisitos para activarse como inmovilizado intangible antes de registrar la amortización.', 'Contrato de licencia y factura con los derechos adquiridos.', review, ['amortizacion']),
  entry('alquiler-equipo', 'Alquiler operativo de equipos', 'assets', 'Alquiler temporal de impresoras, equipos o herramientas para la actividad.', 'Revisa si el contrato es arrendamiento financiero o contiene una opción de compra relevante.', 'Contrato, factura y fechas de alquiler.', conditional),
  entry('personal', 'Sueldos y otras retribuciones del personal', 'people', 'Salarios del personal que trabaja para el negocio.', 'Aplica las reglas laborales y fiscales pertinentes, incluidas las de vinculadas cuando procedan.', 'Nóminas, contrato y pagos.'),
  entry('seguridad-social-personal', 'Seguridad Social a cargo de la empresa', 'people', 'Cotizaciones empresariales correspondientes a la plantilla.', 'Distingue la parte a cargo del empleado y las cotizaciones del titular.', 'RLC, RNT y justificante de ingreso.'),
  entry('prevencion', 'Prevención de riesgos laborales', 'people', 'Servicios preventivos, evaluaciones y vigilancia de salud laboral contratados.', 'La evaluación y el contrato deben cubrir puestos o actividades del negocio.', 'Contrato, factura y documentación del servicio.'),
  entry('epi', 'Uniformes y equipos de protección', 'people', 'Ropa laboral identificable y equipos de seguridad propios de las tareas.', 'Justifica la finalidad profesional. La ropa ordinaria que sirve para uso personal requiere revisión.', 'Factura desglosada y evaluación o norma interna de trabajo.', conditional),
  entry('gastos-dietas-personal', 'Viajes y dietas del personal', 'people', 'Gastos pagados o reembolsados a empleados por desplazamientos de trabajo.', 'Acredita el desplazamiento y distingue el gasto empresarial del tratamiento en IRPF y nómina del empleado.', 'Parte de viaje, liquidación y facturas.', conditional),
  entry('subcontrata', 'Subcontratación de trabajo y especialistas', 'external', 'Servicios contratados para ejecutar una parte del trabajo vendido al cliente.', 'Acredita el trabajo efectivamente prestado y revisa la retención cuando proceda.', 'Contrato, factura, entregables y referencia al proyecto.'),
  entry('juridico', 'Servicios jurídicos y defensa del negocio', 'external', 'Honorarios por contratos, reclamaciones u otros asuntos de la actividad.', 'Separa los encargos privados y revisa el tratamiento de costes vinculados a adquisiciones o litigios específicos.', 'Encargo y factura con el asunto empresarial.', conditional),
  entry('tasa-licencia', 'Tasas y licencias de actividad', 'taxes', 'Tasas por aperturas, autorizaciones o trámites exigidos al establecimiento.', 'Comprueba si el importe es del periodo o forma parte del coste de un activo. Multas y sanciones se analizan aparte.', 'Liquidación o resolución y pago.', conditional),
  entry('proteccion-datos', 'Servicios de protección de datos', 'external', 'Consultoría, revisión de contratos o cumplimiento en protección de datos del negocio.', 'Identifica el sistema, tratamiento o parte del servicio profesional atendido.', 'Contrato y factura con el alcance del servicio.'),
  entry('notaria-registro', 'Notaría y registros de trámites del negocio', 'taxes', 'Aranceles relativos a trámites empresariales identificados.', 'Verifica si corresponde gasto corriente, coste de un activo u otro tratamiento, especialmente en constituciones y operaciones societarias.', 'Factura del fedatario o registro y documento del trámite.', review),
  entry('residuos', 'Gestión de residuos de la actividad', 'premises', 'Recogida, transporte y tratamiento de residuos generados por el negocio.', 'Identifica el establecimiento y, si procede, el tipo de residuo y gestor autorizado.', 'Factura, contrato y albarán de recogida.'),
  entry('seleccion', 'Selección y contratación de personal', 'people', 'Servicios de selección o anuncios para cubrir puestos de la empresa.', 'Identifica la vacante y la contratación prevista aunque finalmente no se cubra.', 'Factura, encargo y anuncio o perfil del puesto.'),
  entry('tributos-local', 'Tributos locales afectos al negocio', 'taxes', 'Tributos como el IAE, cuando proceda, o el IBI correspondiente a un inmueble afecto.', 'Confirma obligación, titularidad y afectación. Revisa el criterio para activos o espacios de uso mixto.', 'Recibo de liquidación, pago y datos del inmueble o actividad.', conditional),
];

const IRPF_ONLY = [
  entry('reta', 'Cuotas de autónomos del titular', 'people', 'Cotizaciones del titular relacionadas con su actividad.', 'Verifica que se imputan a la actividad y revisa las regularizaciones de cuotas.', 'Recibos, extractos y liquidación de regularización, cuando exista.', conditional, ['titulares']),
  entry('mutualidad', 'Mutualidad de previsión alternativa al RETA', 'people', 'Aportaciones del profesional cuando la mutualidad actúa legalmente como alternativa.', 'Comprueba las contingencias cubiertas, el límite aplicable y la diferencia con aportaciones complementarias.', 'Certificado de la mutualidad y recibos del periodo.', review, ['titulares']),
  entry('comidas-titular', 'Manutención del titular durante la actividad', 'travel', 'Comidas del propio autónomo justificadas por su actividad.', 'El gasto debe realizarse en hostelería o restauración, pagarse por medios electrónicos y respetar los límites reglamentarios. Documenta el motivo.', 'Factura del establecimiento, pago electrónico y motivo.', review, ['titulares']),
  entry('casa-suministros', 'Suministros de la vivienda parcialmente afecta', 'premises', 'Agua, luz, gas, teléfono o Internet de la vivienda habitual parcialmente destinada a la actividad.', 'En IRPF, la regla ordinaria aplica el 30 % sobre la proporción de superficie afecta, salvo prueba de otro porcentaje. La deducción de IVA o IGIC se analiza aparte.', 'Facturas, metros afectados y documentación censal de la actividad.', review, ['irpf', 'titulares']),
  entry('seguro-salud-titular', 'Seguro de enfermedad del titular', 'finance', 'Primas de enfermedad del titular y de familiares que cumplan los requisitos.', 'En estimación directa, comprueba parentesco, convivencia y límites por persona. La regla no convierte cualquier gasto médico personal en gasto del negocio.', 'Póliza, certificado de personas cubiertas y recibos.', review, ['irpf', 'titulares']),
];

const SECTOR_ENTRIES = {
  gestion: [
    entry('bases-normativas', 'Bases de datos jurídicas y administrativas', 'tools', 'Acceso profesional a legislación, formularios y resoluciones para gestionar expedientes.', 'El acceso debe utilizarse para el servicio prestado.', 'Factura y detalle de la herramienta o suscripción.'),
    entry('expediente-saas', 'Gestión digital de expedientes de clientes', 'tools', 'Cuotas de aplicaciones de seguimiento de trámites y trabajo con documentación.', 'Identifica cuentas de trabajo, planes y periodo consumido.', 'Contrato, factura y detalle del plan.'),
    entry('firma-clientes', 'Servicios de firma y notificación a clientes', 'tools', 'Costes por firmar encargos u obtener evidencias de entrega en gestiones de clientes.', 'Justifica que los envíos y firmas corresponden a expedientes profesionales.', 'Factura del proveedor y resumen de operaciones.'),
    entry('traduccion', 'Traducción jurada e interpretación de expedientes', 'external', 'Servicios lingüísticos solicitados para extranjería, trámites y documentos de clientes.', 'Identifica el expediente y revisa si procede retención al proveedor.', 'Factura del traductor o intérprete y encargo.'),
    entry('corresponsales', 'Colaboraciones con corresponsales y gestores', 'external', 'Servicios de profesionales locales en trámites encomendados al negocio.', 'Diferencia el servicio contratado por la empresa de un pago en nombre y por cuenta del cliente.', 'Factura a la empresa y referencia del expediente.', conditional),
    entry('tasa-tramite', 'Tasas satisfechas por el propio negocio', 'taxes', 'Costes administrativos por actuaciones en las que el negocio es sujeto obligado.', 'Para que sea suplido, el pago debe ser en nombre y por cuenta del cliente, con su mandato expreso y justificación del importe exacto. En ese caso no constituye gasto propio.', 'Liquidación, titular de la tasa, mandato y registro del pago.', review),
    entry('verificacion-identidad', 'Verificación de identidad en trámites remotos', 'tools', 'Servicios de comprobación de identidad necesarios para expedientes profesionales.', 'Conserva el contrato y el volumen del servicio, evitando archivar datos personales innecesarios.', 'Factura y referencia al servicio contratado.'),
    entry('digitalizacion', 'Digitalización masiva y archivo de expedientes', 'external', 'Servicios de terceros para escanear, indexar o custodiar documentación profesional.', 'Delimita el periodo y el volumen de expedientes del negocio.', 'Contrato, factura y entregables del servicio.'),
    entry('salas-reunion', 'Alquiler puntual de salas para clientes', 'premises', 'Salas por horas para entrevistas, reuniones o sesiones de asesoramiento.', 'Organiza las reservas por fecha y actividad profesional. Sepáralas del alquiler permanente.', 'Factura, reserva y finalidad de la reunión.'),
    entry('identificacion-cliente', 'Informes, apostillas y certificaciones de expedientes', 'purchases', 'Adquisición de informes o certificados por la empresa para prestar el servicio.', 'Verifica a nombre de quién se emitió el certificado y quién debía pagar. Si se adelantó por cuenta del cliente, revisa si cumple las condiciones de suplido.', 'Factura, documentación del encargo y referencia del trámite.', review),
  ],
  salud: [
    entry('fungible-clinico', 'Material sanitario fungible', 'purchases', 'Guantes, gasas, apósitos y otros consumibles usados en consultas o tratamientos.', 'Acredita el destino clínico y registra como existencias cuando corresponda.', 'Facturas de proveedor y control básico de consumos.'),
    entry('esterilizacion', 'Esterilización de instrumental', 'external', 'Consumibles o servicios específicos para higienizar material clínico.', 'Diferencia el servicio o fungible de la adquisición de maquinaria duradera.', 'Factura, contrato o registro del servicio.'),
    entry('laboratorio', 'Pruebas y análisis subcontratados', 'external', 'Ensayos o análisis necesarios para atender a pacientes de la clínica.', 'Justifica el servicio facturado sin incorporar datos sensibles innecesarios al soporte fiscal.', 'Contrato, factura y relación de servicios prestados.'),
    entry('material-clinico', 'Amortización de equipamiento clínico', 'assets', 'Equipos utilizados para diagnóstico, tratamiento o rehabilitación.', 'Registra adquisición, afectación y amortización. Separa el mantenimiento periódico.', 'Factura, número de inventario y puesta en funcionamiento.', conditional, ['amortizacion']),
    entry('residuos-clinicos', 'Recogida de residuos sanitarios especiales', 'premises', 'Gestión por operadores autorizados de residuos biosanitarios.', 'Conserva el justificante de retirada y su trazabilidad para el centro.', 'Contrato, factura y albarán del gestor.'),
    entry('licencia-sanitaria', 'Autorizaciones y controles del centro sanitario', 'taxes', 'Costes de autorizaciones, renovaciones o verificaciones del centro.', 'Diferencia tarifas de operación de costes que se integren en una inversión.', 'Factura o liquidación y certificado o inspección del centro.', conditional),
    entry('historias-clinicas', 'Software de historia clínica y agenda sanitaria', 'tools', 'Aplicaciones de gestión de pacientes, agenda y documentación clínica.', 'Atribuye a licencias del negocio y conserva contrato con su alcance.', 'Factura y contrato del proveedor.'),
    entry('calibracion-clinica', 'Calibración y mantenimiento de aparatos clínicos', 'external', 'Revisiones periódicas del instrumental para uso profesional.', 'Acredita el equipo atendido, la revisión y su fecha.', 'Factura y parte de calibración o mantenimiento.'),
    entry('lavanderia-clinica', 'Lavandería y textiles clínicos', 'premises', 'Limpieza de sábanas, batas o textiles de uso en el centro.', 'Identifica el material profesional y separa prendas personales.', 'Factura y albarán de lavandería.'),
    entry('cadena-frio-clinica', 'Conservación y control de temperatura', 'premises', 'Controles y mantenimiento de la cadena de frío de material clínico.', 'Separa mantenimientos y sensores consumibles de inversiones duraderas.', 'Factura y registros de temperatura o mantenimiento.', conditional),
  ],
  comercio: [
    entry('mercaderias', 'Mercancías para reventa', 'purchases', 'Adquisición de productos que se venden sin transformarlos.', 'Separa compras, descuentos y devoluciones. Ajusta las existencias al cierre.', 'Factura, albarán y recuento de inventario.'),
    entry('embalaje', 'Embalaje y etiquetado de productos', 'purchases', 'Cajas, sobres, bolsas de venta y etiquetas que se emplean en pedidos.', 'Integra el material en el control de consumos e inventario, cuando proceda.', 'Facturas, albaranes y compras por lote.'),
    entry('mercado-online', 'Tarifas de marketplace o plataforma de ventas', 'commercial', 'Cuotas e importes liquidados por plataformas que publican o procesan pedidos.', 'Distingue la comisión de venta de posibles cuotas de publicidad o cobro ya registradas.', 'Informe de liquidación, factura y ventas relacionadas.'),
    entry('almacenaje', 'Almacenaje y preparación de pedidos', 'purchases', 'Espacio y operaciones de un tercero para conservar y preparar mercancías.', 'Identifica la mercancía almacenada y el periodo del servicio.', 'Contrato, factura y albaranes.'),
    entry('ferreteria-tienda', 'Reparación de instalaciones comerciales', 'premises', 'Mantenimiento del escaparate, persianas, rótulos existentes o equipos de la tienda.', 'Separa reformas que constituyan mejoras amortizables.', 'Factura con piezas y mano de obra, y parte de la incidencia.', conditional),
    entry('expositores', 'Expositores y mobiliario comercial duradero', 'assets', 'Inversión en vitrinas, mostradores y estanterías de exposición o venta.', 'Registra el equipo como activo cuando corresponda. Separa alquileres de equipamiento.', 'Factura, alta de activo y fecha de entrada en servicio.', conditional, ['amortizacion']),
    entry('aduana', 'Aranceles y servicios de importación', 'purchases', 'Costes aduaneros y servicios vinculados a mercancías importadas.', 'Revisa su integración en el coste de las existencias y el tratamiento separado de las cuotas de IVA o IGIC.', 'Documento aduanero, liquidación y factura del agente.', review),
    entry('garantia', 'Reparaciones y sustituciones en garantía', 'purchases', 'Costes efectivos para atender incidencias de productos vendidos.', 'Diferencia los gastos realizados de provisiones y abonos del proveedor.', 'Informe de incidencia, factura y prueba de la garantía.', conditional),
    entry('higiene-tienda', 'Controles de higiene y seguridad comercial', 'external', 'Servicios periódicos de plagas o verificaciones exigidas al establecimiento.', 'Guarda el certificado y acota la cobertura al negocio.', 'Factura, contrato y certificado de actuación.'),
    entry('seguro-transporte', 'Seguro de transporte de mercancía', 'finance', 'Cobertura de las mercancías durante el trayecto de entrega o reposición.', 'Identifica los envíos cubiertos y si la prima ya está incluida en el transporte.', 'Póliza, factura y albaranes cubiertos.'),
  ],
  digital: [
    entry('infraestructura-proyecto', 'Infraestructura de desarrollo y despliegue', 'tools', 'Servidores y servicios de ejecución usados para desarrollar o entregar productos digitales.', 'Identifica proyectos y periodos en el consumo. Separa los servicios personales.', 'Factura y desglose de recursos por proyecto.'),
    entry('tipografias-assets', 'Licencias de contenido para proyectos', 'purchases', 'Recursos gráficos, audiovisuales o tipográficos utilizados en entregables.', 'Comprueba que la licencia permite el uso pactado y revisa el tratamiento de los derechos duraderos.', 'Factura, texto de licencia y referencia al proyecto.', conditional),
    entry('produccion-externa', 'Alquiler de estudio y material de producción', 'premises', 'Reserva de estudios, equipos y espacios necesarios para grabaciones contratadas.', 'Asigna la reserva al rodaje o encargo correspondiente.', 'Factura, reserva y plan de producción.'),
    entry('transcripcion', 'Transcripción, localización y subtitulado', 'external', 'Servicios necesarios para preparar versiones accesibles o multilingües de entregables.', 'Vincula la factura al proyecto y su pieza entregada.', 'Factura, encargo y entrega del proveedor.'),
    entry('control-calidad', 'Pruebas externas de producto digital', 'external', 'Contratos de accesibilidad, pruebas de compatibilidad u otras verificaciones del producto.', 'Identifica la aplicación o entrega y el alcance efectivamente probado.', 'Factura e informe de revisión.'),
    entry('repositorios', 'Repositorios de código y automatización de proyectos', 'tools', 'Herramientas para distribuir, versionar y construir código del negocio.', 'Prueba el uso con cuentas y repositorios profesionales.', 'Factura de licencias y registro de equipos autorizados.'),
    entry('registro-marca', 'Registro de marca o derechos de explotación', 'assets', 'Costes relativos a marcas y derechos que se usan en la actividad.', 'Comprueba duración, naturaleza del derecho y registro contable antes de deducirlo de una vez.', 'Factura, expediente y resolución de registro.', review, ['amortizacion']),
    entry('material-rodaje', 'Material consumible de producción', 'purchases', 'Fungibles empleados en rodajes, fotografía o producción creativa.', 'Conserva la asignación al proyecto. El material reutilizable duradero puede ser inmovilizado.', 'Factura y plan de producción.', conditional),
    entry('investigacion-usuario', 'Investigación de usuarios del producto', 'external', 'Contratos para entrevistas, pruebas de concepto y estudios de experiencia.', 'Identifica objetivo, proyecto y entregable del estudio.', 'Factura y memoria de las pruebas.'),
  ],
  hosteleria: [
    entry('alimentos-servicio', 'Ingredientes y bebidas de la carta', 'purchases', 'Aprovisionamientos para preparar o servir productos del establecimiento.', 'Controla consumos, mermas y existencias de cierre. Distingue consumos particulares.', 'Facturas, albaranes y control de inventario.'),
    entry('textiles-hosteleria', 'Lavandería de mantelería y lencería', 'external', 'Limpieza profesional de mantelería, toallas o textiles del establecimiento.', 'Acredita el lugar y la prestación efectiva.', 'Factura y albaranes de lavandería.'),
    entry('haccp', 'Análisis y controles de seguridad alimentaria', 'external', 'Analíticas, control de plagas y revisiones para la producción alimentaria.', 'Conserva los informes del control y su relación con el local.', 'Factura y certificado o informe.'),
    entry('reparto-plataforma', 'Comisiones de plataformas de reparto', 'commercial', 'Servicios de reparto y comercialización de pedidos.', 'Concilia pedidos, factura de comisión y liquidación del ingreso.', 'Informe de pedidos, factura y liquidación.'),
    entry('menaje', 'Reposición de menaje y utensilios', 'purchases', 'Piezas de vajilla, utensilios y pequeño material de servicio.', 'Separa los consumos de las instalaciones y equipos duraderos.', 'Factura con relación de piezas.', conditional),
    entry('cocina-maquinaria', 'Amortización de maquinaria y frigoríficos', 'assets', 'Equipos duraderos de cocina, frío, mantención y servicio.', 'Registra los activos desde su puesta en funcionamiento y verifica su vida útil.', 'Factura, alta de activo e inventario.', conditional, ['amortizacion']),
    entry('recogida-aceite', 'Recogida de aceite usado y subproductos', 'premises', 'Retirada de residuos específicos de cocina por un gestor.', 'Conserva la trazabilidad del residuo generado en la actividad.', 'Factura y parte de retirada.'),
    entry('reservas-servicio', 'Servicios de reservas y gestión de mesas', 'tools', 'Sistemas para coordinar reservas y optimizar el servicio del establecimiento.', 'Identifica contrato, establecimiento y periodo que se factura.', 'Factura, contrato y cuenta profesional.'),
  ],
  educacion: [
    entry('plataforma-aula', 'Plataforma de formación y aulas virtuales', 'tools', 'Planes de aulas virtuales y seguimiento de sesiones contratadas por alumnos o empresas.', 'Vincula las licencias a los cursos impartidos y su periodo.', 'Factura, contrato y cursos en los que se usa.'),
    entry('material-aula', 'Material fungible para clases y talleres', 'purchases', 'Materiales consumidos por profesores o alumnos durante actividades formativas.', 'Justifica la cantidad y el tipo de curso. Los activos duraderos requieren revisión separada.', 'Factura y programa de las sesiones.'),
    entry('acceso-recursos-docentes', 'Licencias de recursos para distribuir a alumnos', 'purchases', 'Licencias de contenidos y material docente utilizados como parte de un curso.', 'Confirma que los derechos de uso permiten entregar el material al alumnado.', 'Factura, política de licencia y temario.'),
    entry('sala-formacion', 'Alquiler puntual de aulas y espacios docentes', 'premises', 'Reserva por horas o jornadas de aulas para cursos y talleres.', 'Relaciona la reserva con el curso y separa el alquiler permanente.', 'Factura, reserva, calendario y curso.'),
    entry('docentes-invitados', 'Honorarios de docentes invitados', 'external', 'Pagos a profesionales que imparten un módulo o sesión contratada.', 'Confirma factura, servicio y retención cuando proceda.', 'Contrato, factura y sesión impartida.'),
    entry('equipos-docencia', 'Amortización de equipamiento docente', 'assets', 'Pizarras, proyectores y equipos usados de forma estable en la formación.', 'Registra los activos afectados y documenta su fecha de puesta en uso.', 'Factura e inventario de activos.', conditional, ['amortizacion']),
    entry('material-accesible', 'Adaptación accesible de materiales docentes', 'external', 'Servicio de adaptación de actividades, manuales o presentaciones para el alumnado.', 'Relaciona la factura con el curso y el entregable adaptado.', 'Encargo, factura y entrega.'),
  ],
  industria: [
    entry('materias-primas', 'Materias primas y componentes de producción', 'purchases', 'Materiales destinados a fabricar o ejecutar trabajos para clientes.', 'Acredita consumo, existencias de cierre y el proyecto en producciones individualizadas.', 'Factura, albarán y control de consumos.'),
    entry('herramienta-consumible', 'Herramientas y consumibles de taller', 'purchases', 'Elementos consumidos en montaje, reparación y producción.', 'Distingue herramienta de consumo de equipos duraderos que deban activarse.', 'Factura, albarán y partes de trabajo.', conditional),
    entry('equipo-taller', 'Amortización de maquinaria de taller', 'assets', 'Equipos utilizados de forma estable para producir o prestar servicios.', 'Comprueba la fecha de puesta en uso y el régimen de amortización.', 'Factura, ficha de activo y puesta en marcha.', conditional, ['amortizacion']),
    entry('ensayos-industriales', 'Ensayos de materiales y certificaciones técnicas', 'external', 'Pruebas externas para controlar la calidad o seguridad de instalaciones y productos.', 'Identifica el material, equipo u obra a que se refiere el ensayo.', 'Factura y certificado o informe técnico.'),
    entry('planos-modelado', 'Planos, mediciones y licencias técnicas', 'tools', 'Costes de diseño, medición o modelado necesarios en la obra o encargo.', 'Diferencia el servicio concreto de la compra de un software duradero o activo.', 'Factura, proyecto y entregable.', conditional),
    entry('retirada-escombros', 'Retirada de escombros y residuos de obras', 'external', 'Alquiler de contenedores y gestión de residuos de los trabajos contratados.', 'Relaciona el servicio con la obra y conserva justificante de retirada.', 'Factura y documento de gestión de residuos.'),
    entry('alquiler-maquinaria-obra', 'Alquiler de maquinaria y medios auxiliares', 'purchases', 'Alquiler temporal de elevadores, andamios o equipos necesarios en obras.', 'Acredita destino, periodo y contrato de obra. No dupliques el asiento del alquiler genérico.', 'Factura, albarán y parte del trabajo.'),
    entry('permisos-obra', 'Permisos y ocupaciones derivados de un encargo', 'taxes', 'Costes propios de autorizaciones de obra o uso temporal de vía pública.', 'Comprueba quién es el obligado y si el coste se incluye en el activo o la obra.', 'Liquidación, permiso y referencia del encargo.', conditional),
  ],
  transporte: [
    entry('autorizaciones-transporte', 'Licencias y autorizaciones de transporte', 'taxes', 'Costes del ejercicio autorizado de rutas o servicios de transporte.', 'Distingue renovaciones corrientes de derechos de adquisición duradera.', 'Liquidación, recibo y autorización.', conditional),
    entry('gestion-flota', 'Software de rutas y gestión de flota', 'tools', 'Servicios que organizan rutas, tiempos y asignación de vehículos.', 'Identifica los vehículos y rutas de explotación que cubre el contrato.', 'Factura y resumen de cuenta y cobertura.'),
    entry('peajes-flota', 'Peajes de rutas profesionales', 'travel', 'Gastos de paso en las rutas de transporte contratadas.', 'Acredita la ruta y evita mezclar trayectos ajenos a la actividad.', 'Liquidación, factura y parte de ruta.', conditional),
    entry('revision-flota', 'Revisión técnica y mantenimiento de la flota', 'external', 'Controles, mantenimiento y reparación del material de transporte.', 'Acredita qué vehículo está afecto y diferencia mejoras de mantenimientos periódicos.', 'Factura, matrícula y parte de revisión.', conditional),
    entry('seguro-carga', 'Pólizas de responsabilidad por transporte', 'finance', 'Cobertura específica por deterioros, pérdidas o daños durante servicios de transporte.', 'Relaciona la cobertura con los vehículos y mercancías de explotación.', 'Póliza y recibos de prima.'),
  ],
};

function normalized(value) {
  return String(typeof value === 'string' || typeof value === 'number' ? value : '')
    .slice(0, 1000).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

function classify(text) {
  if (/\b(farmacia|farmaceutic\w*)\b/.test(text)) return 'farmacia';
  if (/\b(salud|sanitari\w*|medic\w*|clinica|dent\w*|odont\w*|psicolog\w*|fisioterap\w*|veterin\w*)\b/.test(text)) return 'salud';
  if (/\b(academi\w*|ensenanz\w*|educaci\w*|docen\w*|formacion|clases particulares)\b/.test(text)) return 'educacion';
  if (/\b(gestori\w*|gestion administrativa|gestion documental|gestion de tramites|gestion de expedientes|extranjeria|tramites?|consultor\w*|asesor\w*|abogad\w*|actividades juridicas|contabil\w*|administrativ\w*|asesoramiento)\b/.test(text)) return 'gestion';
  if (/\b(restaur\w*|hosteler\w*|cafeter\w*|hotel\w*|cater\w*|alojamientos turisticos)\b/.test(text)) return 'hosteleria';
  if (/\b(transporte|transportista|taxi|mensajeria|logistica|reparto)\b/.test(text)) return 'transporte';
  if (/\b(comercio|comercializacion|tienda|venta (?:de|al)|marketplace|e-commerce|ecommerce|minorista|mayorista)\b/.test(text)) return 'comercio';
  if (/\b(informat\w*|digit\w*|software|dise[nñ]\w*|fotograf\w*|audiovisual\w*|programa\w*|marketing|creacion de contenido)\b/.test(text)) return 'digital';
  if (/\b(fabri\w*|instalac\w*|construc\w*|obras?|electricist\w*|reparac\w*|carpinter\w*|industrial\w*|taller)\b/.test(text)) return 'industria';
  return 'general';
}

const SECTOR_LABELS = {
  farmacia: 'Farmacia y comercio de productos sanitarios',
  salud: 'Servicios sanitarios o asistenciales',
  gestion: 'Gestión, trámites y servicios profesionales',
  hosteleria: 'Hostelería y restauración',
  educacion: 'Enseñanza y formación',
  transporte: 'Transporte y reparto',
  comercio: 'Comercio y venta',
  digital: 'Servicios digitales y creativos',
  industria: 'Obras, instalaciones y producción',
  general: 'Gastos comunes de la actividad',
};

function sourceList(ids) {
  return [...new Set(ids)].filter(id => SOURCES[id]).map(id => ({ id, ...SOURCES[id] }));
}

function reviewGuide(reason, sourceIds, notes = []) {
  return { version: GUIDE_VERSION, status: 'review', reason, sector: '', entries: [], sources: sourceList(sourceIds), notes };
}

function indirectContext(value) {
  const data = typeof value === 'object' && value ? value : {};
  const kind = normalized(typeof value === 'string' ? value : data.kind ?? data.tax ?? data.type ?? data.impuesto);
  const regime = normalized(data.regime ?? data.regimen).replace(/[_-]+/g, ' ');
  const useScope = 'El impuesto indirecto se analiza aparte del gasto en IRPF o Sociedades.';
  if (kind === 'igic') {
    if (/^(repep|pequeno empresario(?: o profesional)?(?: igic)?)$/.test(regime)) {
      return { note: 'IGIC · En el REPEP no se deducen las cuotas vinculadas a las operaciones propias del régimen. El IGIC no recuperable puede integrar el coste del gasto o de la inversión, según proceda y sin duplicarlo.', sources: ['igic', 'repep'] };
    }
    if (/^(minorista|comerciante minorista(?: igic)?|igic minorista)$/.test(regime)) {
      return { note: 'IGIC · Las compras destinadas en exclusiva al comercio minorista exento no generan derecho a deducir el IGIC. Separa las operaciones de otras actividades y verifica el IGIC no recuperable como parte del coste.', sources: ['igic', 'minorista'] };
    }
    if (regime === 'exenta limitada' || data.deductionRight === 'sin_derecho') {
      return { note: 'IGIC · La ficha indica que esta actividad no genera derecho a deducción. En las compras afectas, revisa el impuesto no recuperable como parte del coste del gasto o de la inversión. Separa las compras comunes y las de otras actividades.', sources: ['igic'] };
    }
    return { note: `${useScope} Para el IGIC, confirma el régimen, la afectación, la documentación y si las operaciones dan derecho a deducir.`, sources: ['igic'] };
  }
  if (kind === 'iva') {
    if (/^(recargo(?: de)? equivalencia(?: iva)?|iva recargo equivalencia)$/.test(regime)) {
      return { note: 'IVA · Las cuotas de compras vinculadas al comercio en recargo de equivalencia no se deducen como IVA soportado. Revisa el IVA y el recargo no recuperable como parte del coste de la compra o de la inversión.', sources: ['iva', 'ivaEquivalencia'] };
    }
    if (regime === 'exenta limitada' || data.deductionRight === 'sin_derecho') {
      return { note: 'IVA · La ficha indica que esta actividad no genera derecho a deducción. Revisa las cuotas no recuperables como parte del coste del gasto o de la inversión. Separa las compras comunes y las de otras actividades.', sources: ['iva', 'ivaExenciones'] };
    }
    return { note: `${useScope} Para el IVA, confirma afectación, factura, derecho a deducción y, cuando proceda, prorrata o régimen especial. En operaciones exentas sin derecho a deducción, revisa el tratamiento de la cuota no recuperable como coste.`, sources: ['iva', 'ivaExenciones'] };
  }
  return { note: `${useScope} Antes de deducir cuotas debe identificarse el impuesto y el régimen aplicable a la operación.`, sources: ['iva', 'igic'] };
}

const INVESTMENT_ACTIVITY_PATTERN = /\b(trading|trader|prop[\s-]*firm\w*|cuentas? fondeadas?|fondeo|forex|inversion(?:es)? (?:en (?:bolsa|cripto\w*|valores)|por cuenta propia)|operativa (?:bursatil|financiera|con derivados)|(?:compraventa|operaciones) (?:de|con) (?:valores|acciones|derivados|cripto\w*)|gestion (?:del )?patrimonio propio|cfds?|criptomonedas)\b/u;

export function buildExpenseGuide(profile = {}) {
  const activities = Array.isArray(profile.activities) ? profile.activities.slice(0, 20) : [];
  const names = activities.map(activity => normalized(activity?.name ?? activity?.description)).filter(Boolean);
  const hint = normalized(profile.activityHint);
  const activeLabels = names.length ? names : [hint].filter(Boolean);
  const description = [...activeLabels, hint, ...activities.map(activity => normalized(activity?.type))].join(' ').trim();
  if (!activeLabels.length) {
    return reviewGuide('Falta una actividad económica descrita en la ficha. El asesor puede completarla o adjuntar una guía manual.', ['irpf', 'is']);
  }
  if (INVESTMENT_ACTIVITY_PATTERN.test(description)) {
    return reviewGuide(
      'La actividad vinculada a trading o inversión necesita confirmar el origen de las rentas y el tipo de operativa antes de preparar una guía individual.',
      ['irpf', 'patrimonio', 'is'],
      [
        'La operativa por cuenta propia, una cuenta financiada por terceros y los servicios prestados a terceros pueden tener tratamientos distintos. Las comisiones inherentes a una compra o venta pueden afectar al cálculo de esa operación cuando corresponda.',
        'Para una cuenta financiada, revisa el contrato, las liquidaciones y las facturas de evaluación, reinicio, extensión o activación. La denominación de la tarifa no determina su deducibilidad.',
      ],
    );
  }
  if (/\b(arrendamiento|alquiler)(?: de)? (?:inmuebles|viviendas|pisos|locales)\b|\btenencia de bienes\b/.test(description)) {
    return reviewGuide('El arrendamiento o la tenencia patrimonial exige distinguir rendimientos de capital y rendimientos de actividad antes de preparar la guía.', ['irpf', 'is']);
  }
  const directTax = normalized(profile.taxType);
  if (!['irpf', 'is'].includes(directTax)) {
    return reviewGuide('Falta confirmar si la actividad tributa por IRPF o Impuesto sobre Sociedades.', ['irpf', 'is']);
  }
  const method = normalized(profile.calculationMethod).replace(/[_-]+/g, ' ');
  if (directTax === 'irpf' && /objetiva|modulos|\beo\b/.test(method)) {
    return reviewGuide('La estimación objetiva determina el rendimiento por módulos. Las reglas sobre gastos, amortizaciones y reducciones dependen de la actividad y del ejercicio.', ['irpf', 'modulos']);
  }
  if (directTax === 'irpf' && !/\b(?:directa|ed|eds|edn)\b/.test(method)) {
    return reviewGuide('Falta confirmar el método de cálculo del IRPF de la actividad para personalizar los gastos.', ['irpf', 'directa', 'modulos']);
  }
  const territory = normalized(profile.taxTerritory ?? profile.territory).replace(/[_-]+/g, ' ');
  if (/foral|navarra|pais vasco|bizkaia|gipuzkoa|alava/.test(territory)) {
    return reviewGuide('El encuadramiento foral requiere una guía con la normativa territorial aplicable.', ['irpf', 'is']);
  }
  if (/^(ue|no ue|extranjero)$/.test(territory)) {
    return reviewGuide('La actividad está encuadrada fuera del territorio español. El asesor debe confirmar la residencia fiscal, las obligaciones aplicables y el tratamiento de los gastos.', ['irpf', 'is']);
  }

  const sectors = [...new Set(activeLabels.map(classify))];
  const specific = sectors.flatMap(sector => sector === 'farmacia'
    ? [...SECTOR_ENTRIES.comercio, ...SECTOR_ENTRIES.salud.filter(item =>
      ['calibracion-clinica', 'residuos-clinicos', 'cadena-frio-clinica', 'licencia-sanitaria'].includes(item.id))]
    : SECTOR_ENTRIES[sector] ?? []);
  const applicable = new Set(directTax === 'irpf' ? ['irpf', 'directa'] : ['is']);
  const indirect = indirectContext(profile.indirectTax);
  const directSpecific = directTax === 'irpf' ? IRPF_ONLY : [];
  const distinct = new Map([...specific, ...directSpecific, ...COMMON].map(item => [item.id, item]));
  const flagged = ['atencion-clientes', 'vehiculos'];
  const prioritized = [...distinct.values()].filter(item => !flagged.includes(item.id)).slice(0, 50 - flagged.length);
  prioritized.push(...flagged.map(id => distinct.get(id)));
  const entries = prioritized.map(item => {
    const sourceIds = item.sourceIds.filter(id => id !== 'afectacion' || directTax === 'irpf')
      .filter(id => id !== 'iva' || indirect.sources.includes('iva'));
    if (item.id === 'vehiculos' && indirect.sources.includes('igic')) sourceIds.push('igic');
    if (item.id === 'tasa-tramite' && indirect.sources.includes('iva')) sourceIds.push('suplidos');
    return { ...item, sourceIds: [...new Set([...applicable, ...sourceIds])] };
  });
  return {
    version: GUIDE_VERSION,
    status: 'ready',
    sector: sectors.map(sector => SECTOR_LABELS[sector]).join(' · '),
    entries,
    sources: sourceList([...applicable, ...indirect.sources, ...entries.flatMap(item => item.sourceIds)]),
    notes: [
      'Comprueba para cada gasto la relación con la actividad, la imputación al periodo, el registro contable o en los libros y el justificante. Factura y pago, por sí solos, no acreditan el destino profesional.',
      'Las inversiones se tratan conforme a las reglas de activación y amortización. Separa los importes de uso personal y revisa los casos marcados antes de contabilizar.',
      indirect.note,
    ],
  };
}
