import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import WebSocket from 'ws';
import sdk from 'microsoft-cognitiveservices-speech-sdk';
import axios from 'axios';

// CONFIGURACIÓN
const CONFIG = {
    FRONT_PORT: process.env.FRONT_PORT,
    PORT: process.env.PORT,
    AZURE_SPEECH_KEY: process.env.AZURE_SPEECH_KEY,
    AZURE_SPEECH_REGION: process.env.AZURE_SPEECH_REGION,
    ENABLE_AI_SUMMARY: process.env.ENABLE_AI_SUMMARY,
    ENABLE_REALTIME_SUMMARY: process.env.ENABLE_REALTIME_SUMMARY,
    REALTIME_SUMMARY_INTERVAL: parseInt(process.env.REALTIME_SUMMARY_INTERVAL),
    AI_SUMMARY_ENDPOINT: process.env.AI_SUMMARY_ENDPOINT
};

// Validación de clave
if (!CONFIG.AZURE_SPEECH_KEY || CONFIG.AZURE_SPEECH_KEY === 'tu_clave_aqui') {
    console.error('[ERROR] Configura AZURE_SPEECH_KEY en las variables de entorno');
    process.exit(1);
}

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
app.use(express.static(path.join(__dirname)));
app.listen(CONFIG.FRONT_PORT, () => console.log(`[INFO] Frontend servido en http://localhost:${CONFIG.FRONT_PORT}`));

// SERVIDOR DE TRANSCRIPCIÓN
class TranscriptionServer {
    constructor(port) {
        this.wss = new WebSocket.Server({ port });
        this.setupServer();
    }

    setupServer() {
        console.log(`[INFO] WebSocket escuchando en ws://localhost:${CONFIG.PORT}`);
        this.wss.on('connection', (ws) => this.handleConnection(ws));
    }

    handleConnection(ws) {
        console.log('[INFO] Cliente conectado');

        let pushStream = null;
        let audioConfig = null;
        let recognizer = null;
        let transcriptionText = [];
        let sessionId = Date.now(); // ID simple para la sesión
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
                CONFIG.AZURE_SPEECH_KEY,
                CONFIG.AZURE_SPEECH_REGION
            );
            speechConfig.speechRecognitionLanguage = 'es-ES';
            console.log('[INIT] SpeechConfig creado (región:', CONFIG.AZURE_SPEECH_REGION, ', idioma: es-ES)');

            recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);
            console.log('[INIT] SpeechRecognizer creado');

            recognizer.sessionStarted = (s, e) => {
                console.log('[RECOGNIZER] Sesión iniciada, ID:', e.sessionId);
                sessionId = e.sessionId;
                ws.send(JSON.stringify({ type: 'session_started', sessionId }));

                if (CONFIG.ENABLE_REALTIME_SUMMARY) {
                    startRealtimeSummary();
                }
            };

            recognizer.sessionStopped = (s, e) => {
                console.log('[RECOGNIZER] Sesión detenida');
            };

            // Transcripcion finalizada
            recognizer.recognized = (s, e) => {
                console.log('[RECOGNIZER] Evento recognized, razón:', e.result.reason);
                if (e.result.reason === sdk.ResultReason.RecognizedSpeech) {
                    const text = e.result.text;
                    console.log('[RECOGNIZER] Transcripción finalizada:', text);
                    transcriptionText.push({ text, timestamp: new Date().toISOString(), speaker: e.result.speakerId || 'Unknown' });
                    ws.send(JSON.stringify({ type: 'transcription', text, speaker: e.result.speakerId || 'Speaker' }));
                } else if (e.result.reason === sdk.ResultReason.NoMatch) {
                    console.warn('[RECOGNIZER] No se pudo reconocer habla');
                }
            };
            
            // Transcripcion parcial "stream" (en vivo)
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
                    const newTranscription = transcriptionText.slice(lastSummaryIndex).map(t => `[${t.speaker}] ${t.text}`).join('\n');
                    const summary = await generateSummary(newTranscription, true);
                    ws.send(JSON.stringify({ type: 'realtime_summary', summary, segments_processed: transcriptionText.length - lastSummaryIndex, total_segments: transcriptionText.length }));
                    lastSummaryIndex = transcriptionText.length;
                }
            }, CONFIG.REALTIME_SUMMARY_INTERVAL);
        };

        const generateSummary = async (fullTranscription, isPartial = false) => {
            if (!CONFIG.ENABLE_AI_SUMMARY) return null;
            try {
                const response = await axios.post(CONFIG.AI_SUMMARY_ENDPOINT, { transcription: fullTranscription, metadata: { sessionId, isPartial } });
                return response.data;
            } catch (err) {
                console.error('Error generando resumen:', err.message);
                return { error: true, message: err.message };
            }
        };

        const finalizeTranscription = async () => {
            if (realtimeSummaryTimer) clearInterval(realtimeSummaryTimer);
            if (recognizer) {
                await new Promise(resolve => recognizer.stopContinuousRecognitionAsync(() => resolve(), () => resolve()));
            }
            if (pushStream) pushStream.close();

            const fullTranscription = transcriptionText.map(t => `[${t.speaker}] ${t.text}`).join('\n');
            ws.send(JSON.stringify({ type: 'transcription_complete', transcription: transcriptionText, fullText: fullTranscription }));

            if (CONFIG.ENABLE_AI_SUMMARY && transcriptionText.length > 0) {
                const summary = await generateSummary(fullTranscription, false);
                ws.send(JSON.stringify({ type: 'final_summary', summary }));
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

        ws.on('close', async () => { console.log('[INFO] Cliente desconectado'); await finalizeTranscription(); });
        ws.on('error', (err) => console.error('Error WS:', err));
    }
}

new TranscriptionServer(CONFIG.PORT);

console.log('[INFO] Backend listo para recibir audio del browser');
