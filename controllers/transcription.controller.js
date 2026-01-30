import sdk from 'microsoft-cognitiveservices-speech-sdk';
import axios from 'axios';
import { randomUUID } from 'crypto';
import config from '../config/config.js';
import { transcriptionSessions } from '../speech_transcript.js';
import aiService from '../services/ai.service.js';

/**
 * Controller para manejar las conexiones WebSocket y transcripción de audio
 */
class TranscriptionController {
    /**
     * Maneja una nueva conexión WebSocket
     * @param {WebSocket} ws - Conexión WebSocket del cliente
     * @param {http.IncomingMessage} req - Request HTTP con información de la URL
     */
    handleConnection(ws, req) {
        console.log('[INFO] Cliente conectado');

        // Extraer sessionId de la URL (query parameter) si existe
        const url = new URL(req.url, `http://${req.headers.host}`);
        let sessionId = url.searchParams.get('sessionId');
        
        console.log('[WS] SessionId recibido del cliente:', sessionId || 'ninguno (se generará automáticamente)');

        // Si no hay sessionId, generar uno nuevo automáticamente
        if (!sessionId || sessionId.trim() === '') {
            sessionId = randomUUID();
            console.log('[WS] SessionId generado automáticamente:', sessionId);
            
            // Crear nueva sesión automáticamente con estado 'active'
            transcriptionSessions.set(sessionId, {
                transcriptionText: [],
                startTime: new Date().toISOString(),
                state: 'active',
                active: true,
                createdAutomatically: true,
                pauseCount: 0
            });
            
            console.log(`[SESSION] Nueva sesión creada automáticamente: ${sessionId} (estado: active)`);
            
            // Enviar el sessionId generado al cliente inmediatamente
            ws.send(JSON.stringify({ 
                type: 'session_created', 
                sessionId,
                message: 'Sesión creada automáticamente'
            }));
        } else {
            // Si el cliente proporciona un sessionId, validar que existe
            if (!transcriptionSessions.has(sessionId)) {
                console.error('[WS] Error: Sesión no encontrada:', sessionId);
                ws.send(JSON.stringify({ 
                    type: 'error', 
                    message: `Sesión ${sessionId} no encontrada` 
                }));
                ws.close(1008, 'Sesión no válida');
                return;
            }
            
            const session = transcriptionSessions.get(sessionId);
            
            // Validar estado de la sesión
            if (session.state === 'finalized') {
                console.error('[WS] Error: Sesión finalizada, no se puede reconectar:', sessionId);
                ws.send(JSON.stringify({ 
                    type: 'error', 
                    message: `Sesión ${sessionId} está finalizada. Crea una nueva sesión.` 
                }));
                ws.close(1008, 'Sesión finalizada');
                return;
            }
            
            // Validar que la sesión no esté ya activa en otra conexión
            if (session.active && session.state === 'active') {
                console.error('[WS] Error: Sesión ya está activa:', sessionId);
                ws.send(JSON.stringify({ 
                    type: 'error', 
                    message: `Sesión ${sessionId} ya está activa en otra conexión` 
                }));
                ws.close(1008, 'Sesión ya activa');
                return;
            }
            
            // Permitir reconexión si está pausada
            if (session.state === 'paused') {
                session.state = 'active';
                session.active = true;
                session.resumeTime = new Date().toISOString();
                console.log(`[WS] Sesión ${sessionId} reanudada desde estado pausado`);
                console.log(`[WS] La sesión tiene ${session.transcriptionText.length} segmentos previos`);
                
                ws.send(JSON.stringify({ 
                    type: 'session_resumed', 
                    sessionId,
                    message: 'Sesión reanudada exitosamente',
                    previousSegments: session.transcriptionText.length
                }));
            } else {
                console.log(`[WS] Sesión ${sessionId} validada correctamente`);
            }
        }

        // Mantener referencia al contexto de la clase para usar en funciones locales
        const controller = this;

        // Obtener la sesión (ya sea existente o recién creada)
        const session = transcriptionSessions.get(sessionId);
        
        let pushStream = null;
        let audioConfig = null;
        let recognizer = null;
        let transcriptionText = session.transcriptionText;
        let realtimeSummaryTimer = null;
        let lastSummaryIndex = 0;

        const initializeTranscription = () => {
            console.log('[INIT] Creando configuración de audio...');
            const audioFormat = sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1);
            console.log('[INIT] Formato de audio: 16kHz, 16-bit, mono PCM');
            
            pushStream = sdk.AudioInputStream.createPushStream(audioFormat);
            console.log('[INIT] PushStream creado');
            
            audioConfig = sdk.AudioConfig.fromStreamInput(pushStream);
            console.log('[INIT] AudioConfig creado');

            const speechConfig = sdk.SpeechConfig.fromSubscription(
                config.azure_speech_key,
                config.azure_speech_region
            );
            speechConfig.speechRecognitionLanguage = 'es-ES';
            console.log('[INIT] SpeechConfig creado (región:', config.azure_speech_region, ', idioma: es-ES)');
            recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);
            console.log('[INIT] SpeechRecognizer creado');

            recognizer.sessionStarted = (s, e) => {
                console.log('[RECOGNIZER] Azure Speech sesión iniciada, SDK ID:', e.sessionId);
                console.log('[RECOGNIZER] Usando sessionId:', sessionId);
                
                // Actualizar la sesión para marcarla como activa
                const session = transcriptionSessions.get(sessionId);
                if (session) {
                    session.state = 'active';
                    session.active = true;
                    session.azureSdkSessionId = e.sessionId; // Guardar el ID de Azure SDK por referencia
                    console.log(`[SESSION] Sesión ${sessionId} marcada como activa`);
                }
                
                ws.send(JSON.stringify({ type: 'session_started', sessionId }));

                if (config.enable_realtime_summary) {
                    startRealtimeSummary();
                }
            };

            recognizer.sessionStopped = (s, e) => {
                console.log('[RECOGNIZER] Sesión detenida');
            };

            // Transcripción finalizada
            recognizer.recognized = (s, e) => {
                console.log('[RECOGNIZER] Evento recognized, razón:', e.result.reason);
                if (e.result.reason === sdk.ResultReason.RecognizedSpeech) {
                    const text = e.result.text;
                    console.log('[RECOGNIZER] Transcripción finalizada:', text);
                    transcriptionText.push({ 
                        text, 
                        timestamp: new Date().toISOString(), 
                        speaker: e.result.speakerId || 'Unknown' 
                    });
                    ws.send(JSON.stringify({ 
                        type: 'transcription', 
                        text, 
                        speaker: e.result.speakerId || 'Speaker' 
                    }));
                } else if (e.result.reason === sdk.ResultReason.NoMatch) {
                    console.warn('[RECOGNIZER] No se pudo reconocer habla');
                }
            };
            
            // Transcripción parcial "stream" (en vivo)
            recognizer.recognizing = (s, e) => {
                console.log('[RECOGNIZER] Evento recognizing, texto parcial:', e.result.text);
                if (e.result.text) {
                    ws.send(JSON.stringify({
                        type: 'partial_transcription',
                        text: e.result.text
                    }));
                }
            };

            recognizer.canceled = (s, e) => {
                console.error('[RECOGNIZER] Reconocimiento cancelado');
                console.error('  - Razón:', e.reason);
                console.error('  - Código de error:', e.errorCode);
                console.error('  - Detalles:', e.errorDetails);
            };

            console.log('[INIT] Iniciando reconocimiento continuo...');
            recognizer.startContinuousRecognitionAsync(
                () => {
                    console.log('[INIT] Transcripción iniciada exitosamente');
                    console.log('[INIT] Sistema listo para recibir audio');
                },
                (err) => {
                    console.error('[INIT] Error al iniciar transcripción:', err);
                }
            );
        };

        const startRealtimeSummary = () => {
            realtimeSummaryTimer = setInterval(async () => {
                if (transcriptionText.length > lastSummaryIndex) {
                    const newTranscription = transcriptionText
                        .slice(lastSummaryIndex)
                        .map(t => `[${t.speaker}] ${t.text}`)
                        .join('\n');
                    const summary = await controller.generateSummary(newTranscription, true, sessionId);
                    ws.send(JSON.stringify({ 
                        type: 'realtime_summary', 
                        summary, 
                        segments_processed: transcriptionText.length - lastSummaryIndex, 
                        total_segments: transcriptionText.length 
                    }));
                    lastSummaryIndex = transcriptionText.length;
                }
            }, config.real_time_summary_interval);
        };

        const finalizeTranscription = async () => {
            if (realtimeSummaryTimer) clearInterval(realtimeSummaryTimer);
            if (recognizer) {
                await new Promise(resolve => 
                    recognizer.stopContinuousRecognitionAsync(() => resolve(), () => resolve())
                );
            }
            if (pushStream) pushStream.close();

            const fullTranscription = transcriptionText
                .map(t => `[${t.speaker}] ${t.text}`)
                .join('\n');
            ws.send(JSON.stringify({ 
                type: 'transcription_complete', 
                transcription: transcriptionText, 
                fullText: fullTranscription 
            }));

            if (config.enable_ai_summary && transcriptionText.length > 0) {
                const summary = await controller.generateSummary(fullTranscription, false, sessionId);
                ws.send(JSON.stringify({ type: 'final_summary', summary }));
            }
            
            // Marcar sesión como finalizada y limpiar recursos
            if (transcriptionSessions.has(sessionId)) {
                const session = transcriptionSessions.get(sessionId);
                session.state = 'finalized';
                session.active = false;
                session.endTime = new Date().toISOString();
                console.log(`[SESSION] Sesión ${sessionId} finalizada definitivamente`);
                
                // Limpiar historial de conversación del AI service para esta sesión
                // Esto libera memoria ya que el contexto por evento no persiste entre sesiones
                aiService.clearConversationHistory(sessionId);
            }
        };

        ws.on('message', (message) => {
            console.log('[WS] Mensaje recibido del cliente:');
            console.log('  - Tipo:', message instanceof Buffer ? 'Buffer' : typeof message);
            console.log('  - Tamaño:', message.length, 'bytes');
            console.log('  - pushStream inicializado:', !!pushStream);
            
            if (!pushStream) {
                console.log('[INFO] Inicializando transcripción...');
                initializeTranscription();
                console.log('[INFO] Transcripción inicializada, pushStream:', !!pushStream);
            }
            
            if (pushStream && message instanceof Buffer) {
                console.log('[AUDIO] Escribiendo', message.length, 'bytes al pushStream');
                try {
                    pushStream.write(message);
                    console.log('[AUDIO] Audio escrito correctamente al stream');
                } catch (err) {
                    console.error('[ERROR] Error escribiendo al pushStream:', err.message);
                }
            } else if (!pushStream) {
                console.warn('[WARN] pushStream no está inicializado, no se puede escribir audio');
            } else if (!(message instanceof Buffer)) {
                console.warn('[WARN] Mensaje recibido no es un Buffer, ignorando');
            }
        });

        ws.on('close', async () => { 
            console.log('[INFO] Cliente desconectado del WebSocket');
            
            // NO llamar a finalizeTranscription automáticamente
            // Solo detener el reconocimiento actual y pausar la sesión
            if (realtimeSummaryTimer) clearInterval(realtimeSummaryTimer);
            if (recognizer) {
                await new Promise(resolve => 
                    recognizer.stopContinuousRecognitionAsync(() => resolve(), () => resolve())
                );
            }
            if (pushStream) pushStream.close();
            
            // Marcar sesión como pausada (no finalizada)
            if (transcriptionSessions.has(sessionId)) {
                const session = transcriptionSessions.get(sessionId);
                if (session.state === 'active') {
                    session.state = 'paused';
                    session.active = false;
                    session.pauseTime = new Date().toISOString();
                    session.pauseCount = (session.pauseCount || 0) + 1;
                    console.log(`[SESSION] Sesión ${sessionId} pausada automáticamente (desconexión WS, pausa #${session.pauseCount})`);
                    console.log(`[SESSION] La sesión mantiene ${session.transcriptionText.length} segmentos de transcripción`);
                }
            }
        });
        
        ws.on('error', (err) => console.error('Error WS:', err));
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
        try {
            const response = await axios.post(config.ai_summary_endpoint, { 
                transcription: fullTranscription, 
                metadata: { sessionId, isPartial } 
            });
            return response.data;
        } catch (err) {
            console.error('Error generando resumen:', err.message);
            return { error: true, message: err.message };
        }
    }
}

export default new TranscriptionController();
