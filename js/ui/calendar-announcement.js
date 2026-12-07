// Общий временный анонс для календаря и верхнего баннера: не создаёт маршрут, билет или запись.
export const DECEMBER_ANNOUNCEMENT_DATE = '2026-12-13';

export function withCalendarAnnouncement(hikes, today) {
    if (today < '2026-12-07' || today > DECEMBER_ANNOUNCEMENT_DATE) return hikes;
    // Запись из админки (в том числе отмена/перенос) всегда важнее заглушки.
    if (hikes.some(h => h?.date === DECEMBER_ANNOUNCEMENT_DATE)) return hikes;
    return [...hikes, { date: DECEMBER_ANNOUNCEMENT_DATE, title: '' }];
}
