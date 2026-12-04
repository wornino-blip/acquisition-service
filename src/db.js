const mongoose = require('mongoose');

// Conectar con MongoDB.
// La URI llega por variable de entorno; en Docker apunta al contenedor "mongo".
async function connectDB() {
    const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/acquisition';

    await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 5000
    });

    console.log('Conectado a MongoDB');
}

module.exports = {
    connectDB
};