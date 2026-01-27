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
    console.error('❌ Error: Configura AZURE_SPEECH_KEY en las variables de entorno');
    process.exit(1);
}

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
app.use(express.static(path.join(__dirname)));
app.listen(CONFIG.FRONT_PORT, () => console.log(`🌐 Frontend servido en http://localhost:${CONFIG.FRONT_PORT}`));

// SERVIDOR DE TRANSCRIPCIÓN
class TranscriptionServer {
    constructor(port) {
        this.wss = new WebSocket.Server({ port });
        this.setupServer();
    }

    setupServer() {
        console.log(`🚀 WebSocket escuchando en ws://localhost:${CONFIG.PORT}`);
        this.wss.on('connection', (ws) => this.handleConnection(ws));
    }

    handleConnection(ws) {
        console.log('✅ Cliente conectado');

        let pushStream = null;
        let audioConfig = null;
        let recognizer = null;
        let transcriptionText = [];
        let sessionId = Date.now(); // ID simple para la sesión
        let realtimeSummaryTimer = null;
        let lastSummaryIndex = 0;

        const initializeTranscription = () => {
            const audioFormat = sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1);
            pushStream = sdk.AudioInputStream.createPushStream(audioFormat);
            audioConfig = sdk.AudioConfig.fromStreamInput(pushStream);

            const speechConfig = sdk.SpeechConfig.fromSubscription(
                CONFIG.AZURE_SPEECH_KEY,
                CONFIG.AZURE_SPEECH_REGION
            );
            speechConfig.speechRecognitionLanguage = 'es-ES';

            recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);

            recognizer.sessionStarted = (s, e) => {
                sessionId = e.sessionId;
                ws.send(JSON.stringify({ type: 'session_started', sessionId }));

                if (CONFIG.ENABLE_REALTIME_SUMMARY) {
                    startRealtimeSummary();
                }
            };

            // Transcripcion finalizada
            recognizer.recognized = (s, e) => {
                if (e.result.reason === sdk.ResultReason.RecognizedSpeech) {
                    const text = e.result.text;
                    transcriptionText.push({ text, timestamp: new Date().toISOString(), speaker: e.result.speakerId || 'Unknown' });
                    ws.send(JSON.stringify({ type: 'transcription', text, speaker: e.result.speakerId || 'Unknown' }));
                }
            };
            // Transcripcion parcial "stream" (en vivo)
            recognizer.recognizing = (s, e) => {
                if (e.result.text) {
                    ws.send(JSON.stringify({
                        type: 'partial_transcription',
                        text: e.result.text
                    }));
                }
            };


            recognizer.startContinuousRecognitionAsync (() => console.log('🎤 Transcripción iniciada'),
                (err) => console.error('Error al iniciar transcripción:', err));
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
            if (!pushStream) initializeTranscription();
            if (pushStream && message instanceof Buffer) pushStream.write(message);
        });

        ws.on('close', async () => { console.log('🔌 Cliente desconectado'); await finalizeTranscription(); });
        ws.on('error', (err) => console.error('Error WS:', err));
    }
}

new TranscriptionServer(CONFIG.PORT);

console.log('🚀 Backend listo para recibir audio del browser');