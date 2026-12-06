'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { dedupeEvents, attributeRevenue } = require('./contract');
const {
  SCHEMA_VERSION,
  DEFAULT_SOURCE,
  signZaloCrmEnvelope,
  verifyZaloCrmSignature,
  mapZaloCrmEnvelope,
  ingestSignedZaloCrmWebhook,
  dedupeMappedEvents,
} = require('./zalocrm-mapper');

const CONTEXT = { tenantId: 'tenant-zalo-1', connectionId: 'conn-zalocrm-1' };
const SECRET = 'fixture-zalocrm-webhook-secret-v1';

function buildFixtureEnvelope(overrides = {}) {
  return {
    deliveryId: 'dlv-20261206-001',
    event: 'contact.created',
    occurredAt: '2026-12-06T09:30:00+07:00',
    data: {
      contactId: 'c_9001',
      fullName: 'Nguyen Van A',
      phone: '+84901234567',
      email: 'customer.private@example.com',
      zaloDisplayName: 'Anh A Official',
      address: '123 Le Loi, District 1',
      note: 'Interested in combo pack',
      tags: ['vip', 'facebook-ad'],
    },
    ...overrides,
  };
}

test('verifies HMAC-SHA256 signatures and rejects missing, malformed, wrong-secret, and tampered payloads', () => {
  const rawBody = JSON.stringify(buildFixtureEnvelope());
  const prefixedSig = signZaloCrmEnvelope(rawBody, SECRET);
  const rawHexSig = signZaloCrmEnvelope(rawBody, SECRET, { prefix: false });

  assert.deepEqual(verifyZaloCrmSignature({ rawBody, signature: prefixedSig, secret: SECRET }), {
    ok: true,
    reason: 'verified',
  });
  assert.deepEqual(verifyZaloCrmSignature({ rawBody: Buffer.from(rawBody, 'utf8'), signature: rawHexSig, secret: SECRET }), {
    ok: true,
    reason: 'verified',
  });

  // Missing signature
  assert.deepEqual(verifyZaloCrmSignature({ rawBody, signature: '', secret: SECRET }), {
    ok: false,
    reason: 'missing_signature',
  });
  assert.deepEqual(verifyZaloCrmSignature({ rawBody, signature: undefined, secret: SECRET }), {
    ok: false,
    reason: 'missing_signature',
  });

  // Malformed signature
  assert.deepEqual(verifyZaloCrmSignature({ rawBody, signature: 'sha256=not-hex', secret: SECRET }), {
    ok: false,
    reason: 'malformed_signature',
  });

  // Missing secret or body
  assert.deepEqual(verifyZaloCrmSignature({ rawBody, signature: prefixedSig, secret: '' }), {
    ok: false,
    reason: 'missing_secret',
  });
  assert.deepEqual(verifyZaloCrmSignature({ rawBody: '', signature: prefixedSig, secret: SECRET }), {
    ok: false,
    reason: 'missing_body',
  });

  // Tampered payload
  const tamperedBody = rawBody.replace('c_9001', 'c_9002');
  assert.deepEqual(verifyZaloCrmSignature({ rawBody: tamperedBody, signature: prefixedSig, secret: SECRET }), {
    ok: false,
    reason: 'invalid_signature',
  });

  // Wrong secret
  assert.deepEqual(verifyZaloCrmSignature({ rawBody, signature: prefixedSig, secret: 'wrong-secret' }), {
    ok: false,
    reason: 'invalid_signature',
  });

  // ingestSignedZaloCrmWebhook throws on invalid or missing signature
  assert.throws(
    () => ingestSignedZaloCrmWebhook({ rawBody: tamperedBody, signature: prefixedSig, secret: SECRET, context: CONTEXT }),
    (err) => err.code === 'invalid_signature' && /rejected/.test(err.message)
  );
  assert.throws(
    () => ingestSignedZaloCrmWebhook({ rawBody, signature: null, secret: SECRET, context: CONTEXT }),
    (err) => err.code === 'missing_signature'
  );
});

test('maps contact.created and contact.updated to lead events and strips all PII fields', () => {
  for (const eventName of ['contact.created', 'contact.updated']) {
    const rawBody = JSON.stringify(buildFixtureEnvelope({ event: eventName, deliveryId: `dlv-${eventName}` }));
    const signature = signZaloCrmEnvelope(rawBody, SECRET);
    const result = ingestSignedZaloCrmWebhook({ rawBody, signature, secret: SECRET, context: CONTEXT });

    assert.equal(result.status, 'mapped');
    assert.equal(result.eventName, eventName);
    assert.equal(result.events.length, 1);

    const [lead] = result.events;
    assert.equal(lead.schemaVersion, SCHEMA_VERSION);
    assert.equal(lead.tenantId, CONTEXT.tenantId);
    assert.equal(lead.connectionId, CONTEXT.connectionId);
    assert.equal(lead.eventType, 'lead');
    assert.equal(lead.occurredAt, '2026-12-06T02:30:00.000Z');
    assert.equal(lead.referenceId, 'zalocrm:contact:c_9001');
    assert.equal(lead.source, DEFAULT_SOURCE);
    assert.equal(lead.orderReference, undefined);

    const serialized = JSON.stringify(lead);
    for (const pii of ['Nguyen Van A', '+84901234567', 'customer.private@example.com', 'Anh A Official', '123 Le Loi', 'combo pack']) {
      assert.ok(!serialized.includes(pii), `mapped event must not contain PII: ${pii}`);
    }
    assert.deepEqual(
      Object.keys(lead).sort(),
      ['connectionId', 'eventId', 'eventType', 'occurredAt', 'referenceId', 'schemaVersion', 'source', 'tenantId']
    );
  }
});

test('maps message.received and message.sent to conversation events and strips message body and sender PII', () => {
  for (const eventName of ['message.received', 'message.sent']) {
    const envelope = {
      deliveryId: `dlv-${eventName}`,
      event: eventName,
      occurredAt: '2026-12-06T10:00:00+07:00',
      data: {
        conversationId: 'conv_4401',
        messageId: 'msg_8812',
        senderName: 'Tran Thi B',
        senderPhone: '0988777666',
        senderAvatar: 'https://example.invalid/avatar.jpg',
        text: 'Please ship to 456 Hai Ba Trung and call 0988777666',
        attachments: [{ url: 'https://example.invalid/receipt.png' }],
      },
    };
    const rawBody = JSON.stringify(envelope);
    const signature = signZaloCrmEnvelope(rawBody, SECRET);
    const result = ingestSignedZaloCrmWebhook({ rawBody, signature, secret: SECRET, context: CONTEXT });

    assert.equal(result.status, 'mapped');
    assert.equal(result.events.length, 1);
    const [conv] = result.events;
    assert.equal(conv.eventType, 'conversation');
    assert.equal(conv.referenceId, 'zalocrm:conversation:conv_4401');
    assert.equal(conv.occurredAt, '2026-12-06T03:00:00.000Z');
    assert.equal(conv.orderReference, undefined);

    const serialized = JSON.stringify(conv);
    for (const pii of ['Tran Thi B', '0988777666', 'Hai Ba Trung', 'avatar.jpg', 'receipt.png']) {
      assert.ok(!serialized.includes(pii), `mapped conversation event must not contain PII: ${pii}`);
    }
  }
});

test('emits optional touchpoint only when explicit orderReference is present and reconciles with attributeRevenue', () => {
  const withoutOrder = mapZaloCrmEnvelope({
    deliveryId: 'dlv-no-order',
    event: 'message.received',
    occurredAt: '2026-12-06T03:05:00Z',
    data: {
      conversationId: 'conv_500',
      text: 'Order #ORD-TEXT-ONLY mentioned in free text must not create touchpoint',
    },
  }, CONTEXT);
  assert.equal(withoutOrder.events.length, 1);
  assert.equal(withoutOrder.events[0].eventType, 'conversation');

  const withOrder = mapZaloCrmEnvelope({
    deliveryId: 'dlv-with-order',
    event: 'message.sent',
    occurredAt: '2026-12-06T03:10:00Z',
    data: {
      conversationId: 'conv_500',
      orderReference: 'ORD-2026-9001',
      text: 'Confirmed order for Tran Van C',
    },
  }, CONTEXT);
  assert.equal(withOrder.events.length, 2);
  const [conversation, touchpoint] = withOrder.events;
  assert.equal(conversation.eventType, 'conversation');
  assert.equal(conversation.orderReference, undefined);
  assert.equal(touchpoint.eventType, 'touchpoint');
  assert.equal(touchpoint.orderReference, 'ORD-2026-9001');
  assert.equal(touchpoint.referenceId, 'zalocrm:conversation:conv_500');
  assert.notEqual(conversation.eventId, touchpoint.eventId);

  const attribution = attributeRevenue({
    orders: [
      { canonicalOrderId: 'canon-1', sourceOrderReference: 'ORD-2026-9001', eligibleNetRevenue: 250000, currency: 'VND' },
      { canonicalOrderId: 'canon-2', sourceOrderReference: 'ORD-2026-9002', eligibleNetRevenue: 100000, currency: 'VND' },
    ],
    touchpoints: withOrder.events.filter((e) => e.eventType === 'touchpoint'),
  });
  assert.equal(attribution.allocatedRevenue, 250000);
  assert.equal(attribution.unattributedRevenue, 100000);
  assert.equal(attribution.results[0].touchpointId, touchpoint.eventId);
  assert.equal(attribution.results[0].evidence, 'exact_source_order_reference');
  assert.equal(attribution.results[1].evidence, 'unmatched');
});

test('ignores unsupported ZaloCRM events deterministically without emitting attribution events', () => {
  for (const unsupported of ['session.qr_scanned', 'user.typing', 'campaign.broadcast.completed', 'contact.deleted']) {
    const rawBody = JSON.stringify({
      deliveryId: `dlv-ignore-${unsupported}`,
      event: unsupported,
      occurredAt: '2026-12-06T04:00:00Z',
      data: { raw: 'ignored' },
    });
    const signature = signZaloCrmEnvelope(rawBody, SECRET);
    const result = ingestSignedZaloCrmWebhook({ rawBody, signature, secret: SECRET, context: CONTEXT });
    assert.deepEqual(result, { status: 'ignored', eventName: unsupported, events: [] });
  }
});

test('produces deterministic event IDs, deduplicates identical replays, and rejects conflicting replays', () => {
  const baseEnvelope = buildFixtureEnvelope({
    deliveryId: 'dlv-replay-1',
    event: 'contact.updated',
    occurredAt: '2026-12-06T11:00:00+07:00',
    data: { contactId: 'c_77', fullName: 'Original Name', orderReference: 'ORD-77' },
  });

  // Identical replay (even with different stripped PII text) produces identical normalized events
  const first = mapZaloCrmEnvelope(baseEnvelope, CONTEXT);
  const replayWithDifferentPii = mapZaloCrmEnvelope({
    ...baseEnvelope,
    data: { ...baseEnvelope.data, fullName: 'Updated Display Name', phone: '+84999999999' },
  }, CONTEXT);

  assert.deepEqual(first.events, replayWithDifferentPii.events);
  const deduped = dedupeMappedEvents([first, replayWithDifferentPii]);
  assert.equal(deduped.length, 2);
  assert.equal(dedupeEvents([...first.events, ...replayWithDifferentPii.events]).length, 2);

  // Conflicting replay: same deliveryId, different semantic referenceId -> same eventId, different payload
  const conflictingContact = mapZaloCrmEnvelope({
    ...baseEnvelope,
    data: { contactId: 'c_88', orderReference: 'ORD-77' },
  }, CONTEXT);
  assert.equal(conflictingContact.events[0].eventId, first.events[0].eventId);
  assert.throws(
    () => dedupeMappedEvents([first, conflictingContact]),
    /Conflicting duplicate event/
  );

  // Conflicting replay: same deliveryId, different explicit orderReference -> touchpoint conflict
  const conflictingOrder = mapZaloCrmEnvelope({
    ...baseEnvelope,
    data: { contactId: 'c_77', orderReference: 'ORD-99' },
  }, CONTEXT);
  assert.equal(conflictingOrder.events[1].eventId, first.events[1].eventId);
  assert.throws(
    () => dedupeMappedEvents([first, conflictingOrder]),
    /Conflicting duplicate event/
  );
});

test('enforces strict fixture contract validation (timezone, scope, required IDs, non-empty orderReference)', () => {
  // Rejects timezone-less timestamp
  assert.throws(
    () => mapZaloCrmEnvelope(buildFixtureEnvelope({ occurredAt: '2026-12-06T09:30:00' }), CONTEXT),
    /timezone/
  );

  // Rejects missing context scope
  assert.throws(
    () => mapZaloCrmEnvelope(buildFixtureEnvelope(), { tenantId: 'tenant-only' }),
    /connectionId/
  );

  // Rejects envelope missing contact reference ID
  assert.throws(
    () => mapZaloCrmEnvelope({
      deliveryId: 'dlv-no-id',
      event: 'contact.created',
      occurredAt: '2026-12-06T05:00:00Z',
      data: { fullName: 'No ID' },
    }, CONTEXT),
    /contactId/
  );

  // Rejects empty explicit orderReference
  assert.throws(
    () => mapZaloCrmEnvelope(buildFixtureEnvelope({
      data: { contactId: 'c_1', orderReference: '   ' },
    }), CONTEXT),
    /orderReference/
  );

  // Tenant/connection scope comes solely from trusted context, ignoring any envelope tenantId
  const spoofed = mapZaloCrmEnvelope(buildFixtureEnvelope({
    tenantId: 'tenant-spoofed',
    connectionId: 'conn-spoofed',
  }), CONTEXT);
  assert.equal(spoofed.events[0].tenantId, CONTEXT.tenantId);
  assert.equal(spoofed.events[0].connectionId, CONTEXT.connectionId);
});
