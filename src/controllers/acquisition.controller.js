const kunnaService = require(
    '../services/kunna.service'
);

const sampleService = require(
    '../services/sample.service'
);

function health(req, res) {

    res.status(200).json({
        status: 'ok',
        service: 'acquisition-service'
    });
}

// Código de error del servicio -> código HTTP (contrato)
const HTTP_POR_CODIGO = {
    NOT_IMPLEMENTED: 501,
    KUNNA_BAD_RESPONSE: 502,  // la API externa responde mal
    KUNNA_TIMEOUT: 504        // la API externa no responde a tiempo
};

async function createSample(req, res) {

    try {

        // Adquirir y preparar la muestra (features + metadatos)
        const sampleData = await kunnaService.acquireSample();

        // Almacenar la muestra
        const sample = await sampleService.saveSample(sampleData);

        // Construir la respuesta según el contrato
        res.status(201).json({
            dataId: sample._id.toString(),
            features: sample.features,
            featureCount: sample.featureCount,
            createdAt: sample.createdAt.toISOString()
        });

    } catch (error) {

        const status = HTTP_POR_CODIGO[error.code];

        if (status) {
            console.warn(`${status}: ${error.message}`);
            return res.status(status).json({
                message: error.message
            });
        }

        // Error al procesar o guardar en MongoDB
        console.error(error);

        res.status(500).json({
            message: 'Internal server error'
        });
    }
}

module.exports = {
    health,
    createSample
};