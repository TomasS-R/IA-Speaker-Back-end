import { transcriptionSessions } from '../speech_transcript.js';
import aiService from '../services/ai.service.js';
import config from '../config/config.js';

/**
 * Controller para manejar la gestiรณn de sesiones
 */
class SessionController {
    /**
     * Obtiene información de la sesion activa actual
     * Por ahora retorna la única sesion existente (la más reciente)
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
            
            // Buscar la sesión más reciente que NO esté finalizada
            const sessionsArray = Array.from(transcriptionSessions.entries())
                .map(([id, data]) => ({ sessionId: id, ...data }))
                .filter(session => session.state !== 'finalized') // FILTRAR sesiones finalizadas
                .sort((a, b) => new Date(b.startTime) - new Date(a.startTime));
            
            // Si no hay sesiones activas/pausadas, retornar 404
            if (sessionsArray.length === 0) {
                return res.status(404).json({
                    error: 'Not Found',
                    message: 'No hay sesiones activas. Conecte un cliente al WebSocket para crear una nueva sesión.'
                });
            }
            
            // Obtener la sesión más reciente (activa o pausada)
            const currentSession = sessionsArray[0];
            
            console.log(`[SESSION] Sesión actual: ${currentSession.sessionId} (state: ${currentSession.state || 'active'})`);
            
            // Retornar información completa de la sesión
            res.json({
                sessionId: currentSession.sessionId,
                state: currentSession.state || (currentSession.active ? 'active' : 'inactive'),
                active: currentSession.active, // Mantener por compatibilidad
                startTime: currentSession.startTime,
                pauseTime: currentSession.pauseTime || null,
                resumeTime: currentSession.resumeTime || null,
                endTime: currentSession.endTime || null,
                transcriptionSegments: currentSession.transcriptionText.length,
                transcription: currentSession.transcriptionText, // Incluir transcripciรณn completa
                createdAutomatically: currentSession.createdAutomatically || false,
                pauseCount: currentSession.pauseCount || 0,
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

    /**
     * Pausa una sesión activa
     * POST /api/v1/session/pause
     * @param {express.Request} req - Debe incluir { sessionId }
     * @param {express.Response} res 
     */
    async pauseSession(req, res) {
        try {
            const { sessionId } = req.body;

            if (!sessionId) {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: 'El campo sessionId es requerido'
                });
            }

            console.log(`[SESSION] Solicitando pausa para sesión: ${sessionId}`);

            if (!transcriptionSessions.has(sessionId)) {
                return res.status(404).json({
                    error: 'Not Found',
                    message: `Sesión ${sessionId} no encontrada`
                });
            }

            const session = transcriptionSessions.get(sessionId);

            // Validar que la sesión está activa
            if (session.state !== 'active' && !session.active) {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: `No se puede pausar una sesión en estado ${session.state || 'inactive'}`
                });
            }

            // Marcar sesión como pausada
            // La pausa real del WebSocket ocurre cuando el cliente se desconecta
            session.state = 'paused';
            session.active = false; // Mantener por compatibilidad
            session.pauseTime = new Date().toISOString();
            session.pauseCount = (session.pauseCount || 0) + 1;

            console.log(`[SESSION] Sesión ${sessionId} marcada como pausada (pausa #${session.pauseCount})`);

            res.json({
                success: true,
                sessionId,
                state: session.state,
                pauseCount: session.pauseCount,
                message: 'Sesión pausada. Desconecta el WebSocket para detener la transcripción.'
            });

        } catch (error) {
            console.error('[SESSION] Error pausando sesión:', error);
            res.status(500).json({
                error: 'Internal Server Error',
                message: 'Error al pausar la sesión'
            });
        }
    }

    /**
     * Reanuda una sesión pausada
     * POST /api/v1/session/resume
     * @param {express.Request} req - Debe incluir { sessionId }
     * @param {express.Response} res 
     */
    async resumeSession(req, res) {
        try {
            const { sessionId } = req.body;

            if (!sessionId) {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: 'El campo sessionId es requerido'
                });
            }

            console.log(`[SESSION] Solicitando reanudación para sesión: ${sessionId}`);

            if (!transcriptionSessions.has(sessionId)) {
                return res.status(404).json({
                    error: 'Not Found',
                    message: `Sesión ${sessionId} no encontrada`
                });
            }

            const session = transcriptionSessions.get(sessionId);

            // Validar que la sesión está pausada
            if (session.state !== 'paused') {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: `No se puede reanudar una sesión en estado ${session.state || 'unknown'}`
                });
            }

            // Preparar sesión para reanudación
            // Restaurar estado activo para permitir que el WebSocket reconecte
            session.state = 'active';
            session.active = true;
            session.resumeTime = new Date().toISOString();

            console.log(`[SESSION] Sesión ${sessionId} restaurada a estado activo, lista para reanudación`);

            res.json({
                success: true,
                sessionId,
                state: session.state,
                message: 'Reconecta al WebSocket con el mismo sessionId para reanudar',
                websocketUrl: `ws://localhost:${config.PORT}?sessionId=${sessionId}`,
                transcriptionSegments: session.transcriptionText.length
            });

        } catch (error) {
            console.error('[SESSION] Error reanudando sesión:', error);
            res.status(500).json({
                error: 'Internal Server Error',
                message: 'Error al reanudar la sesión'
            });
        }
    }

    /**
     * Finaliza definitivamente una sesión
     * POST /api/v1/session/finalize
     * @param {express.Request} req - Debe incluir { sessionId }
     * @param {express.Response} res 
     */
    async finalizeSession(req, res) {
        try {
            const { sessionId } = req.body;

            if (!sessionId) {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: 'El campo sessionId es requerido'
                });
            }

            console.log(`[SESSION] Finalizando sesión: ${sessionId}`);

            if (!transcriptionSessions.has(sessionId)) {
                return res.status(404).json({
                    error: 'Not Found',
                    message: `Sesión ${sessionId} no encontrada`
                });
            }

            const session = transcriptionSessions.get(sessionId);

            // Validar que la sesión no está ya finalizada
            if (session.state === 'finalized') {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: 'La sesión ya está finalizada'
                });
            }

            // Generar transcripción completa
            const fullTranscription = session.transcriptionText
                .map(t => `[${t.speaker}] ${t.text}`)
                .join('\n');

            // Generar resumen final si está habilitado y hay contenido
            let summary = null;
            if (config.enable_ai_summary && session.transcriptionText.length > 0) {
                try {
                    summary = await this.generateSummary(fullTranscription, false, sessionId);
                } catch (err) {
                    console.error('[SESSION] Error generando resumen:', err);
                    summary = { error: true, message: err.message };
                }
            }

            // Actualizar estado de la sesión
            session.state = 'finalized';
            session.active = false;
            session.endTime = new Date().toISOString();

            console.log(`[SESSION] Sesión ${sessionId} finalizada exitosamente`);

            // Limpiar historial de conversación del AI service
            try {
                aiService.clearConversationHistory(sessionId);
                console.log(`[SESSION] Historial de conversación limpiado para sesión ${sessionId}`);
            } catch (err) {
                console.error('[SESSION] Error limpiando historial:', err);
            }

            // Preparar respuesta antes de eliminar la sesión
            const response = {
                success: true,
                sessionId,
                state: session.state,
                transcription: session.transcriptionText,
                fullText: fullTranscription,
                summary,
                statistics: {
                    totalSegments: session.transcriptionText.length,
                    startTime: session.startTime,
                    endTime: session.endTime,
                    pauseCount: session.pauseCount || 0,
                    duration: SessionController.prototype.calculateDuration.call(this, session.startTime, session.endTime)
                }
            };

            // IMPORTANTE: Eliminar la sesión finalizada del Map para permitir crear nuevas sesiones
            transcriptionSessions.delete(sessionId);
            console.log(`[SESSION] Sesión ${sessionId} eliminada del almacenamiento. Nuevas sesiones podrán crearse.`);

            res.json(response);

        } catch (error) {
            console.error('[SESSION] Error finalizando sesión:', error);
            res.status(500).json({
                error: 'Internal Server Error',
                message: 'Error al finalizar la sesión'
            });
        }
    }

    /**
     * Genera un resumen de la transcripción usando IA
     * @param {string} fullTranscription - Texto completo de la transcripción
     * @param {boolean} isPartial - Si es un resumen parcial o final
     * @param {string} sessionId - ID de la sesión
     * @returns {Promise<object>} Resumen generado
     */
    async generateSummary(fullTranscription, isPartial = false, sessionId) {
        if (!config.enable_ai_summary) return null;
        // Aquí se puede integrar con un servicio de resumen AI
        // Por ahora retornamos un placeholder
        return {
            isPartial,
            sessionId,
            generated: new Date().toISOString(),
            summary: 'Resumen pendiente de implementar con servicio AI'
        };
    }

    /**
     * Calcula la duración entre dos timestamps
     * @param {string} startTime - Timestamp de inicio
     * @param {string} endTime - Timestamp de fin
     * @returns {string} Duración en formato legible
     */
    calculateDuration(startTime, endTime) {
        const start = new Date(startTime);
        const end = new Date(endTime);
        const durationMs = end - start;
        const seconds = Math.floor(durationMs / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);

        if (hours > 0) {
            return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
        } else if (minutes > 0) {
            return `${minutes}m ${seconds % 60}s`;
        } else {
            return `${seconds}s`;
        }
    }
}

export default new SessionController();
