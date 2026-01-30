import express from 'express';
import chatController from '../controllers/chat.controller.js';
import healthController from '../controllers/health.controller.js';
import sessionController from '../controllers/session.controller.js';

const router = express.Router();

/**
 * GET /api/v1/session
 * Endpoint para obtener información de la sesión activa actual
 * Por ahora retorna la única sesión existente (activa o inactiva más reciente)
 * 
 * Response:
 * {
 *   "sessionId": "string",
 *   "active": boolean,
 *   "startTime": "string",
 *   "endTime": "string" | null,
 *   "transcriptionSegments": number,
 *   "transcription": [...],           // Array con segmentos de transcripción
 *   "timestamp": "string"
 * }
 */
router.get('/session', sessionController.getCurrentSession);

/**
 * POST /api/v1/session/pause
 * Endpoint para pausar una sesión activa sin finalizarla
 * 
 * Body:
 * {
 *   "sessionId": "string"  // ID de la sesión a pausar
 * }
 * 
 * Response:
 * {
 *   "success": boolean,
 *   "sessionId": "string",
 *   "state": "paused",
 *   "pauseCount": number,
 *   "message": "string"
 * }
 */
router.post('/session/pause', sessionController.pauseSession);

/**
 * POST /api/v1/session/resume
 * Endpoint para reanudar una sesión pausada
 * 
 * Body:
 * {
 *   "sessionId": "string"  // ID de la sesión a reanudar
 * }
 * 
 * Response:
 * {
 *   "success": boolean,
 *   "sessionId": "string",
 *   "state": "paused",
 *   "message": "string",
 *   "websocketUrl": "string",
 *   "transcriptionSegments": number
 * }
 */
router.post('/session/resume', sessionController.resumeSession);

/**
 * POST /api/v1/session/finalize
 * Endpoint para finalizar definitivamente una sesión
 * 
 * Body:
 * {
 *   "sessionId": "string"  // ID de la sesión a finalizar
 * }
 * 
 * Response:
 * {
 *   "success": boolean,
 *   "sessionId": "string",
 *   "state": "finalized",
 *   "transcription": [...],
 *   "fullText": "string",
 *   "summary": object | null,
 *   "statistics": {
 *     "totalSegments": number,
 *     "startTime": "string",
 *     "endTime": "string",
 *     "pauseCount": number,
 *     "duration": "string"
 *   }
 * }
 */
router.post('/session/finalize', sessionController.finalizeSession);

/**
 * POST /api/v1/chat
 * Endpoint para realizar consultas sobre la transcripción de la reunión actual
 * 
 * Body:
 * {
 *   "sessionId": "string",  // ID de la sesión de transcripción activa
 *   "question": "string"    // Pregunta del usuario sobre la reunión
 * }
 * 
 * Response:
 * {
 *   "answer": "string",        // Respuesta de la IA
 *   "sessionId": "string",     // ID de sesión utilizado
 *   "model": "string",         // Modelo de IA usado
 *   "tokensUsed": number,      // Tokens consumidos
 *   "timestamp": "string"      // Timestamp ISO de la respuesta
 * }
 */
router.post('/chat', chatController.handleChatQuery);

/**
 * GET /health
 * Endpoint para verificar el estado del servicio
 * 
 * Response:
 * {
 *   "status": "OK",
 *   "service": "string",
 *   "activeSessions": number,
 *   "timestamp": "string"
 * }
 */
router.get('/health', healthController.handleHealthCheck);

export default router;
