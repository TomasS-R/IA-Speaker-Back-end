import { transcriptionSessions } from '../speech_transcript.js';

/**
 * Controller para manejar las peticiones de health check
 */
class HealthController {
    /**
     * Maneja las peticiones GET /health
     * @param {express.Request} req 
     * @param {express.Response} res 
     */
    handleHealthCheck(req, res) {
        try {
            res.json({ 
                status: 'OK', 
                service: 'Speech Transcription + Chat API',
                activeSessions: transcriptionSessions.size,
                timestamp: new Date().toISOString()
            });
        } catch (error) {
            console.error('[HEALTH] Error en health check:', error);
            res.status(500).json({
                status: 'ERROR',
                message: 'Error al verificar el estado del servicio',
                timestamp: new Date().toISOString()
            });
        }
    }
}

export default new HealthController();
