const FRONT_PORT = parseInt(process.env.FRONT_PORT || '3000');
const PORT = parseInt(process.env.PORT || '8080');
const azure_speech_key = process.env.AZURE_SPEECH_KEY;
const azure_speech_region = process.env.AZURE_SPEECH_REGION;
const enable_ai_summary = process.env.ENABLE_AI_SUMMARY === 'true';
const enable_realtime_summary = process.env.ENABLE_REALTIME_SUMMARY === 'true';
const real_time_summary_interval = parseInt(process.env.REALTIME_SUMMARY_INTERVAL || '60000'); // 60 segundos por defecto
const ai_summary_endpoint = process.env.AI_SUMMARY_ENDPOINT || 'http://localhost:8000/summarize';
const cors_origin = process.env.CORS_ORIGIN || '*';

// Configuración de OpenAI
const openai_api_key = process.env.OPENAI_API_KEY;
const openai_base_url = process.env.OPENAI_BASE_URL;
const openai_model = process.env.OPENAI_MODEL || 'gpt-4o';
const openai_api_version = process.env.OPENAI_API_VERSION;
const openai_deployment = process.env.OPENAI_DEPLOYMENT;

export default {
    FRONT_PORT,
    PORT,
    azure_speech_key,
    azure_speech_region,
    enable_ai_summary,
    enable_realtime_summary,
    real_time_summary_interval,
    ai_summary_endpoint,
    cors_origin,
    openai_api_key,
    openai_base_url,
    openai_model,
    openai_api_version,
    openai_deployment
};
