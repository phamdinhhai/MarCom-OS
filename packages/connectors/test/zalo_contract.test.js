'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');

const {
  OFFICIAL_ZALO_CAPABILITY_CONTRACT,
  computePkceChallenge,
  evaluateZaloReadiness,
  createZaloOAuthAuthorizationUrl,
  exchangeZaloOaCode,
  refreshZaloOaToken,
  createZaloOaReader,
  createZaloBotReader,
  computeZaloOaWebhookSignature,
  verifyZaloOaWebhookSignature,
  verifyAndParseZaloOaWebhookEvent,
  verifyAndParseZaloBotWebhookEvent,
} = require('../social/zalo');

const TENANT_ID = 'tenant-a';
const CONNECTION_ID = 'connection-zalo-1';
const APP_ID = '1234567890123456';
const OA_ID = '9876543210987654';
const BOT_ID = 'bot-official-42';
const CREDENTIAL_REF = 'vault:tenants/tenant-a/zalo/oa-1';
const BOT_CREDENTIAL_REF = 'vault:tenants/tenant-a/zalo/bot-1';
const PKCE_VERIFIER = 'zalo_pkce_verifier_fixture_0123456789abcdefghijklmnopqrstuvwxyz';
const FIXED_NOW_MS = Date.parse('2026-12-06T12:00:00.000Z');

function createFixtureZaloServer(state) {
  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');

    state.requests.push({
      method: request.method,
      path: url.pathname,
      search: url.search,
      headers: {
        secret_key: request.headers.secret_key ?? null,
        access_token: request.headers.access_token ?? null,
        content_type: request.headers['content-type'] ?? null,
      },
      body: rawBody,
    });

    response.setHeader('Content-Type', 'application/json');

    if (state.forceHttpError) {
      response.statusCode = state.forceHttpError.status;
      response.end(JSON.stringify(state.forceHttpError.body ?? { error: -216, message: 'leaked-secret-value' }));
      return;
    }

    if (url.pathname === '/v4/oa/access_token' && request.method === 'POST') {
      if (request.headers.secret_key !== state.appSecret) {
        response.statusCode = 200;
        response.end(JSON.stringify({ error: -213, error_name: 'invalid_secret', message: 'secret rejected ' + state.appSecret }));
        return;
      }
      const form = new URLSearchParams(rawBody);
      if (form.get('grant_type') === 'authorization_code') {
        if (form.get('code') !== 'fixture-auth-code' || form.get('code_verifier') !== PKCE_VERIFIER) {
          response.statusCode = 200;
          response.end(JSON.stringify({ error: -216, message: 'invalid code or verifier' }));
          return;
        }
        response.end(JSON.stringify({
          access_token: 'zalo-oa-access-v1',
          refresh_token: 'zalo-oa-refresh-v1',
          expires_in: '90000',
        }));
        return;
      }
      if (form.get('grant_type') === 'refresh_token') {
        if (form.get('refresh_token') !== 'zalo-oa-refresh-v1') {
          response.statusCode = 200;
          response.end(JSON.stringify({ error: -217, message: 'invalid refresh token' }));
          return;
        }
        response.end(JSON.stringify({
          access_token: 'zalo-oa-access-v2',
          refresh_token: 'zalo-oa-refresh-v2',
          expires_in: '90000',
        }));
        return;
      }
    }

    if (url.pathname === '/v2.0/oa/getoa' && request.method === 'GET') {
      if (request.headers.access_token !== state.accessToken) {
        response.end(JSON.stringify({ error: -216, message: 'Expired token ' + state.accessToken }));
        return;
      }
      response.end(JSON.stringify({
        error: 0,
        message: 'Success',
        data: {
          oa_id: state.returnedOaId ?? OA_ID,
          name: 'MarCom Official OA',
          description: 'Official OA fixture profile',
          is_verified: true,
          oa_type: 2,
          oa_alias: 'marcom_oa',
          cate_name: 'Business',
          num_follower: 1420,
          package_name: 'Nang cao',
          package_valid_through_date: '31/12/2026',
        },
      }));
      return;
    }

    if (url.pathname === '/v3.0/oa/user/getlist' && request.method === 'GET') {
      if (request.headers.access_token !== state.accessToken) {
        response.end(JSON.stringify({ error: -216, message: 'Unauthorized' }));
        return;
      }
      if (state.forceApiError != null) {
        response.end(JSON.stringify({ error: state.forceApiError, message: 'Upstream detail ' + state.accessToken }));
        return;
      }
      const parsed = JSON.parse(url.searchParams.get('data') ?? '{}');
      const all = [{ user_id: '1111222233334444' }, { user_id: '5555666677778888' }, { user_id: '9999000011112222' }];
      const slice = all.slice(parsed.offset ?? 0, (parsed.offset ?? 0) + (parsed.count ?? 25));
      response.end(JSON.stringify({
        error: 0,
        message: 'Success',
        data: { total: all.length, count: slice.length, users: slice },
      }));
      return;
    }

    if (url.pathname === '/v3.0/oa/user/detail' && request.method === 'GET') {
      const parsed = JSON.parse(url.searchParams.get('data') ?? '{}');
      response.end(JSON.stringify({
        error: 0,
        message: 'Success',
        data: {
          user_id: state.returnedUserId ?? parsed.user_id,
          user_id_by_app: '7777888899990000',
          display_name: 'Fixture Follower',
          user_is_follower: true,
          user_last_interaction_date: '06/12/2026',
          tags_and_notes_info: { tag_names: ['vip', 'inbound'] },
        },
      }));
      return;
    }

    if (url.pathname === '/v2.0/oa/quota/message' && request.method === 'GET') {
      response.end(JSON.stringify({
        error: 0,
        message: 'Success',
        data: { remain: 1800, total: 2000, type: 'sub_quota' },
      }));
      return;
    }

    if (url.pathname === '/bot' + encodeURIComponent(state.botToken) + '/getMe' && request.method === 'POST') {
      response.end(JSON.stringify({
        ok: true,
        result: {
          id: state.returnedBotId ?? BOT_ID,
          account_name: 'MarCom Official Bot',
          account_type: 'OFFICIAL_BOT',
          can_join_groups: false,
        },
      }));
      return;
    }

    response.statusCode = 404;
    response.end(JSON.stringify({ error: -201, message: 'Not found' }));
  });
}

test('Zalo capability contract explicitly declares read-only official boundary and BLOCKED_EXTERNAL live status', () => {
  assert.equal(OFFICIAL_ZALO_CAPABILITY_CONTRACT.provider, 'zalo');
  assert.equal(OFFICIAL_ZALO_CAPABILITY_CONTRACT.localOfficialSdkInstalled, false);
  assert.equal(OFFICIAL_ZALO_CAPABILITY_CONTRACT.writeOperationsEnabled, false);
  assert.equal(OFFICIAL_ZALO_CAPABILITY_CONTRACT.liveStatus, 'BLOCKED_EXTERNAL');
  assert.ok(OFFICIAL_ZALO_CAPABILITY_CONTRACT.unofficialTransportsForbidden.includes('zca-js'));
  assert.ok(OFFICIAL_ZALO_CAPABILITY_CONTRACT.unofficialTransportsForbidden.includes('personal-cookie-session'));
  assert.equal(OFFICIAL_ZALO_CAPABILITY_CONTRACT.canonicalOrigins.openApi, 'https://openapi.zalo.me');
  assert.equal(OFFICIAL_ZALO_CAPABILITY_CONTRACT.canonicalOrigins.botApi, 'https://bot-api.zapps.me');
});

test('Zalo readiness evaluates configuration, expiry, revocation, fixture readiness, BLOCKED_EXTERNAL live gate, and forbids cookies/inline secrets', () => {
  const unconfigured = evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
  }, {}, { now: () => FIXED_NOW_MS });
  assert.equal(unconfigured.ready, false);
  assert.equal(unconfigured.state, 'NOT_CONFIGURED');
  assert.ok(unconfigured.missing.includes('credentialRef'));
  assert.ok(unconfigured.missing.includes('appId'));
  assert.ok(unconfigured.missing.includes('config.redirectUri'));
  assert.ok(unconfigured.missing.includes('vault.appSecret'));
  assert.ok(unconfigured.missing.includes('vault.accessToken'));

  // Live official mode is explicitly BLOCKED_EXTERNAL even when config fields are present
  const liveBlocked = evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
    appId: APP_ID,
    oaId: OA_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    provenance: 'live',
  }, {
    redirectUri: 'https://marcom.internal/oauth/zalo/callback',
    hasAppSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(liveBlocked.ready, false);
  assert.equal(liveBlocked.state, 'BLOCKED_EXTERNAL');
  assert.equal(liveBlocked.code, 'BLOCKED_EXTERNAL');
  assert.equal(liveBlocked.localOfficialSdkInstalled, false);
  assert.ok(liveBlocked.blockers.includes('no_local_official_zalo_sdk_installed'));
  assert.ok(liveBlocked.blockers.includes('live_official_zalo_authorization_unverified'));

  // Fixture mode with loopback fixture origin is READY_FIXTURE
  const fixtureReady = evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
    appId: APP_ID,
    oaId: OA_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    provenance: 'fixture',
  }, {
    redirectUri: 'http://127.0.0.1:4173/oauth/zalo/callback',
    fixtureOrigin: 'http://127.0.0.1:4199',
    hasAppSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(fixtureReady.ready, true);
  assert.equal(fixtureReady.state, 'READY_FIXTURE');
  assert.equal(fixtureReady.code, 'OK');
  assert.equal(fixtureReady.credentialRef, CREDENTIAL_REF);

  // Pending, OA selection required, expired, revoked
  const oaSelect = evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
    appId: APP_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    provenance: 'fixture',
  }, {
    redirectUri: 'http://127.0.0.1:4173/oauth/zalo/callback',
    fixtureOrigin: 'http://127.0.0.1:4199',
    hasAppSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(oaSelect.state, 'OA_SELECTION_REQUIRED');

  const expired = evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
    appId: APP_ID,
    oaId: OA_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    expiresAt: '2026-12-06T11:59:59.000Z',
  }, {
    redirectUri: 'https://marcom.internal/oauth/zalo/callback',
    hasAppSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(expired.state, 'EXPIRED');

  const revoked = evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'bot_official',
    botId: BOT_ID,
    credentialRef: BOT_CREDENTIAL_REF,
    status: 'revoked',
    revokedAt: '2026-12-06T10:00:00.000Z',
  }, { hasBotToken: true }, { now: () => FIXED_NOW_MS });
  assert.equal(revoked.state, 'REVOKED');

  // Rejects zca-js personal cookies/sessions and inline secrets in connection metadata
  assert.throws(() => evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
    cookie: 'zpw_sek=stolen',
  }), /Unofficial Zalo personal cookie/);
  assert.throws(() => evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
    transport: 'zca-js',
  }), /Unofficial Zalo personal transport/);
  assert.throws(() => evaluateZaloReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    mode: 'oa_official',
    accessToken: 'raw-secret-not-allowed',
  }), /credentialRef instead of inline secret/);
});

test('Zalo OAuth builds S256 PKCE authorization URL, exchanges code, refreshes token over local fixture, and blocks live origin by default', async (t) => {
  const state = { requests: [], appSecret: 'fixture-app-secret', accessToken: 'zalo-oa-access-v1', botToken: 'fixture-bot-token' };
  const server = createFixtureZaloServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const fixtureOrigin = 'http://127.0.0.1:' + server.address().port;

  const auth = createZaloOAuthAuthorizationUrl({
    appId: APP_ID,
    redirectUri: 'https://marcom.internal/oauth/zalo/callback',
  }, {
    codeVerifier: PKCE_VERIFIER,
    state: 'state_token_0123456789abcdef',
  });
  const parsed = new URL(auth.url);
  assert.equal(parsed.origin, 'https://oauth.zaloapp.com');
  assert.equal(parsed.pathname, '/v4/oa/permission');
  assert.equal(parsed.searchParams.get('app_id'), APP_ID);
  assert.equal(parsed.searchParams.get('code_challenge'), computePkceChallenge(PKCE_VERIFIER));
  assert.equal(parsed.searchParams.get('state'), 'state_token_0123456789abcdef');
  assert.equal(auth.codeChallengeMethod, 'S256');

  // Rejects unofficial non-canonical origin
  assert.throws(() => createZaloOAuthAuthorizationUrl({
    appId: APP_ID,
    redirectUri: 'https://marcom.internal/oauth/zalo/callback',
    oauthOrigin: 'https://evil.example',
  }, { codeVerifier: PKCE_VERIFIER }), /outside official allowlist/);

  // Fail-closed BLOCKED_EXTERNAL on canonical live OAuth origin when allowLiveNetwork is not set
  await assert.rejects(
    exchangeZaloOaCode({ appId: APP_ID, credentialRef: CREDENTIAL_REF }, { appSecret: 'fixture-app-secret' }, 'code', PKCE_VERIFIER),
    (err) => err.code === 'BLOCKED_EXTERNAL',
  );

  // Fixture code exchange & refresh rotation
  const exchanged = await exchangeZaloOaCode(
    { appId: APP_ID, credentialRef: CREDENTIAL_REF, oauthOrigin: fixtureOrigin },
    { appSecret: 'fixture-app-secret' },
    'fixture-auth-code',
    PKCE_VERIFIER,
  );
  assert.equal(exchanged.accessToken, 'zalo-oa-access-v1');
  assert.equal(exchanged.refreshToken, 'zalo-oa-refresh-v1');
  assert.equal(exchanged.expiresIn, 90000);
  assert.equal(exchanged.credentialRef, CREDENTIAL_REF);

  const refreshed = await refreshZaloOaToken(
    { appId: APP_ID, credentialRef: CREDENTIAL_REF, oauthOrigin: fixtureOrigin },
    { appSecret: 'fixture-app-secret', refreshToken: exchanged.refreshToken },
  );
  assert.equal(refreshed.accessToken, 'zalo-oa-access-v2');
  assert.equal(refreshed.refreshToken, 'zalo-oa-refresh-v2');

  // Auth error maps to 42501 without leaking appSecret
  await assert.rejects(
    exchangeZaloOaCode(
      { appId: APP_ID, credentialRef: CREDENTIAL_REF, oauthOrigin: fixtureOrigin },
      { appSecret: 'wrong-secret-xyz' },
      'fixture-auth-code',
      PKCE_VERIFIER,
    ),
    (err) => {
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes('wrong-secret-xyz'));
      assert.ok(!err.message.includes('fixture-app-secret'));
      return true;
    },
  );
});

test('Zalo OA and Bot read-only adapters discover profiles, page followers, classify errors, enforce scope and block live origin by default', async (t) => {
  const state = {
    requests: [],
    appSecret: 'fixture-app-secret',
    accessToken: 'zalo-oa-access-v1',
    botToken: '991122:fixture-bot-secret',
  };
  const server = createFixtureZaloServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const fixtureOrigin = 'http://127.0.0.1:' + server.address().port;

  // Live canonical origin fails closed as BLOCKED_EXTERNAL by default
  assert.throws(
    () => createZaloOaReader(
      { tenantId: TENANT_ID, connectionId: CONNECTION_ID, appId: APP_ID, oaId: OA_ID, credentialRef: CREDENTIAL_REF },
      { credentialRef: CREDENTIAL_REF, accessToken: 'zalo-oa-access-v1' },
    ),
    (err) => err.code === 'BLOCKED_EXTERNAL',
  );
  assert.throws(
    () => createZaloBotReader(
      { tenantId: TENANT_ID, connectionId: CONNECTION_ID, botId: BOT_ID, credentialRef: BOT_CREDENTIAL_REF },
      { credentialRef: BOT_CREDENTIAL_REF, botToken: state.botToken },
    ),
    (err) => err.code === 'BLOCKED_EXTERNAL',
  );

  // Credential ref mismatch rejected
  assert.throws(
    () => createZaloOaReader(
      { tenantId: TENANT_ID, connectionId: CONNECTION_ID, appId: APP_ID, oaId: OA_ID, credentialRef: CREDENTIAL_REF },
      { credentialRef: 'vault:tenants/other/zalo/oa-2', accessToken: 'zalo-oa-access-v1', openApiOrigin: fixtureOrigin },
    ),
    /credentialRef/,
  );

  // OA fixture discovery, follower listing, follower profile, and quota
  const oaReader = createZaloOaReader(
    { tenantId: TENANT_ID, connectionId: CONNECTION_ID, appId: APP_ID, oaId: OA_ID, credentialRef: CREDENTIAL_REF },
    { credentialRef: CREDENTIAL_REF, accessToken: 'zalo-oa-access-v1', openApiOrigin: fixtureOrigin },
  );
  // Read-only surface has no send/write/publish methods
  assert.equal(typeof oaReader.sendMessage, 'undefined');
  assert.equal(typeof oaReader.publish, 'undefined');

  const discovered = await oaReader.discoverProfile();
  assert.equal(discovered.provenance, 'zalo_oa_fixture');
  assert.equal(discovered.profile.oaId, OA_ID);
  assert.equal(discovered.profile.name, 'MarCom Official OA');
  assert.equal(discovered.profile.isVerified, true);
  assert.equal(discovered.profile.numFollower, 1420);

  const page1 = await oaReader.listFollowers({ offset: 0, count: 2 });
  assert.deepEqual(page1.followerIds, ['1111222233334444', '5555666677778888']);
  assert.equal(page1.nextOffset, 2);
  const page2 = await oaReader.listFollowers({ offset: page1.nextOffset, count: 2 });
  assert.deepEqual(page2.followerIds, ['9999000011112222']);
  assert.equal(page2.nextOffset, null);

  const follower = await oaReader.readFollowerProfile('1111222233334444');
  assert.equal(follower.follower.userId, '1111222233334444');
  assert.equal(follower.follower.displayName, 'Fixture Follower');
  assert.deepEqual(follower.follower.tags, ['vip', 'inbound']);

  const quota = await oaReader.readMessageQuota();
  assert.equal(quota.quota.remainingQuota, 1800);
  assert.equal(quota.quota.totalQuota, 2000);

  // OA ID mismatch in upstream response rejected
  state.returnedOaId = '0000111122223333';
  await assert.rejects(oaReader.discoverProfile(), /does not match authorized oaId/);
  state.returnedOaId = null;

  // Rate limit API code (-230) classified without leaking token
  state.forceApiError = -230;
  await assert.rejects(
    oaReader.listFollowers({ offset: 0, count: 1 }),
    (err) => {
      assert.equal(err.category, 'rate_limit');
      assert.ok(!err.message.includes('zalo-oa-access-v1'));
      return true;
    },
  );
  state.forceApiError = null;

  // Bot API fixture discovery
  const botReader = createZaloBotReader(
    { tenantId: TENANT_ID, connectionId: CONNECTION_ID, botId: BOT_ID, credentialRef: BOT_CREDENTIAL_REF },
    { credentialRef: BOT_CREDENTIAL_REF, botToken: state.botToken, botApiOrigin: fixtureOrigin },
  );
  const botDiscovered = await botReader.discoverBot();
  assert.equal(botDiscovered.provenance, 'zalo_bot_fixture');
  assert.equal(botDiscovered.bot.botId, BOT_ID);
  assert.equal(botDiscovered.bot.accountName, 'MarCom Official Bot');
  assert.equal(JSON.stringify(botDiscovered).includes(state.botToken), false);
});

test('Zalo OA and Bot webhook validation enforces strict signature/secret token, replay window, OA scope, and allowlisted events', () => {
  const route = {
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    appId: APP_ID,
    oaId: OA_ID,
    oaSecretKey: 'fixture-oa-webhook-secret-key',
  };
  const payload = {
    app_id: APP_ID,
    oa_id: OA_ID,
    event_name: 'user_send_text',
    timestamp: String(FIXED_NOW_MS - 10_000),
    sender: { id: '1111222233334444' },
    recipient: { id: OA_ID },
    message: { msg_id: 'msg-001', text: 'hello' },
  };
  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const signature = computeZaloOaWebhookSignature(APP_ID, rawBody, payload.timestamp, route.oaSecretKey);
  assert.equal(verifyZaloOaWebhookSignature(APP_ID, rawBody, payload.timestamp, route.oaSecretKey, signature), true);

  const event = verifyAndParseZaloOaWebhookEvent(rawBody, signature, route, { now: () => FIXED_NOW_MS });
  assert.equal(event.tenantId, TENANT_ID);
  assert.equal(event.oaId, OA_ID);
  assert.equal(event.eventName, 'user_send_text');
  assert.equal(event.actorUserId, '1111222233334444');
  assert.equal(event.messageId, 'msg-001');
  assert.equal(event.dedupKey, `zalo_oa:${OA_ID}:user_send_text:msg-001`);

  // Tampered body rejected with 42501
  const tampered = Buffer.from(JSON.stringify({ ...payload, message: { msg_id: 'msg-001', text: 'tampered' } }), 'utf8');
  assert.throws(
    () => verifyAndParseZaloOaWebhookEvent(tampered, signature, route, { now: () => FIXED_NOW_MS }),
    (err) => err.code === '42501',
  );

  // Stale replay timestamp rejected
  assert.throws(
    () => verifyAndParseZaloOaWebhookEvent(rawBody, signature, route, { now: () => FIXED_NOW_MS + 400_000 }),
    /replay window/,
  );

  // Cross-OA payload rejected with 42501
  const otherOaPayload = { ...payload, oa_id: '4444555566667777', recipient: { id: '4444555566667777' } };
  const otherOaRaw = Buffer.from(JSON.stringify(otherOaPayload), 'utf8');
  const otherOaSig = computeZaloOaWebhookSignature(APP_ID, otherOaRaw, otherOaPayload.timestamp, route.oaSecretKey);
  assert.throws(
    () => verifyAndParseZaloOaWebhookEvent(otherOaRaw, otherOaSig, route, { now: () => FIXED_NOW_MS }),
    (err) => err.code === '42501',
  );

  // Unallowlisted event name rejected
  const badEventPayload = { ...payload, event_name: 'admin_delete_oa' };
  const badEventRaw = Buffer.from(JSON.stringify(badEventPayload), 'utf8');
  const badEventSig = computeZaloOaWebhookSignature(APP_ID, badEventRaw, badEventPayload.timestamp, route.oaSecretKey);
  assert.throws(
    () => verifyAndParseZaloOaWebhookEvent(badEventRaw, badEventSig, route, { now: () => FIXED_NOW_MS }),
    /Unsupported Zalo OA webhook event/,
  );

  // Bot webhook secret token validation
  const botRoute = {
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    botId: BOT_ID,
    webhookSecretToken: 'bot_secret_token_fixture_123456',
  };
  const botRaw = Buffer.from(JSON.stringify({
    event_name: 'message.text.received',
    message: {
      message_id: 'bot-msg-99',
      date: FIXED_NOW_MS,
      chat: { id: 'chat-777' },
      from: { id: 'user-555' },
      text: 'ping',
    },
  }), 'utf8');
  const botEvent = verifyAndParseZaloBotWebhookEvent(botRaw, botRoute.webhookSecretToken, botRoute);
  assert.equal(botEvent.botId, BOT_ID);
  assert.equal(botEvent.eventName, 'message.text.received');
  assert.equal(botEvent.chatId, 'chat-777');
  assert.equal(botEvent.dedupKey, `zalo_bot:${BOT_ID}:message.text.received:bot-msg-99`);

  assert.throws(
    () => verifyAndParseZaloBotWebhookEvent(botRaw, 'wrong_secret_token_9999', botRoute),
    (err) => err.code === '42501',
  );
});
