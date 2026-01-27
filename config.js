const FRONT_PORT = parseInt(process.env.FRONT_PORT || '3000');
const PORT = parseInt(process.env.PORT || '8080');
const azure_speech_key = process.env.AZURE_SPEECH_KEY;
const azure_speech_region = process.env.AZURE_SPEECH_REGION;
const enable_ai_summary = process.env.ENABLE_AI_SUMMARY === 'true';
const enable_realtime_summary = process.env.ENABLE_REALTIME_SUMMARY === 'true';
const real_time_summary_interval = parseInt(process.env.REALTIME_SUMMARY_INTERVAL || '60000'); // 60 segundos por defecto
const ai_summary_endpoint = process.env.AI_SUMMARY_ENDPOINT || 'http://localhost:8000/summarize';

export default {
    FRONT_PORT,
    PORT,
    azure_speech_key,
    azure_speech_region,
    enable_ai_summary,
    enable_realtime_summary,
    real_time_summary_interval,
    ai_summary_endpoint
};