import aiService from '../services/ai.service.js';

/**
 * Controller para manejar las consultas de chat sobre transcripciones
 */
class ChatController {
    /**
     * Maneja las consultas POST /api/v1/chat
     * @param {express.Request} req 
     * @param {express.Response} res 
     */
    async handleChatQuery(req, res) {
        try {
            const { sessionId, question } = req.body;

            // Validación de entrada
            if (!question || typeof question !== 'string' || question.trim().length === 0) {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: 'El campo "question" es requerido y debe ser un string no vacío'
                });
            }

            if (!sessionId || typeof sessionId !== 'string') {
                return res.status(400).json({
                    error: 'Bad Request',
                    message: 'El campo "sessionId" es requerido y debe ser un string válido'
                });
            }

            console.log(`[CHAT] Procesando consulta para sesión ${sessionId}`);
            console.log(`[CHAT] Pregunta: ${question}`);

            // Llamar al servicio de IA para obtener respuesta
            const aiResponse = await aiService.processQuestion(sessionId, question);

            // Responder al cliente
            res.json({
                response: aiResponse.response,
                sessionId: aiResponse.sessionId,
                model: aiResponse.model,
                tokensUsed: aiResponse.tokensUsed,
                timestamp: new Date().toISOString()
            });

            console.log(`[CHAT] Respuesta enviada exitosamente`);

        } catch (error) {
            console.error('[CHAT] Error procesando consulta:', error);

            // Manejo de errores específicos
            if (error.message.includes('no encontrada') || error.message.includes('not found')) {
                return res.status(404).json({
                    error: 'Not Found',
                    message: error.message
                });
            }

            if (error.message.includes('API key') || error.message.includes('credenciales')) {
                return res.status(401).json({
                    error: 'Unauthorized',
                    message: 'Error de autenticación con el servicio de IA'
                });
            }

            if (error.message.includes('rate limit') || error.message.includes('quota')) {
                return res.status(429).json({
                    error: 'Too Many Requests',
                    message: 'Se ha excedido el límite de consultas. Intente nuevamente más tarde'
                });
            }

            // Error genérico del servidor
            res.status(500).json({
                error: 'Internal Server Error',
                message: 'Error procesando la consulta. Por favor intente nuevamente'
            });
        }
    }
}

export default new ChatController();
