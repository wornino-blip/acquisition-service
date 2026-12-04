const Sample = require('../models/sample.model');

async function saveSample(features) {

    // TODO 1: Almacenar la muestra en MongoDB.
    const sample = await Sample.create({
        features,
        featureCount: features.length
    });

    // TODO 2: Devolver el documento almacenado.
    return sample;
}

module.exports = {
    saveSample
};