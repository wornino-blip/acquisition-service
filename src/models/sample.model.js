const mongoose = require('mongoose');

// Muestra preparada: el vector de 7 features SIN normalizar
// (la normalización es responsabilidad de prediction-service)
const sampleSchema = new mongoose.Schema(
    {
        // [consumo_t, consumo_t-1, consumo_t-2, hora, dia_semana, mes, dia_mes]
        features: {
            type: [Number],
            required: true,
            validate: {
                validator: v => v.length === 7,
                message: 'features debe tener 7 valores'
            }
        },

        featureCount: {
            type: Number,
            required: true
        },

        // De dónde salen los datos
        source: {
            type: String,
            default: 'kunna'
        }
    },
    {
        // Añade createdAt y updatedAt automáticamente
        timestamps: true
    }
);

// El contrato llama a esta colección "prepared_samples"
module.exports = mongoose.model(
    'Sample',
    sampleSchema,
    'prepared_samples'
);