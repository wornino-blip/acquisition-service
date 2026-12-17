const mongoose = require('mongoose');

// Esquema de las medidas obtenidas de KUNNA (subdocumento)
const measurementSchema = new mongoose.Schema({

    timestamp: {
        type: Date,
        required: true
    },

    consumption: {
        type: Number,
        required: true
    }

}, {
    // No necesitamos un _id para cada medida: forman parte de la muestra
    _id: false
});

// Muestra preparada para la predicción: vector de 7 features SIN normalizar
// (la normalización es responsabilidad de prediction-service)
const sampleSchema = new mongoose.Schema({

    // Información sobre el origen de los datos
    source: {
        type: String,
        default: 'KUNNA',
        required: true
    },

    deviceId: {
        type: String,
        required: true
    },

    magnitude: {
        type: String,
        required: true
    },

    metric: {
        type: String,
        required: true
    },

    // Intervalo temporal solicitado a KUNNA
    timeStart: {
        type: Date,
        required: true
    },

    timeEnd: {
        type: Date,
        required: true
    },

    // Fecha para la que se quiere realizar la predicción
    predictionDate: {
        type: Date,
        required: true
    },

    // Medidas utilizadas para generar las features
    measurements: {
        type: [measurementSchema],
        required: true,
        validate: {
            validator: values => values.length === 3,
            message: 'Expected three measurements'
        }
    },

    // [consumo_t, consumo_t-1, consumo_t-2, hora, dia_semana, mes, dia_mes]
    features: {
        type: [Number],
        required: true,
        validate: {
            validator: values =>
                values.length === 7 &&
                values.every(Number.isFinite),
            message: 'Expected seven finite numeric features'
        }
    },

    featureCount: {
        type: Number,
        required: true,
        enum: [7]
    }

}, {
    // Añade createdAt y updatedAt automáticamente
    timestamps: true,
    // El contrato llama a esta colección "prepared_samples"
    collection: 'prepared_samples'
});

module.exports = mongoose.model('Sample', sampleSchema);