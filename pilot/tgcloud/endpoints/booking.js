import { db } from 'sdk';

// One synthetic hike and exactly one seat. The primary key arbitrates races.
export default async function booking(input, ctx) {
  const id = ctx?.initData?.user?.id;
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid identity');
  const args = { ':member': id };
  switch (input?.action) {
    case 'join':
      await db.run('INSERT INTO seats(slot, member) VALUES(1, :member) ON CONFLICT(slot) DO NOTHING', args);
      break;
    case 'leave':
      await db.run('DELETE FROM seats WHERE slot=1 AND member=:member', args);
      break;
    case 'status': break;
    default: throw new Error('Invalid action');
  }
  const row = await db.get('SELECT member FROM seats WHERE slot=1');
  return { mine: row?.member === id, free: !row };
}
