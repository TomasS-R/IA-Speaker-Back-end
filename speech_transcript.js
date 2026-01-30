import express from 'express';
import http from 'http';
import WebSocket from 'ws';
import cors from 'cors';
import config from './config/config.js';
import apiRoutes from './routes/chat.routes.js';
import transcriptionController from './controllers/transcription.controller.js';

// Validación de clave
if (!config.azure_speech_key || config.azure_speech_key === 'tu_clave_aqui') {
    console.error('[ERROR] Configura AZURE_SPEECH_KEY en las variables de entorno');
    process.exit(1);
}

// Almacenamiento global de sesiones de transcripción
export const transcriptionSessions = new Map();

// SERVIDOR DE TRANSCRIPCIÓN
class TranscriptionServer {
    constructor(port) {
        // Crear servidor Express
        this.app = express();
        this.server = http.createServer(this.app);
        
        // Configurar middleware Express
        this.app.use(cors({
            origin: config.cors_origin,
            methods: ['GET', 'POST', 'OPTIONS'],
            allowedHeaders: ['Content-Type', 'Authorization']
        }));
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));
        
        // Montar rutas REST API (incluye /api/v1/chat y /health)
        this.app.use('/api/v1', apiRoutes);
        this.app.use('/', apiRoutes);
        
        // Crear WebSocket server sobre el mismo servidor HTTP
        this.wss = new WebSocket.Server({ server: this.server });
        
        // Iniciar servidor
        this.server.listen(port, () => {
            console.log(`[INFO] Servidor HTTP + WebSocket escuchando en http://localhost:${port}`);
            console.log(`[INFO] WebSocket endpoint: ws://localhost:${port}`);
            console.log(`[INFO] REST API endpoint: http://localhost:${port}/api/v1/chat`);
            console.log(`[INFO] Health check: http://localhost:${port}/health`);
        });
        
        this.setupServer();
    }

    setupServer() {
        // Delegar manejo de conexiones WebSocket al controller
        // Pasar también el request para acceder a la URL y extraer sessionId
        this.wss.on('connection', (ws, req) => transcriptionController.handleConnection(ws, req));
    }
}

new TranscriptionServer(config.PORT);

console.log('[INFO] Backend listo para recibir audio del browser');
