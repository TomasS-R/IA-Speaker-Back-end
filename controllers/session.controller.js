import { transcriptionSessions } from '../speech_transcript.js';

/**
 * Controller para manejar la gestión de sesiones
 */
class SessionController {
    /**
     * Obtiene información de la sesión activa actual
     * Por ahora retorna la única sesión existente (la más reciente)
     * GET /api/v1/session
     * @param {express.Request} req 
     * @param {express.Response} res 
     */
    async getCurrentSession(req, res) {
        try {
            console.log('[SESSION] Consultando sesión actual');
            
            // Si no hay sesiones, retornar 404
            if (transcriptionSessions.size === 0) {
                return res.status(404).json({
                    error: 'Not Found',
                    message: 'No hay sesiones disponibles. Conecte un cliente al WebSocket para crear una sesión automáticamente.'
                });
            }
            
            // Por ahora, como solo hay una sesión, buscar la más reciente
            // Convertir el Map a array y ordenar por startTime descendente
            const sessionsArray = Array.from(transcriptionSessions.entries())
                .map(([id, data]) => ({ sessionId: id, ...data }))
                .sort((a, b) => new Date(b.startTime) - new Date(a.startTime));
            
            // Obtener la sesión más reciente
            const currentSession = sessionsArray[0];
            
            console.log(`[SESSION] Sesión actual: ${currentSession.sessionId} (active: ${currentSession.active})`);
            
            // Retornar información completa de la sesión
            res.json({
                sessionId: currentSession.sessionId,
                active: currentSession.active,
                startTime: currentSession.startTime,
                endTime: currentSession.endTime || null,
                transcriptionSegments: currentSession.transcriptionText.length,
                transcription: currentSession.transcriptionText, // Incluir transcripción completa
                createdAutomatically: currentSession.createdAutomatically || false,
                timestamp: new Date().toISOString()
            });
            
        } catch (error) {
            console.error('[SESSION] Error obteniendo sesión actual:', error);
            res.status(500).json({
                error: 'Internal Server Error',
                message: 'Error al obtener información de la sesión'
            });
        }
    }
}

export default new SessionController();
