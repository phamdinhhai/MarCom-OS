'use strict';

const crypto = require('node:crypto');
const { normalizeEvent, dedupeEvents } = require('./contract');

const SCHEMA_VERSION = '1.0.0';
const DEFAULT_SOURCE = 'zalocrm';
const SIGNATURE_PREFIX = 'sha256=';

const CONTACT_EVENTS = new Set(['contact.created', 'contact.updated']);
const MESSAGE_EVENTS = new Set(['message.received', 'message.sent']);
const SUPPORTED_EVENTS = new Set([...CONTACT_EVENTS, ...MESSAGE_EVENTS]);

function nonEmptyString(value, name, max = 256) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value.trim();
}

function optionalString(value, max = 256) {
  if (value == null) return undefined;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return undefined;
  return trimmed;
}

function toRawBuffer(rawBody) {
  if (Buffer.isBuffer(rawBody)) {
    if (rawBody.length === 0) throw new TypeError('rawBody must be non-empty');
    return rawBody;
  }
  if (typeof rawBody === 'string') {
    if (rawBody.length === 0) throw new TypeError('rawBody must be non-empty');
    return Buffer.from(rawBody, 'utf8');
  }
  throw new TypeError('rawBody must be a Buffer or UTF-8 string');
}

function parseHexSignature(signature) {
  if (typeof signature !== 'string') return null;
  const trimmed = signature.trim();
  if (!trimmed) return null;
  const hex = trimmed.toLowerCase().startsWith(SIGNATURE_PREFIX)
    ? trimmed.slice(SIGNATURE_PREFIX.length)
    : trimmed;
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  return Buffer.from(hex, 'hex');
}

function signZaloCrmEnvelope(rawBody, secret, { prefix = true } = {}) {
  const secretValue = nonEmptyString(secret, 'secret', 1024);
  const bodyBuf = toRawBuffer(rawBody);
  const digest = crypto.createHmac('sha256', secretValue).update(bodyBuf).digest('hex');
  return prefix ? `${SIGNATURE_PREFIX}${digest}` : digest;
}

function verifyZaloCrmSignature({ rawBody, signature, secret }) {
  if (typeof secret !== 'string' || secret.length === 0) {
    return { ok: false, reason: 'missing_secret' };
  }
  let bodyBuf;
  try {
    bodyBuf = toRawBuffer(rawBody);
  } catch {
    return { ok: false, reason: 'missing_body' };
  }
  if (typeof signature !== 'string' || signature.trim() === '') {
    return { ok: false, reason: 'missing_signature' };
  }
  const provided = parseHexSignature(signature);
  if (!provided) {
    return { ok: false, reason: 'malformed_signature' };
  }
  const expected = crypto.createHmac('sha256', secret).update(bodyBuf).digest();
  if (provided.length !== expected.length) {
    return { ok: false, reason: 'invalid_signature' };
  }
  const valid = crypto.timingSafeEqual(provided, expected);
  return valid ? { ok: true, reason: 'verified' } : { ok: false, reason: 'invalid_signature' };
}

function requireContext(context) {
  if (!context || typeof context !== 'object') {
    throw new TypeError('context with tenantId and connectionId is required');
  }
  return {
    tenantId: nonEmptyString(context.tenantId, 'context.tenantId'),
    connectionId: nonEmptyString(context.connectionId, 'context.connectionId'),
  };
}

function resolveOccurredAt(envelope) {
  const data = envelope && typeof envelope.data === 'object' && envelope.data !== null ? envelope.data : {};
  const candidate = envelope.occurredAt || envelope.timestamp || data.occurredAt || data.timestamp;
  if (typeof candidate !== 'string' || candidate.trim() === '') {
    throw new TypeError('occurredAt must be an ISO timestamp with timezone');
  }
  const date = new Date(candidate);
  if (!Number.isFinite(date.getTime()) || !/[zZ]|[+-]\d\d:\d\d$/.test(candidate)) {
    throw new TypeError('occurredAt must be an ISO timestamp with timezone');
  }
  return date.toISOString();
}

function extractExplicitOrderReference(envelope) {
  const data = envelope && typeof envelope.data === 'object' && envelope.data !== null ? envelope.data : {};
  const meta = data.metadata && typeof data.metadata === 'object' ? data.metadata : {};
  const raw = envelope.orderReference ?? data.orderReference ?? meta.orderReference;
  if (raw == null) return undefined;
  if (typeof raw !== 'string') {
    throw new TypeError('orderReference must be a non-empty string when provided');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 256) {
    throw new TypeError('orderReference must be a non-empty string when provided');
  }
  return trimmed;
}

function extractReferenceId(eventName, envelope) {
  const data = envelope && typeof envelope.data === 'object' && envelope.data !== null ? envelope.data : {};
  if (CONTACT_EVENTS.has(eventName)) {
    const id = optionalString(data.contactId)
      || optionalString(data.leadId)
      || optionalString(data.id)
      || optionalString(envelope.referenceId);
    if (!id) throw new TypeError('contact event requires contactId, leadId, or id');
    return `zalocrm:contact:${id}`;
  }
  if (MESSAGE_EVENTS.has(eventName)) {
    const conversationId = optionalString(data.conversationId) || optionalString(data.threadId);
    const messageId = optionalString(data.messageId) || optionalString(data.id);
    if (conversationId) return `zalocrm:conversation:${conversationId}`;
    if (messageId) return `zalocrm:message:${messageId}`;
    const fallback = optionalString(envelope.referenceId);
    if (fallback) return `zalocrm:conversation:${fallback}`;
    throw new TypeError('message event requires conversationId, threadId, or messageId');
  }
  throw new TypeError(`Unsupported event: ${eventName}`);
}

function buildDeterministicEventId({ eventName, kind, deliveryId, referenceId, occurredAt }) {
  const material = deliveryId
    ? [DEFAULT_SOURCE, SCHEMA_VERSION, eventName, kind, 'delivery', deliveryId].join('|')
    : [DEFAULT_SOURCE, SCHEMA_VERSION, eventName, kind, 'natural', referenceId, occurredAt].join('|');
  const digest = crypto.createHash('sha256').update(material, 'utf8').digest('hex').slice(0, 32);
  return `zalocrm_${kind}_${digest}`;
}

function parseEnvelopeObject(input) {
  if (Buffer.isBuffer(input) || typeof input === 'string') {
    try {
      const parsed = JSON.parse(Buffer.isBuffer(input) ? input.toString('utf8') : input);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new TypeError('ZaloCRM envelope must be a JSON object');
      }
      return parsed;
    } catch (err) {
      if (err instanceof TypeError) throw err;
      throw new TypeError('ZaloCRM envelope must be valid JSON');
    }
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('ZaloCRM envelope must be an object');
  }
  return input;
}

function mapZaloCrmEnvelope(envelopeInput, context) {
  const scope = requireContext(context);
  const envelope = parseEnvelopeObject(envelopeInput);

  const eventName = optionalString(envelope.event || envelope.eventType || envelope.type, 128);
  if (!eventName) {
    throw new TypeError('ZaloCRM envelope must include an event name');
  }

  if (!SUPPORTED_EVENTS.has(eventName)) {
    return { status: 'ignored', eventName, events: [] };
  }

  const occurredAt = resolveOccurredAt(envelope);
  const referenceId = extractReferenceId(eventName, envelope);
  const deliveryId = optionalString(envelope.deliveryId || envelope.webhookId || envelope.eventId, 128);
  const orderReference = extractExplicitOrderReference(envelope);

  const primaryType = CONTACT_EVENTS.has(eventName) ? 'lead' : 'conversation';
  const primaryEventId = buildDeterministicEventId({
    eventName,
    kind: primaryType,
    deliveryId,
    referenceId,
    occurredAt,
  });

  const candidates = [
    normalizeEvent({
      schemaVersion: SCHEMA_VERSION,
      tenantId: scope.tenantId,
      connectionId: scope.connectionId,
      eventId: primaryEventId,
      eventType: primaryType,
      occurredAt,
      referenceId,
      source: DEFAULT_SOURCE,
    }, scope),
  ];

  if (orderReference) {
    const touchpointEventId = buildDeterministicEventId({
      eventName,
      kind: 'touchpoint',
      deliveryId,
      referenceId,
      occurredAt,
    });
    candidates.push(normalizeEvent({
      schemaVersion: SCHEMA_VERSION,
      tenantId: scope.tenantId,
      connectionId: scope.connectionId,
      eventId: touchpointEventId,
      eventType: 'touchpoint',
      occurredAt,
      referenceId,
      source: DEFAULT_SOURCE,
      orderReference,
    }, scope));
  }

  return {
    status: 'mapped',
    eventName,
    events: dedupeEvents(candidates),
  };
}

function ingestSignedZaloCrmWebhook({ rawBody, signature, secret, context }) {
  const verification = verifyZaloCrmSignature({ rawBody, signature, secret });
  if (!verification.ok) {
    const error = new Error(`ZaloCRM webhook signature rejected: ${verification.reason}`);
    error.code = verification.reason;
    throw error;
  }
  return mapZaloCrmEnvelope(rawBody, context);
}

function dedupeMappedEvents(resultsOrEvents) {
  const flattened = [];
  for (const item of resultsOrEvents) {
    if (item && Array.isArray(item.events)) {
      flattened.push(...item.events);
    } else if (item && typeof item === 'object') {
      flattened.push(item);
    }
  }
  return dedupeEvents(flattened);
}

module.exports = {
  SCHEMA_VERSION,
  DEFAULT_SOURCE,
  SUPPORTED_EVENTS,
  signZaloCrmEnvelope,
  verifyZaloCrmSignature,
  mapZaloCrmEnvelope,
  ingestSignedZaloCrmWebhook,
  dedupeMappedEvents,
};
