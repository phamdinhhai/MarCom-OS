'use strict';

const EVENT_TYPES = new Set(['lead', 'conversation', 'touchpoint', 'order', 'payment']);

function text(value, name, max = 256) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
}

function occurredAt(value) {
  const date = new Date(value);
  if (typeof value !== 'string' || !Number.isFinite(date.getTime()) || !/[zZ]|[+-]\d\d:\d\d$/.test(value)) {
    throw new TypeError('occurredAt must be an ISO timestamp with timezone');
  }
  return date.toISOString();
}

function normalizeEvent(event, context) {
  if (!event || event.schemaVersion !== '1.0.0') throw new TypeError('Unsupported event schema');
  if (!context || event.tenantId !== context.tenantId || event.connectionId !== context.connectionId) {
    throw new TypeError('Event scope does not match the connection');
  }
  const normalized = {
    schemaVersion: event.schemaVersion,
    tenantId: text(event.tenantId, 'tenantId'),
    connectionId: text(event.connectionId, 'connectionId'),
    eventId: text(event.eventId, 'eventId'),
    eventType: text(event.eventType, 'eventType'),
    occurredAt: occurredAt(event.occurredAt),
    referenceId: text(event.referenceId, 'referenceId'),
  };
  if (!EVENT_TYPES.has(normalized.eventType)) throw new TypeError('Unsupported event type');
  if (event.source) normalized.source = text(event.source, 'source');
  if (event.orderReference) normalized.orderReference = text(event.orderReference, 'orderReference');
  if (event.paymentStatus) normalized.paymentStatus = text(event.paymentStatus, 'paymentStatus');
  if (event.currency) normalized.currency = text(event.currency, 'currency', 3);
  if (event.amount != null) {
    if (!Number.isFinite(Number(event.amount)) || Number(event.amount) < 0) throw new TypeError('amount must be non-negative');
    normalized.amount = String(event.amount);
  }
  return normalized;
}

function dedupeEvents(events) {
  const seen = new Map();
  for (const event of events) {
    const key = `${event.tenantId}:${event.connectionId}:${event.eventId}`;
    const prior = seen.get(key);
    if (prior && JSON.stringify(prior) !== JSON.stringify(event)) throw new TypeError('Conflicting duplicate event');
    seen.set(key, event);
  }
  return [...seen.values()];
}

function attributeRevenue({ orders, touchpoints, modelVersion = 'last-exact-order-reference-v1' }) {
  const uniqueOrders = new Map();
  for (const order of orders) {
    if (!order.canonicalOrderId) throw new TypeError('canonicalOrderId is required');
    if (!uniqueOrders.has(order.canonicalOrderId)) uniqueOrders.set(order.canonicalOrderId, order);
  }
  const results = [];
  let allocated = 0;
  for (const order of uniqueOrders.values()) {
    const eligible = Number(order.eligibleNetRevenue);
    if (!Number.isFinite(eligible) || eligible < 0) throw new TypeError('eligibleNetRevenue must be non-negative');
    const matches = touchpoints.filter(point => point.orderReference === order.sourceOrderReference);
    const selected = matches.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0];
    if (selected) {
      allocated += eligible;
      results.push({ canonicalOrderId: order.canonicalOrderId, touchpointId: selected.eventId,
        allocatedRevenue: eligible, currency: order.currency, modelVersion, evidence: 'exact_source_order_reference' });
    } else {
      results.push({ canonicalOrderId: order.canonicalOrderId, touchpointId: null,
        allocatedRevenue: 0, unattributedRevenue: eligible, currency: order.currency, modelVersion, evidence: 'unmatched' });
    }
  }
  return { modelVersion, results, allocatedRevenue: allocated,
    unattributedRevenue: results.reduce((sum, row) => sum + (row.unattributedRevenue || 0), 0) };
}

module.exports = { EVENT_TYPES, normalizeEvent, dedupeEvents, attributeRevenue };
