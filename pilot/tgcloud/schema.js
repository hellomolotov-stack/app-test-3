import { table, integer } from 'sdk/db';

export const seats = table('seats', {
  slot: integer('slot').primaryKey(),
  member: integer('member').notNull().unique()
});
