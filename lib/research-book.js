function fiveStrings(items) {
    return Array.isArray(items) && items.length === 5 &&
        items.every(item => typeof item === 'string' && item.trim());
}

// Проверяем карту заново при каждом открытии. ID берём только из подписанных данных Telegram.
module.exports = async function researchBook(user, res, { read, getAccessToken }) {
    try {
        const uid = String(user.id);
        const token = await getAccessToken();
        const member = await read(`members/${uid}`, token);
        if (!member?.user_id || String(member.user_id) !== uid || member.active === false ||
            ['inactive', 'revoked', 'blocked'].includes(member.status)) {
            return res.status(403).json({ error: 'card required' });
        }

        const { questions, pages } = await read('researchBooks/2026/support', token) || {};
        if (!fiveStrings(questions) || !fiveStrings(pages)) throw new Error('invalid chapter');
        return res.status(200).json({ questions, pages });
    } catch {
        // Ошибка разбора JSON может содержать фрагмент закрытого текста.
        return res.status(503).json({ error: 'book unavailable' });
    }
};
