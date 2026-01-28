import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class PromptService {
    constructor() {
        this.systemPromptCache = null;
        this.systemPromptPath = path.join(__dirname, '../config/prompts/systemprompt.prompty');
    }

    /**
     * Carga el system prompt desde el archivo
     * @param {boolean} forceReload - Si es true, fuerza la recarga desde el archivo
     * @returns {Promise<string>} El contenido del system prompt
     */
    async loadSystemPrompt(forceReload = false) {
        try {
            // Si ya está en caché y no se fuerza recarga, retornar caché
            if (this.systemPromptCache && !forceReload) {
                return this.systemPromptCache;
            }

            // Leer el archivo
            const promptContent = await fs.readFile(this.systemPromptPath, 'utf-8');
            
            if (!promptContent || promptContent.trim().length === 0) {
                throw new Error('El archivo de system prompt está vacío');
            }

            // Guardar en caché
            this.systemPromptCache = promptContent.trim();
            
            console.log('[PROMPT_SERVICE] System prompt cargado exitosamente');
            return this.systemPromptCache;

        } catch (error) {
            console.error('[PROMPT_SERVICE] Error cargando system prompt:', error.message);
            throw new Error(`No se pudo cargar el system prompt: ${error.message}`);
        }
    }

    /**
     * Limpia el caché del system prompt
     */
    clearCache() {
        this.systemPromptCache = null;
        console.log('[PROMPT_SERVICE] Caché de system prompt limpiado');
    }
}

// Exportar instancia singleton
export default new PromptService();
