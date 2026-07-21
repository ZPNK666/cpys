const mineflayer = require('mineflayer');
const vec3 = require('vec3');

// ============ КОНФИГ ============
const CONFIG = {
    host: process.env.SERVER_IP || 'cpyshub.falixsrv.me',
    port: parseInt(process.env.SERVER_PORT || '25907', 10),
    username: process.env.BOT_NAME || 'AFK_Bot_Yarik',
    version: process.env.MC_VERSION || '1.20.4', // 1.20.4 работает стабильнее всего через ViaVersion
    auth: 'offline',
    password: process.env.BOT_PASS || 'Pass12345',
    // Тайминги — делаем НЕ фиксированными, чтобы анти-чит не увидел паттерн
    minActionDelay: 8000,   // минимум 8 сек между действиями
    maxActionDelay: 25000,  // максимум 25 сек
    // Вероятности разных действий (в сумме не обязаны быть 1, нормализуем внутри)
    weights: {
        lookAround: 35,   // часто оглядываемся — самое "человеческое" действие
        walk: 25,          // ходьба в случайную сторону
        jump: 10,          // редкие прыжки
        sneak: 8,          // иногда приседаем
        swing: 12,         // машем рукой (как будто копаем/общаемся)
        shortPause: 10,    // случайная пауза (типа AFK в мыслях)
    },
    reconnectDelay: 15000, // 15 сек перед реконнектом
    maxReconnectAttempts: 999,
};

let reconnectAttempts = 0;
let currentBot = null;
let actionInterval = null;

// ============ УТИЛИТЫ ============
function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randFloat(min, max) {
    return Math.random() * (max - min) + min;
}

function pickWeighted(weights) {
    const entries = Object.entries(weights);
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let r = Math.random() * total;
    for (const [key, w] of entries) {
        r -= w;
        if (r <= 0) return key;
    }
    return entries[0][0];
}

function log(tag, msg) {
    console.log(`[${new Date().toISOString()}] [${tag}] ${msg}`);
}

// ============ ОСНОВНАЯ ЛОГИКА ============
function startBot() {
    log('BOT', `Попытка подключения #${reconnectAttempts + 1} -> ${CONFIG.host}:${CONFIG.port} (${CONFIG.version})`);

    const bot = mineflayer.createBot({
        host: CONFIG.host,
        port: CONFIG.port,
        username: CONFIG.username,
        version: CONFIG.version,
        auth: CONFIG.auth,
        hideErrors: false,
        // Реалистичные физические параметры — стандарт, но на всякий случай
        physics: {
            gravity: 0.08,
            jumpSpeed: 0.42,
            sprintSpeed: 5.612,
            walkingSpeed: 4.317,
        },
    });

    currentBot = bot;

    // ---------- Подключение ----------
    bot.once('spawn', () => {
        log('BOT', 'Успешно заспавнился на сервере!');
        reconnectAttempts = 0;
        // Лёгкая задержка перед первой регистрацией — как живой игрок читает чат
        setTimeout(handleAuth, randInt(2000, 5000));
        startAntiAfkLoop();
    });

    // ---------- Чат: авто-логин/регистрация ----------
    bot.on('messagestr', (message) => {
        // Фильтруем только важные сообщения, чтобы не засорять логи
        if (message.length > 200) return;
        log('CHAT', message);
        handleAuthMessages(message);
    });

    // ---------- Здоровье/еда ----------
    bot.on('health', () => {
        if (bot.health < 10) {
            log('BOT', `Низкое здоровье: ${bot.health}/20`);
        }
        // Если еды много — можем иногда покушать автоматически
        if (bot.food >= 18 && bot.health < 20) {
            // Не делаем этого каждый тик — сервер может заметить автоматическое поедание
        }
    });

    // ---------- Если кикнули с причиной ----------
    bot.on('kicked', (reason, loggedIn) => {
        log('BOT', `Кикнут! Причина: ${reason} (loggedIn: ${loggedIn})`);
    });

    bot.on('end', () => {
        log('BOT', 'Отключился от сервера.');
        stopAntiAfkLoop();
        scheduleReconnect();
    });

    bot.on('error', (err) => {
        log('ERROR', err.message);
        if (err.code === 'ECONNREFUSED') {
            log('BOT', 'Сервер недоступен — возможно офлайн или перезагружается.');
        } else if (err.code === 'ETIMEDOUT') {
            log('BOT', 'Таймаут подключения — проверь IP/порт и то, что сервер онлайн.');
        }
    });

    return bot;
}

// ============ АВТО-ЛОГИН ============
let authDone = false;

function handleAuth() {
    if (authDone || !currentBot) return;
    // Пробуем /login — если аккаунт уже зарегистрирован, это сработает
    // Если нет — сервер сам пришлёт /register
    currentBot.chat(`/login ${CONFIG.password} ${CONFIG.password}`);
    setTimeout(() => {
        if (!authDone && currentBot) {
            currentBot.chat(`/register ${CONFIG.password} ${CONFIG.password}`);
        }
    }, 2500);
}

function handleAuthMessages(message) {
    const lower = message.toLowerCase();
    if (lower.includes('/register') || lower.includes('регистрац') || lower.includes('/reg')) {
        if (currentBot) {
            currentBot.chat(`/register ${CONFIG.password} ${CONFIG.password}`);
            authDone = true;
        }
    } else if (lower.includes('/login') || lower.includes('войдите') || lower.includes('логин')) {
        if (currentBot) {
            currentBot.chat(`/login ${CONFIG.password}`);
            authDone = true;
        }
    } else if (lower.includes('успешно') || lower.includes('success') || lower.includes('welcome')) {
        authDone = true;
        log('BOT', 'Авторизация прошла успешно.');
    }
}

// ============ АНТИ-AFK ЦИКЛ ============
function startAntiAfkLoop() {
    if (actionInterval) clearInterval(actionInterval);

    const tick = () => {
        if (!currentBot || !currentBot.entity) return;
        try {
            const action = pickWeighted(CONFIG.weights);
            log('ACTION', `-> ${action}`);
            executeAction(action);
        } catch (e) {
            log('ERROR', `Ошибка в цикле действий: ${e.message}`);
        }
        // Случайный следующий тик — НЕ фиксированный интервал!
        const nextDelay = randInt(CONFIG.minActionDelay, CONFIG.maxActionDelay);
        actionInterval = setTimeout(tick, nextDelay);
    };

    // Первый ход почти сразу (через 3-6 сек после спавна)
    actionInterval = setTimeout(tick, randInt(3000, 6000));
}

function stopAntiAfkLoop() {
    if (actionInterval) {
        clearTimeout(actionInterval);
        actionInterval = null;
    }
}

// ============ ДЕЙСТВИЯ ============
function executeAction(action) {
    const bot = currentBot;
    if (!bot) return;

    switch (action) {
        case 'lookAround': {
            // Плавный поворот головы — как живой игрок, который осматривается
            const targetYaw = randFloat(-Math.PI, Math.PI);
            const targetPitch = randFloat(-0.5, 0.5);
            smoothLook(bot, targetYaw, targetPitch, randInt(400, 900));
            break;
        }

        case 'walk': {
            // Идём в случайную сторону 1-3 секунды, потом останавливаемся
            const direction = ['forward', 'back', 'left', 'right'][randInt(0, 3)];
            bot.setControlState(direction, true);
            // Иногда слегка поворачиваем голову во время ходьбы
            if (Math.random() < 0.5) {
                smoothLook(bot, randFloat(-Math.PI, Math.PI), randFloat(-0.3, 0.3), 600);
            }
            setTimeout(() => {
                bot.setControlState(direction, false);
            }, randInt(1000, 3000));
            break;
        }

        case 'jump': {
            bot.setControlState('jump', true);
            setTimeout(() => bot.setControlState('jump', false), randInt(300, 600));
            break;
        }

        case 'sneak': {
            bot.setControlState('sneak', true);
            setTimeout(() => bot.setControlState('sneak', false), randInt(800, 2200));
            break;
        }

        case 'swing': {
            // Взмах рукой — выглядит как будто игрок копает или просто двигает мышкой
            bot.activateItem();
            // Альтернатива: bot.swingArm('right')
            break;
        }

        case 'shortPause': {
            // Ничего не делаем — просто стоим (как живой игрок отвлёкся)
            // Интервал сам даст следующее действие
            break;
        }
    }
}

// Плавный поворот камеры — имитирует движение мыши человека
function smoothLook(bot, targetYaw, targetPitch, durationMs) {
    const start = Date.now();
    const startYaw = bot.entity.yaw;
    const startPitch = bot.entity.pitch;
    const interval = 50; // каждые 50мс обновляем угол
    const steps = Math.max(1, Math.floor(durationMs / interval));

    let step = 0;
    const timer = setInterval(() => {
        step++;
        const t = step / steps;
        // ease-in-out кривая — плавнее, чем линейная
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        bot.entity.yaw = startYaw + (targetYaw - startYaw) * eased;
        bot.entity.pitch = startPitch + (targetPitch - startPitch) * eased;
        bot.look(bot.entity.yaw, bot.entity.pitch, false);
        if (step >= steps) clearInterval(timer);
    }, interval);
}

// ============ ПЕРЕПОДКЛЮЧЕНИЕ ============
function scheduleReconnect() {
    reconnectAttempts++;
    if (reconnectAttempts > CONFIG.maxReconnectAttempts) {
        log('BOT', 'Превышен лимит попыток переподключения. Останавливаюсь.');
        process.exit(1);
    }
    const delay = CONFIG.reconnectDelay + randInt(0, 5000); // jitter
    log('BOT', `Переподключение через ${Math.round(delay / 1000)} сек (попытка ${reconnectAttempts})...`);
    setTimeout(startBot, delay);
}

// ============ EXPORT для server.js ============
module.exports = { startBot, CONFIG, getCurrentBot: () => currentBot };

// Если запускаем напрямую (не через server.js)
if (require.main === module) {
    startBot();
}
