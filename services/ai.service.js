import OpenAI from 'openai';
import config from '../config/config.js';
import { transcriptionSessions } from '../speech_transcript.js';
import promptService from './prompt.service.js';

/**
 * Servicio de integración con OpenAI para responder consultas sobre transcripciones
 */
class AIService {
    constructor() {
        // Inicializar cliente OpenAI
        if (!config.openai_api_key) {
            throw new Error('OPENAI_API_KEY no está configurada en las variables de entorno');
        }

        // Configuración específica para Azure OpenAI
        const clientConfig = {
            apiKey: config.openai_api_key,
            baseURL: config.openai_base_url,
            defaultQuery: config.openai_api_version ? { 'api-version': config.openai_api_version } : {},
            defaultHeaders: {
                'Content-Type': 'application/json'
            }
        };

        this.client = new OpenAI(clientConfig);

        // Usar deployment name para Azure OpenAI, fallback a modelo genérico
        this.model = config.openai_deployment || config.openai_model || 'gpt-4o';
        
        // Almacenamiento de historial de conversación por evento
        // Cada sessionId tiene su propio historial independiente
        this.conversationHistory = new Map();
        
        console.log(`[AI_SERVICE] Inicializado con modelo: ${this.model} (Deployment: ${this.model})`);
    }

    /**
     * Inicializa el historial de conversación para una nueva sesión
     * @param {string} sessionId - ID de la sesión
     */
    initializeConversationHistory(sessionId) {
        if (!this.conversationHistory.has(sessionId)) {
            this.conversationHistory.set(sessionId, []);
            console.log(`[AI_SERVICE] Historial de conversación inicializado para sesión ${sessionId}`);
        }
    }

    /**
     * Limpia el historial de conversación de una sesión finalizada
     * @param {string} sessionId - ID de la sesión a limpiar
     */
    clearConversationHistory(sessionId) {
        if (this.conversationHistory.has(sessionId)) {
            this.conversationHistory.delete(sessionId);
            console.log(`[AI_SERVICE] Historial de conversación limpiado para sesión ${sessionId}`);
        }
    }

    /**
     * Obtiene el historial de conversación de una sesión
     * @param {string} sessionId - ID de la sesión
     * @returns {Array} - Array de mensajes del historial
     */
    getConversationHistory(sessionId) {
        return this.conversationHistory.get(sessionId) || [];
    }

    /**
     * Procesa una pregunta del usuario sobre una transcripción específica
     * @param {string} sessionId - ID de la sesión de transcripción
     * @param {string} question - Pregunta del usuario
     * @returns {Promise<Object>} - Respuesta de la IA con metadatos
     */
    async processQuestion(sessionId, question) {
        try {
            // Validar que la sesión existe
            if (!transcriptionSessions.has(sessionId)) {
                throw new Error(`Sesión ${sessionId} no encontrada. Verifica que el sessionId sea correcto.`);
            }

            const session = transcriptionSessions.get(sessionId);
            const transcriptionText = session.transcriptionText;

            // Validar que hay transcripción disponible
            if (!transcriptionText || transcriptionText.length === 0) {
                return {
                    response: 'Aún no hay transcripción disponible para esta sesión. Por favor, espera a que se genere contenido de audio.',
                    sessionId,
                    model: this.model,
                    tokensUsed: 0
                };
            }

            // Inicializar historial de conversación si no existe
            this.initializeConversationHistory(sessionId);

            // Cargar system prompt
            const systemPrompt = await promptService.loadSystemPrompt();

            // Formatear transcripción completa con speakers y timestamps
            const formattedTranscription = this.formatTranscription(transcriptionText);
            
            // Obtener historial de conversación
            const history = this.getConversationHistory(sessionId);
            
            // IMPORTANTE: Para sesiones activas, siempre incluir transcripción actualizada
            // Para sesiones finalizadas, solo incluir en el primer mensaje
            const shouldIncludeTranscription = session.active || history.length === 0;
            
            const contextMessage = shouldIncludeTranscription ? this.buildContextMessage(
                formattedTranscription,
                session.startTime,
                session.endTime,
                session.active
            ) : null;

            console.log(`[AI_SERVICE] Procesando pregunta para sesión ${sessionId}`);
            console.log(`[AI_SERVICE] Segmentos de transcripción: ${transcriptionText.length}`);
            console.log(`[AI_SERVICE] Historial de conversación: ${history.length} mensajes`);
            console.log(`[AI_SERVICE] Incluyendo contexto de transcripción: ${shouldIncludeTranscription ? 'SÍ' : 'NO'}`);

            // Construir array de mensajes para OpenAI
            const messages = [
                {
                    role: 'system',
                    content: systemPrompt
                }
            ];

            // Incluir contexto de transcripción si es necesario
            if (shouldIncludeTranscription && contextMessage) {
                messages.push({
                    role: 'user',
                    content: contextMessage
                });
            }

            // Agregar historial de conversación previo
            messages.push(...history);

            // Agregar la pregunta actual
            messages.push({
                role: 'user',
                content: question
            });

            // Llamar a OpenAI API (Azure OpenAI requiere especificar deployment)
            const completion = await this.client.chat.completions.create({
                ...(config.openai_deployment && { model: this.model }),
                messages,
                temperature: 0.7,
                max_tokens: 2000
            });

            const answer = completion.choices[0].message.content;
            const tokensUsed = completion.usage.total_tokens;

            // Guardar pregunta y respuesta en el historial
            history.push({ role: 'user', content: question });
            history.push({ role: 'assistant', content: answer });

            console.log(`[AI_SERVICE] Respuesta generada exitosamente (${tokensUsed} tokens)`);

            return {
                response: answer,  // Renamed from answer to response
                sessionId,
                model: this.model,
                tokensUsed
            };

        } catch (error) {
            console.error('[AI_SERVICE] Error procesando pregunta:', error);
            
            // Propagar errores específicos
            if (error.message.includes('no encontrada')) {
                throw error;
            }

            // Errores de OpenAI
            if (error.status === 401) {
                throw new Error('Error de autenticación: credenciales de OpenAI inválidas');
            }

            if (error.status === 429) {
                throw new Error('Se ha excedido el límite de rate limit de OpenAI');
            }

            if (error.status === 404 && error.message.includes('model')) {
                throw new Error(`El modelo ${this.model} no está disponible o no existe`);
            }

            if (error.code === 'ETIMEDOUT' || error.code === 'ECONNREFUSED') {
                throw new Error('Timeout al conectar con OpenAI API');
            }

            // Error genérico
            throw new Error(`Error al procesar la consulta: ${error.message}`);
        }
    }

    /**
     * Formatea la transcripción para presentarla a la IA
     * @param {Array} transcriptionText - Array de objetos con text, timestamp y speaker
     * @returns {string} - Transcripción formateada
     */
    formatTranscription(transcriptionText) {
        return transcriptionText
            .map((segment, index) => {
                const time = new Date(segment.timestamp).toLocaleTimeString('es-ES');
                return `[${index + 1}] [${time}] ${segment.speaker}: ${segment.text}`;
            })
            .join('\n');
    }

    /**
     * Construye el mensaje de contexto para la IA
     * @param {string} transcription - Transcripción formateada
     * @param {string} startTime - Timestamp de inicio
     * @param {string} endTime - Timestamp de fin (opcional)
     * @param {boolean} active - Si la sesión está activa
     * @returns {string} - Mensaje de contexto
     */
    buildContextMessage(transcription, startTime, endTime, active) {
        const status = active ? 'EN CURSO' : 'FINALIZADA';
        const duration = endTime 
            ? `\nDuración: ${startTime} - ${endTime}`
            : `\nInicio: ${startTime} (sesión activa)`;

        return `CONTEXTO DE LA REUNIÓN:
Estado: ${status}${duration}

TRANSCRIPCIÓN COMPLETA:
${transcription}

---
Ahora responde la siguiente pregunta del usuario basándote ÚNICAMENTE en la información de la transcripción anterior:`;
    }
}

export default new AIService();
