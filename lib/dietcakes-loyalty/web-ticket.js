'use strict';

const crypto = require('node:crypto');
const { LoyaltyError } = require('./ledger');
const VALIDITY_SECONDS = 300;

function sign(payload, secret) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function issueWebTicket(uid, secret, now) {
    const expiresAt = Math.floor(now / 1000) + VALIDITY_SECONDS;
    const nonce = crypto.randomBytes(16).toString('hex');
    const payload = `dw1_${uid}_${expiresAt}_${nonce}`;
    return { ticket: `${payload}_${sign(payload, secret)}`, expiresAt };
}

function readWebTicket(ticket, secret, now) {
    const match = typeof ticket === 'string' && /^(dw1_(\d{1,16})_(\d{10})_([a-f0-9]{32}))_([A-Za-z0-9_-]{43})$/.exec(ticket);
    if (!match || !crypto.timingSafeEqual(Buffer.from(match[5]), Buffer.from(sign(match[1], secret)))) {
        throw new LoyaltyError('invalid_web_ticket', 403);
    }
    const expiresAt = Number(match[3]);
    if (expiresAt <= Math.floor(now / 1000)) throw new LoyaltyError('expired_web_ticket', 403);
    return { uid: match[2], expiresAt, nonce: match[4] };
}

async function redeemWebTicket(store, ticket, session, now) {
    for (let attempt = 0; attempt < 6; attempt++) {
        const { value, etag } = await store.read(ticket.uid);
        const used = value?.[ticket.nonce];
        if (used) {
            // A retry by the same cart can recover a lost response. Other carts cannot reuse it.
            if (used.session === session) return;
            throw new LoyaltyError('web_ticket_already_used', 409);
        }
        const active = Object.fromEntries(Object.entries(value || {}).filter(([, entry]) => entry.expiresAt > Math.floor(now / 1000)));
        active[ticket.nonce] = { session, expiresAt: ticket.expiresAt };
        if (await store.compareAndSet(ticket.uid, etag, active)) return;
    }
    throw new LoyaltyError('concurrent_update_retry', 409);
}

module.exports = { issueWebTicket, readWebTicket, redeemWebTicket };
