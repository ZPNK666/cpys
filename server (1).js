const express = require('express');
const { startBot, CONFIG, getCurrentBot } = require('./bot');

const app = express();
const PORT = process.env.PORT || 7860; // HuggingFace Spaces использует 7860 по умолчанию

let botStartedAt = null;
let botStartTime = Date.now();

// Запускаем бота при старте сервера
setTimeout(() => {
    try {
        startBot();
        botStartedAt = new Date();
    } catch (e) {
        console.error('[SERVER] Ошибка запуска бота:', e.message);
    }
}, 2000);

// Минимальная веб-страница — HF Spaces требует, чтобы порт отвечал 200 OK
app.get('/', (req, res) => {
    const bot = getCurrentBot();
    const status = bot && bot.entity ? 'ONLINE' : 'CONNECTING/OFFLINE';
    const uptimeSec = Math.floor((Date.now() - botStartTime) / 1000);
    const h = Math.floor(uptimeSec / 3600);
    const m = Math.floor((uptimeSec % 3600) / 60);
    const s = uptimeSec % 60;

    res.send(`
    <!DOCTYPE html>
    <html lang="ru">
    <head>
        <meta charset="UTF-8">
        <title>AFK Bot Status</title>
        <style>
            body { font-family: 'Segoe UI', sans-serif; background: #1e1e1e; color: #d4d4d4; padding: 40px; }
            .card { max-width: 600px; margin: 0 auto; background: #252526; padding: 30px; border-radius: 10px; border: 1px solid #3e3e42; }
            h1 { color: #4ec9b0; margin-top: 0; }
            .status { font-size: 24px; font-weight: bold; }
            .online { color: #4ec9b0; }
            .offline { color: #f44747; }
            .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #3e3e42; }
            .row:last-child { border-bottom: none; }
            .label { color: #888; }
            code { background: #2d2d30; padding: 2px 6px; border-radius: 3px; }
        </style>
    </head>
    <body>
        <div class="card">
            <h1>Minecraft AFK Bot</h1>
            <div class="status ${status === 'ONLINE' ? 'online' : 'offline'}">● ${status}</div>
            <div class="row"><span class="label">Сервер:</span><code>${CONFIG.host}:${CONFIG.port}</code></div>
            <div class="row"><span class="label">Имя бота:</span><code>${CONFIG.username}</code></div>
            <div class="row"><span class="label">Версия:</span><code>${CONFIG.version}</code></div>
            <div class="row"><span class="label">Uptime:</span><code>${h}ч ${m}м ${s}с</code></div>
            <div class="row"><span class="label">Запущен:</span><code>${botStartedAt ? botStartedAt.toLocaleString('ru-RU') : '—'}</code></div>
        </div>
    </body>
    </html>
    `);
});

// Health-check endpoint для HF Spaces
app.get('/health', (req, res) => {
    res.json({ status: 'ok', bot: getCurrentBot() ? 'running' : 'starting' });
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SERVER] Keep-alive веб-сервер запущен на порту ${PORT}`);
    console.log(`[SERVER] Открой http://localhost:${PORT}/ чтобы увидеть статус бота`);
});
