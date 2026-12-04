require("dotenv").config();

const app = require('./src/app');
const { connectDB } = require('./src/db');

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
    console.log(`Servidor en http://localhost:${PORT}`);
});

// Conectar con MongoDB. Si falla, se reintenta cada 5 segundos
// (en Docker, Mongo puede tardar un poco más en arrancar).
async function conectarConReintentos() {
    while (true) {
        try {
            await connectDB();
            return;
        } catch (error) {
            console.error('MongoDB no disponible, reintentando en 5 s:', error.message);
            await new Promise(r => setTimeout(r, 5000));
        }
    }
}

conectarConReintentos();