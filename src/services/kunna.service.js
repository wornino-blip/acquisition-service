// Configuración de KUNNA. El token va en el .env, nunca en el código.
const KUNNA_URL = process.env.KUNNA_URL || 'https://api.kunna.io/openapi/measurements/query/data';
const KUNNA_TOKEN = process.env.KUNNA_TOKEN || process.env.TOKEN;
const KUNNA_TIMEOUT_MS = Number(process.env.KUNNA_TIMEOUT_MS || 10000);

// Identificador del contador
const ALIAS = process.env.KUNNA_ALIAS || '6339566';

// Todas las fechas se calculan en hora de España
const TIME_ZONE = 'Europe/Madrid';

// Si son antes de esta hora se predice hoy; si no, mañana
const HORA_CORTE = 23;

// Crear un error con un código que el controlador traduce a código HTTP
function crearError(mensaje, code) {
    const error = new Error(mensaje);
    error.code = code;
    return error;
}

// ---------------------------------------------------------------------------
// Utilidades de fechas (en hora de Madrid, aunque el servidor esté en UTC)
// ---------------------------------------------------------------------------

// Partes de una fecha vista en Madrid
function partesMadrid(fecha) {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        hourCycle: 'h23',
        weekday: 'short'
    }).formatToParts(fecha);

    const valor = tipo => partes.find(p => p.type === tipo).value;

    // Lunes = 0 ... Domingo = 6 (criterio de Pandas, no el de JavaScript)
    const dias = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    return {
        anyo: Number(valor('year')),
        mes: Number(valor('month')),          // 1-12 (como Pandas)
        dia: Number(valor('day')),            // 1-31
        hora: Number(valor('hour')),          // 0-23
        diaSemana: dias.indexOf(valor('weekday'))
    };
}

// "YYYY-MM-DD" del día que es en Madrid
function fechaTexto(fecha) {
    const p = partesMadrid(fecha);
    return `${p.anyo}-${String(p.mes).padStart(2, '0')}-${String(p.dia).padStart(2, '0')}`;
}

// Instante en el que empieza (00:00) un día en Madrid
function medianocheMadrid(anyo, mes, dia) {
    // Date.UTC normaliza días fuera de rango (p. ej. 32 de enero -> 1 de febrero)
    const aproximado = new Date(Date.UTC(anyo, mes - 1, dia));
    const p = partesMadrid(aproximado);
    const desfase = Date.UTC(p.anyo, p.mes - 1, p.dia, p.hora) - aproximado.getTime();
    return new Date(aproximado.getTime() - desfase);
}

// Sumar días a un día de Madrid (para el calendario, no para horas)
function sumarDias(fecha, dias) {
    const p = partesMadrid(fecha);
    return medianocheMadrid(p.anyo, p.mes, p.dia + dias);
}

// ---------------------------------------------------------------------------
// Rango de fechas: antes de las 23:00 se predice hoy; después, mañana
// ---------------------------------------------------------------------------
function getTimeRange(ahora = new Date()) {

    const p = partesMadrid(ahora);

    // Día que vamos a predecir, a las 00:00 de Madrid
    const predictionDate = p.hora < HORA_CORTE
        ? medianocheMadrid(p.anyo, p.mes, p.dia)
        : medianocheMadrid(p.anyo, p.mes, p.dia + 1);

    // Pedimos una semana de margen y luego nos quedamos con los 3 días anteriores
    return {
        timeStart: sumarDias(predictionDate, -7),
        timeEnd: predictionDate,
        predictionDate
    };
}

// ---------------------------------------------------------------------------
// TODO 1: Obtener los datos desde KUNNA
// ---------------------------------------------------------------------------
async function fetchKunna(timeStart, timeEnd) {

    if (!KUNNA_TOKEN) {
        throw crearError('Falta KUNNA_TOKEN en el .env', 'NOT_IMPLEMENTED');
    }

    const headers = {
        'Content-Type': 'application/json',
        'x-token-open-api': KUNNA_TOKEN
    };

    const body = {
        time_range: {
            start: timeStart.toISOString(),
            end: timeEnd.toISOString()
        },
        filters: [
            { field: 'magnitude', values: ['electricityfacility'] },
            { field: 'device_id', values: [ALIAS] }
        ],
        options: {
            limit: 4000
        }
    };

    let response;

    try {
        response = await fetch(KUNNA_URL, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(body),
            // Si KUNNA no responde a tiempo, se cancela la petición
            signal: AbortSignal.timeout(KUNNA_TIMEOUT_MS)
        });
    } catch (error) {
        if (error.name === 'TimeoutError') {
            throw crearError('KUNNA no responde a tiempo', 'KUNNA_TIMEOUT');
        }
        // Aquí cae también el error de certificado (ver README / PDF de conexión)
        const causa = error.cause ? ` (${error.cause.code || error.cause.message})` : '';
        throw crearError(`No se pudo conectar con KUNNA: ${error.message}${causa}`, 'KUNNA_BAD_RESPONSE');
    }

    if (!response.ok) {
        throw crearError(`KUNNA_BAD_STATUS:${response.status}`, 'KUNNA_BAD_RESPONSE');
    }

    try {
        return await response.json();
    } catch {
        throw crearError('KUNNA devolvió una respuesta que no es JSON', 'KUNNA_BAD_RESPONSE');
    }
}

// ---------------------------------------------------------------------------
// TODO 2: Procesar los datos recibidos
// Devuelve [{ date: "2026-11-25", consumption: 648.625 }, ...] del más reciente al más antiguo
// ---------------------------------------------------------------------------
function processMeasurements(data, predictionDate) {

    // Extraer los registros de la respuesta
    const records = data?.data?.records;

    if (!Array.isArray(records)) {
        throw crearError('KUNNA_INVALID_RESULT', 'KUNNA_BAD_RESPONSE');
    }

    // Transformar los registros (solo días anteriores al que se predice)
    const diaObjetivo = fechaTexto(predictionDate);

    const registros = records
        .map(r => ({
            date: fechaTexto(new Date(r.timestamp)),
            timestamp: r.timestamp,
            consumption: Number(r.value),
            magnitude: r.magnitude,
            metric: r.metric
        }))
        .filter(m =>
            /^\d{4}-\d{2}-\d{2}$/.test(m.date) &&
            Number.isFinite(m.consumption) &&
            m.date < diaObjetivo
        );

    // Agrupar por día: si KUNNA devuelve varias medidas de un mismo día
    // (por ejemplo, una por hora), se suman para obtener el consumo diario.
    const porDia = new Map();

    for (const m of registros) {
        const dia = porDia.get(m.date);
        if (dia) {
            dia.consumption += m.consumption;
            if (m.timestamp < dia.timestamp) dia.timestamp = m.timestamp;
        } else {
            porDia.set(m.date, { ...m });
        }
    }

    // Validar que tenemos los tres días necesarios: los 3 anteriores al día objetivo
    const measurements = [];

    for (let i = 1; i <= 3; i++) {
        const esperado = fechaTexto(sumarDias(predictionDate, -i));
        const dia = porDia.get(esperado);

        if (!dia) {
            const recibidos = [...porDia.keys()].sort().join(', ') || 'ninguno';
            throw crearError(
                `KUNNA no tiene el consumo del día ${esperado} (días recibidos: ${recibidos})`,
                'KUNNA_BAD_RESPONSE'
            );
        }

        measurements.push(dia);
    }

    // Del más reciente al más antiguo: [t, t-1, t-2]
    return measurements;
}
// ---------------------------------------------------------------------------
// TODO 3: Construir el vector de siete features
// [consumo_t, consumo_t-1, consumo_t-2, hora, dia_semana, mes, dia_mes]
// ---------------------------------------------------------------------------
function buildFeatures(measurements, predictionDate) {

    // Hora, día de la semana, mes y día del mes de la FECHA OBJETIVO
    const p = partesMadrid(predictionDate);

    return [
        measurements[0].consumption,   // consumo_t
        measurements[1].consumption,   // consumo_t-1
        measurements[2].consumption,   // consumo_t-2
        p.hora,                        // hora
        p.diaSemana,                   // dia_semana (lunes = 0)
        p.mes,                         // mes (1-12)
        p.dia                          // dia_mes
    ];
}

// Adquirir y preparar una muestra completa (lo que se guarda en prepared_samples)
async function acquireSample() {

    // Rango de fechas a pedir
    const timeRange = getTimeRange();

    // TODO 1: Obtener los datos desde KUNNA.
    const data = await fetchKunna(timeRange.timeStart, timeRange.timeEnd);

    // TODO 2: Procesar los datos recibidos.
    const measurements = processMeasurements(data, timeRange.predictionDate);

    // TODO 3: Construir el vector de siete features.
    const features = buildFeatures(measurements, timeRange.predictionDate);

    console.log('Fecha objetivo:', fechaTexto(timeRange.predictionDate));
    console.log('Medidas:', measurements);
    console.log('Features:', features);

    // TODO 4: Devolver la muestra completa (features + metadatos para trazabilidad)
    return {
        source: 'KUNNA',
        deviceId: ALIAS,
        magnitude: measurements[0].magnitude || 'electricityfacility',
        metric: measurements[0].metric || 'kWh',
        timeStart: timeRange.timeStart,
        timeEnd: timeRange.timeEnd,
        predictionDate: timeRange.predictionDate,
        measurements: measurements.map(m => ({
            timestamp: m.timestamp,
            consumption: m.consumption
        })),
        features,
        featureCount: features.length
    };
}

// Se mantiene por compatibilidad: devuelve solo el vector
async function getFeatures() {
    const sample = await acquireSample();
    return sample.features;
}

module.exports = {
    acquireSample,
    getFeatures,
    // Exportadas para poder probarlas por separado
    getTimeRange,
    processMeasurements,
    buildFeatures
};