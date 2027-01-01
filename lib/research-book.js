function fiveStrings(items) {
    return Array.isArray(items) && items.length === 5 &&
        items.every(item => typeof item === 'string' && item.trim());
}

// Проверяем карту заново при каждом открытии. ID берём только из подписанных данных Telegram.
module.exports = async function researchBook(user, res, { read, getAccessToken, expanded = false }) {
    try {
        const uid = String(user.id);
        const token = await getAccessToken();
        const member = await read(`members/${uid}`, token);
        if (!member?.user_id || String(member.user_id) !== uid || member.active === false ||
            ['inactive', 'revoked', 'blocked'].includes(member.status)) {
            return res.status(403).json({ error: 'card required' });
        }

        const [support, addition] = await Promise.all([
            read('researchBooks/2026/support', token),
            expanded ? require('./research-edition').readEdition(read, token) : undefined,
        ]);
        const { questions, pages } = support || {};
        if (!fiveStrings(questions) || !fiveStrings(pages)) throw new Error('invalid chapter');
        if (expanded) {
            if (!Array.isArray(addition) || addition.length !== 14 ||
                !addition.every(c => fiveStrings(c?.questions) && fiveStrings(c?.pages))) throw Error('invalid edition');
            return res.status(200).json({ questions, pages, addition: addition.map(({ questions, pages }) => ({ questions, pages })) });
        }
        return res.status(200).json({ questions, pages });
    } catch {
        // Ошибка разбора JSON может содержать фрагмент закрытого текста.
        return res.status(503).json({ error: 'book unavailable' });
    }
};
