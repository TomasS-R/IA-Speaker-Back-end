# Introduction 
Innovatek 2026 Speech to Text es un sistema avanzado de reconocimiento de voz diseñado para convertir el lenguaje hablado en texto escrito con alta precisión. Este proyecto tiene como objetivo proporcionar una solución robusta y eficiente para transcribir audio en tiempo real soportando múltiples idiomas.

## Key Features
- Reconocimiento de voz en tiempo real
- Alta calidad de transcripcion en stream

# Getting Started

## Prerequisites
- Node v22.21
- Microfono (para transcripcion en tiempo real)
- Credenciales o key´s de azure speech

## Proceso de instalacion

1. Clonar el repositorio:
```bash
git clone https://github.com/yourusername/Innovatek_2026_speechToText.git
cd Innovatek_2026_speechToText
```

2. Instalar dependencias:
```bash
npm install
```

3. Copiar env y configurar
```bash
cp .env.template .env
```

4. Ejecutar:
```bash
npm run dev
```

Podras verlo en el puerto designado en el archivo .env o por defecto el front se ejecuta en el puerto 3000

## Software dependencies
"axios": "^1.13.3",
"express": "^5.2.1",
"microsoft-cognitiveservices-speech-sdk": "^1.47.0",
"ws": "^8.14.2"