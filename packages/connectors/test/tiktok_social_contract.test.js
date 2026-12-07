'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');

const {
  OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT,
  ALLOWED_READ_SCOPES,
  ALLOWED_PROFILE_FIELDS,
  ALLOWED_VIDEO_FIELDS,
  ALLOWED_TIKTOK_SOCIAL_WEBHOOK_EVENTS,
  generatePkceVerifier,
  computePkceChallenge,
  evaluateTikTokSocialReadiness,
  createTikTokSocialOAuthAuthorizationUrl,
  exchangeTikTokSocialCode,
  refreshTikTokSocialToken,
  createTikTokSocialReader,
  computeTikTokWebhookSignature,
  verifyTikTokWebhookSignature,
  verifyAndParseTikTokSocialWebhookEvent,
} = require('../social/tiktok');

const TENANT_ID = 'tenant-a';
const CONNECTION_ID = 'connection-tiktok-social-1';
const CLIENT_KEY = 'aw_fixture_client_key_01';
const OPEN_ID = 'open_id_fixture_creator_01';
const CREDENTIAL_REF = 'vault:tenants/tenant-a/tiktok-social/creator-1';
const PKCE_VERIFIER = 'tiktok_pkce_verifier_fixture_0123456789abcdefghijklmnopqrstuvwxyz';
const FIXED_NOW_MS = Date.parse('2026-12-07T12:00:00.000Z');
const FIXED_NOW_SEC = Math.floor(FIXED_NOW_MS / 1000);

function createFixtureTikTokServer(state) {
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
        authorization: request.headers.authorization ?? null,
        content_type: request.headers['content-type'] ?? null,
      },
      body: rawBody,
    });

    response.setHeader('Content-Type', 'application/json');

    if (state.forceHttpError) {
      response.statusCode = state.forceHttpError.status;
      if (state.forceHttpError.rawText != null) {
        response.setHeader('Content-Type', 'text/plain');
        response.end(state.forceHttpError.rawText);
      } else {
        response.end(JSON.stringify(state.forceHttpError.body ?? {
          error: { code: 'access_token_invalid', message: 'leaked-token-' + state.accessToken },
        }));
      }
      return;
    }

    if (url.pathname === '/v2/oauth/token/' && request.method === 'POST') {
      const form = new URLSearchParams(rawBody);
      if (form.get('client_secret') !== state.clientSecret) {
        response.statusCode = 401;
        response.end(JSON.stringify({
          error: 'invalid_client',
          error_description: 'Rejected secret ' + form.get('client_secret'),
        }));
        return;
      }
      if (form.get('grant_type') === 'authorization_code') {
        if (form.get('code') !== 'fixture-auth-code' || form.get('code_verifier') !== PKCE_VERIFIER) {
          response.statusCode = 200;
          response.end(JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Invalid code or verifier ' + form.get('client_secret'),
          }));
          return;
        }
        response.end(JSON.stringify({
          open_id: OPEN_ID,
          scope: 'user.info.basic,user.info.stats,video.list',
          access_token: 'tt-social-access-v1',
          expires_in: 86400,
          refresh_token: 'tt-social-refresh-v1',
          refresh_expires_in: 31536000,
          token_type: 'Bearer',
        }));
        return;
      }
      if (form.get('grant_type') === 'refresh_token') {
        if (form.get('refresh_token') !== 'tt-social-refresh-v1') {
          response.statusCode = 200;
          response.end(JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Expired refresh token',
          }));
          return;
        }
        response.end(JSON.stringify({
          open_id: OPEN_ID,
          scope: 'user.info.basic,user.info.stats,video.list',
          access_token: 'tt-social-access-v2',
          expires_in: 86400,
          refresh_token: 'tt-social-refresh-v2',
          refresh_expires_in: 31536000,
          token_type: 'Bearer',
        }));
        return;
      }
    }

    if (request.headers.authorization !== 'Bearer ' + state.accessToken) {
      response.statusCode = 401;
      response.end(JSON.stringify({
        error: {
          code: 'access_token_invalid',
          message: 'Bearer rejected: ' + (request.headers.authorization ?? ''),
        },
      }));
      return;
    }

    if (state.forceApiError != null) {
      response.statusCode = 200;
      response.end(JSON.stringify({
        error: {
          code: state.forceApiError,
          message: 'Upstream sensitive detail ' + state.accessToken,
        },
      }));
      return;
    }

    if (url.pathname === '/v2/user/info/' && request.method === 'GET') {
      response.end(JSON.stringify({
        data: {
          user: {
            open_id: state.returnedOpenId ?? OPEN_ID,
            union_id: 'union_fixture_01',
            display_name: 'MarCom Official Creator',
            username: 'marcom_official',
            avatar_url: 'https://p16-sign.tiktokcdn.com/avatar.jpg',
            bio_description: 'Official brand channel',
            profile_deep_link: 'https://www.tiktok.com/@marcom_official',
            is_verified: true,
            follower_count: 15200,
            following_count: 42,
            likes_count: 340500,
            video_count: 88,
          },
        },
        error: { code: 'ok', message: '' },
      }));
      return;
    }

    if (url.pathname === '/v2/video/list/' && request.method === 'POST') {
      const parsed = JSON.parse(rawBody || '{}');
      const allVideos = [
        {
          id: '7300000000000000001',
          create_time: 1733500000,
          title: 'Launch Teaser',
          video_description: 'Organic launch video #marcom',
          duration: 32,
          width: 1080,
          height: 1920,
          share_url: 'https://www.tiktok.com/@marcom_official/video/7300000000000000001',
          cover_image_url: 'https://p16-sign.tiktokcdn.com/v1.jpg',
          like_count: 1200,
          comment_count: 45,
          share_count: 18,
          view_count: 25400,
        },
        {
          id: '7300000000000000002',
          create_time: 1733510000,
          title: 'Product Walkthrough',
          video_description: 'How to use feature X',
          duration: 60,
          share_url: 'https://www.tiktok.com/@marcom_official/video/7300000000000000002',
          like_count: 420,
          view_count: null,
        },
        {
          id: '7300000000000000003',
          create_time: 1733520000,
          title: 'Behind the Scenes',
          duration: 18,
          like_count: 890,
          comment_count: 12,
          share_count: 5,
          view_count: 9100,
        },
      ];
      const start = parsed.cursor ?? 0;
      const maxCount = parsed.max_count ?? 20;
      const slice = allVideos.slice(start, start + maxCount);
      const nextCursor = start + slice.length;
      const hasMore = nextCursor < allVideos.length;
      response.end(JSON.stringify({
        data: {
          videos: slice,
          cursor: hasMore ? nextCursor : 0,
          has_more: hasMore,
        },
        error: { code: 'ok', message: '' },
      }));
      return;
    }

    if (url.pathname === '/v2/video/query/' && request.method === 'POST') {
      const parsed = JSON.parse(rawBody || '{}');
      const requestedIds = parsed.filters?.video_ids ?? [];
      if (state.injectUnexpectedVideoId) {
        response.end(JSON.stringify({
          data: {
            videos: [{ id: '9999999999999999999', title: 'Unrequested video' }],
          },
          error: { code: 'ok', message: '' },
        }));
        return;
      }
      const catalog = new Map([
        ['7300000000000000001', { id: '7300000000000000001', create_time: 1733500000, title: 'Launch Teaser', view_count: 25400, like_count: 1200 }],
        ['7300000000000000003', { id: '7300000000000000003', create_time: 1733520000, title: 'Behind the Scenes', view_count: 9100, like_count: 890 }],
      ]);
      const matched = requestedIds.map(id => catalog.get(id)).filter(Boolean);
      response.end(JSON.stringify({
        data: { videos: matched },
        error: { code: 'ok', message: '' },
      }));
      return;
    }

    response.statusCode = 404;
    response.end(JSON.stringify({ error: { code: 'not_found', message: 'Not found' } }));
  });
}

test('TikTok Social capability contract declares read-only Display API v2 boundary and BLOCKED_EXTERNAL live status', () => {
  assert.equal(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.provider, 'tiktok_social');
  assert.equal(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.apiSurface, 'official_display_api_v2_readonly');
  assert.equal(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.localOfficialSdkInstalled, false);
  assert.equal(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.writeOperationsEnabled, false);
  assert.equal(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.liveStatus, 'BLOCKED_EXTERNAL');
  assert.equal(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.canonicalOrigins.oauthAuthorize, 'https://www.tiktok.com');
  assert.equal(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.canonicalOrigins.openApi, 'https://open.tiktokapis.com');
  assert.ok(OFFICIAL_TIKTOK_SOCIAL_CAPABILITY_CONTRACT.unofficialTransportsForbidden.includes('tiktok-cookie-session'));
  assert.ok(ALLOWED_READ_SCOPES.has('user.info.basic'));
  assert.ok(ALLOWED_READ_SCOPES.has('video.list'));
  assert.equal(ALLOWED_READ_SCOPES.has('video.publish'), false);
  assert.ok(ALLOWED_PROFILE_FIELDS.has('follower_count'));
  assert.ok(ALLOWED_VIDEO_FIELDS.has('view_count'));
  assert.ok(ALLOWED_TIKTOK_SOCIAL_WEBHOOK_EVENTS.has('authorization.removed'));
});

test('TikTok Social readiness fails closed across unconfigured, live BLOCKED_EXTERNAL, fixture ready, account selection, expiry, revocation, and rejects cookies/inline secrets', () => {
  const unconfigured = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
  }, {}, { now: () => FIXED_NOW_MS });
  assert.equal(unconfigured.ready, false);
  assert.equal(unconfigured.state, 'NOT_CONFIGURED');
  assert.ok(unconfigured.missing.includes('credentialRef'));
  assert.ok(unconfigured.missing.includes('clientKey'));
  assert.ok(unconfigured.missing.includes('config.redirectUri'));
  assert.ok(unconfigured.missing.includes('vault.clientSecret'));
  assert.ok(unconfigured.missing.includes('vault.accessToken'));

  // Live provenance always fails closed as BLOCKED_EXTERNAL
  const liveBlocked = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    openId: OPEN_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    provenance: 'live',
  }, {
    redirectUri: 'https://marcom.internal/oauth/tiktok-social/callback',
    hasClientSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(liveBlocked.ready, false);
  assert.equal(liveBlocked.state, 'BLOCKED_EXTERNAL');
  assert.equal(liveBlocked.code, 'BLOCKED_EXTERNAL');
  assert.ok(liveBlocked.blockers.includes('no_local_official_tiktok_social_sdk_installed'));
  assert.ok(liveBlocked.blockers.includes('live_official_tiktok_social_authorization_unverified'));

  // Fixture mode requires loopback fixtureOrigin to be READY_FIXTURE
  const nonLoopbackFixture = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    openId: OPEN_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    provenance: 'fixture',
  }, {
    redirectUri: 'http://127.0.0.1:4173/oauth/tiktok-social/callback',
    fixtureOrigin: 'https://evil.example',
    hasClientSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(nonLoopbackFixture.ready, false);
  assert.equal(nonLoopbackFixture.state, 'BLOCKED_EXTERNAL');

  const fixtureReady = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    openId: OPEN_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    provenance: 'fixture',
  }, {
    redirectUri: 'http://127.0.0.1:4173/oauth/tiktok-social/callback',
    fixtureOrigin: 'http://127.0.0.1:4299',
    hasClientSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(fixtureReady.ready, true);
  assert.equal(fixtureReady.state, 'READY_FIXTURE');
  assert.equal(fixtureReady.code, 'OK');
  assert.equal(fixtureReady.credentialRef, CREDENTIAL_REF);

  // Account selection required when openId absent
  const accountSelect = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    provenance: 'fixture',
  }, {
    redirectUri: 'http://127.0.0.1:4173/oauth/tiktok-social/callback',
    fixtureOrigin: 'http://127.0.0.1:4299',
    hasClientSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(accountSelect.ready, false);
  assert.equal(accountSelect.state, 'ACCOUNT_SELECTION_REQUIRED');

  // Pending, expired, revoked, invalid status
  const pending = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    openId: OPEN_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'pending',
  }, {
    redirectUri: 'https://marcom.internal/oauth/tiktok-social/callback',
    hasClientSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(pending.state, 'PENDING_ACTIVATION');

  const expired = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    openId: OPEN_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'active',
    expiresAt: '2026-12-07T11:59:59.000Z',
  }, {
    redirectUri: 'https://marcom.internal/oauth/tiktok-social/callback',
    hasClientSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(expired.state, 'EXPIRED');

  const revoked = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    openId: OPEN_ID,
    credentialRef: CREDENTIAL_REF,
    status: 'revoked',
    revokedAt: '2026-12-07T10:00:00.000Z',
  }, {
    redirectUri: 'https://marcom.internal/oauth/tiktok-social/callback',
    hasClientSecret: true,
    hasAccessToken: true,
  }, { now: () => FIXED_NOW_MS });
  assert.equal(revoked.state, 'REVOKED');

  const invalidStatus = evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    status: 'hijacked',
  });
  assert.equal(invalidStatus.state, 'INVALID_STATUS');

  // Rejects cookies, unofficial transport, and inline secrets
  assert.throws(() => evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    sessionid: 'stolen-browser-cookie',
  }), /Unofficial TikTok cookie/);
  assert.throws(() => evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    transport: 'playwright-scrape',
  }), /Unofficial TikTok transport/);
  assert.throws(() => evaluateTikTokSocialReadiness({
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    accessToken: 'raw-secret-not-allowed',
  }), /credentialRef instead of inline secret/);
});

test('TikTok Social S256 PKCE helpers, authorization URL, loopback OAuth exchange/refresh, origin validation, and error sanitization', async (t) => {
  const generatedVerifier = generatePkceVerifier(48);
  assert.ok(generatedVerifier.length >= 43 && generatedVerifier.length <= 128);
  assert.match(generatedVerifier, /^[A-Za-z0-9_-]+$/);
  const generatedChallenge = computePkceChallenge(generatedVerifier);
  assert.match(generatedChallenge, /^[A-Za-z0-9_-]{43}$/);
  assert.throws(() => generatePkceVerifier(16), /byteLength/);
  assert.throws(() => computePkceChallenge('too-short'), /code_verifier/);

  const auth = createTikTokSocialOAuthAuthorizationUrl({
    clientKey: CLIENT_KEY,
    redirectUri: 'https://marcom.internal/oauth/tiktok-social/callback',
  }, {
    codeVerifier: PKCE_VERIFIER,
    state: 'tiktok_state_token_0123456789abcdef',
    scopes: ['user.info.basic', 'user.info.profile', 'video.list'],
  });
  const parsed = new URL(auth.url);
  assert.equal(parsed.origin, 'https://www.tiktok.com');
  assert.equal(parsed.pathname, '/v2/auth/authorize/');
  assert.equal(parsed.searchParams.get('client_key'), CLIENT_KEY);
  assert.equal(parsed.searchParams.get('response_type'), 'code');
  assert.equal(parsed.searchParams.get('scope'), 'user.info.basic,user.info.profile,video.list');
  assert.equal(parsed.searchParams.get('code_challenge'), computePkceChallenge(PKCE_VERIFIER));
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('state'), 'tiktok_state_token_0123456789abcdef');

  // Rejects write scopes and non-canonical origins
  assert.throws(() => createTikTokSocialOAuthAuthorizationUrl({
    clientKey: CLIENT_KEY,
    redirectUri: 'https://marcom.internal/oauth/tiktok-social/callback',
  }, {
    codeVerifier: PKCE_VERIFIER,
    state: 'tiktok_state_token_0123456789abcdef',
    scopes: ['user.info.basic', 'video.publish'],
  }), /outside read-only allowlist/);

  assert.throws(() => createTikTokSocialOAuthAuthorizationUrl({
    clientKey: CLIENT_KEY,
    redirectUri: 'https://marcom.internal/oauth/tiktok-social/callback',
    oauthOrigin: 'https://evil.example',
  }, {
    codeVerifier: PKCE_VERIFIER,
    state: 'tiktok_state_token_0123456789abcdef',
  }), /outside official allowlist/);

  // Fail-closed BLOCKED_EXTERNAL on canonical live OAuth token endpoint
  await assert.rejects(
    exchangeTikTokSocialCode(
      { clientKey: CLIENT_KEY, credentialRef: CREDENTIAL_REF, redirectUri: 'https://marcom.internal/cb' },
      { clientSecret: 'fixture-client-secret' },
      'fixture-auth-code',
      PKCE_VERIFIER,
    ),
    (err) => err.code === 'BLOCKED_EXTERNAL',
  );

  // Loopback fixture OAuth code exchange and token refresh
  const state = { requests: [], clientSecret: 'fixture-client-secret', accessToken: 'tt-social-access-v1' };
  const server = createFixtureTikTokServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const fixtureOrigin = 'http://127.0.0.1:' + server.address().port;

  const exchanged = await exchangeTikTokSocialCode(
    {
      clientKey: CLIENT_KEY,
      credentialRef: CREDENTIAL_REF,
      redirectUri: 'http://127.0.0.1:4173/cb',
      openApiOrigin: fixtureOrigin,
    },
    { clientSecret: 'fixture-client-secret' },
    'fixture-auth-code',
    PKCE_VERIFIER,
  );
  assert.equal(exchanged.openId, OPEN_ID);
  assert.equal(exchanged.accessToken, 'tt-social-access-v1');
  assert.equal(exchanged.refreshToken, 'tt-social-refresh-v1');
  assert.equal(exchanged.expiresIn, 86400);
  assert.equal(exchanged.credentialRef, CREDENTIAL_REF);
  assert.deepEqual(exchanged.grantedScopes, ['user.info.basic', 'user.info.stats', 'video.list']);

  const refreshed = await refreshTikTokSocialToken(
    { clientKey: CLIENT_KEY, credentialRef: CREDENTIAL_REF, openApiOrigin: fixtureOrigin },
    { clientSecret: 'fixture-client-secret', refreshToken: exchanged.refreshToken },
  );
  assert.equal(refreshed.accessToken, 'tt-social-access-v2');
  assert.equal(refreshed.refreshToken, 'tt-social-refresh-v2');

  // Auth failure (HTTP 401 & JSON error) maps to 42501 without leaking clientSecret
  await assert.rejects(
    exchangeTikTokSocialCode(
      {
        clientKey: CLIENT_KEY,
        credentialRef: CREDENTIAL_REF,
        redirectUri: 'http://127.0.0.1:4173/cb',
        openApiOrigin: fixtureOrigin,
      },
      { clientSecret: 'wrong-secret-xyz' },
      'fixture-auth-code',
      PKCE_VERIFIER,
    ),
    (err) => {
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes('wrong-secret-xyz'));
      assert.ok(!err.message.includes('fixture-client-secret'));
      return true;
    },
  );
});

test('TikTok Social reader performs bounded profile/videos/query reads, enforces scope/credentialRef/budget, and sanitizes auth/rate-limit errors', async (t) => {
  const state = { requests: [], clientSecret: 'fixture-client-secret', accessToken: 'tt-social-access-v1' };
  const server = createFixtureTikTokServer(state);
  t.after(() => new Promise(resolve => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const fixtureOrigin = 'http://127.0.0.1:' + server.address().port;

  // Live canonical origin fails closed as BLOCKED_EXTERNAL by default
  assert.throws(
    () => createTikTokSocialReader(
      { tenantId: TENANT_ID, connectionId: CONNECTION_ID, clientKey: CLIENT_KEY, openId: OPEN_ID, credentialRef: CREDENTIAL_REF },
      { credentialRef: CREDENTIAL_REF, accessToken: 'tt-social-access-v1' },
    ),
    (err) => err.code === 'BLOCKED_EXTERNAL',
  );

  // Disallowed origin rejected
  assert.throws(
    () => createTikTokSocialReader(
      { tenantId: TENANT_ID, connectionId: CONNECTION_ID, clientKey: CLIENT_KEY, openId: OPEN_ID, credentialRef: CREDENTIAL_REF },
      { credentialRef: CREDENTIAL_REF, accessToken: 'tt-social-access-v1', openApiOrigin: 'https://evil.example' },
    ),
    /outside official allowlist/,
  );

  // Loopback rejected when allowLoopbackFixture is false
  assert.throws(
    () => createTikTokSocialReader(
      { tenantId: TENANT_ID, connectionId: CONNECTION_ID, clientKey: CLIENT_KEY, openId: OPEN_ID, credentialRef: CREDENTIAL_REF },
      { credentialRef: CREDENTIAL_REF, accessToken: 'tt-social-access-v1', openApiOrigin: fixtureOrigin },
      { allowLoopbackFixture: false },
    ),
    /outside official allowlist/,
  );

  // credentialRef mismatch rejected
  assert.throws(
    () => createTikTokSocialReader(
      { tenantId: TENANT_ID, connectionId: CONNECTION_ID, clientKey: CLIENT_KEY, openId: OPEN_ID, credentialRef: CREDENTIAL_REF },
      { credentialRef: 'vault:tenants/other/tiktok-social/creator-2', accessToken: 'tt-social-access-v1', openApiOrigin: fixtureOrigin },
    ),
    /credentialRef/,
  );

  const reader = createTikTokSocialReader(
    { tenantId: TENANT_ID, connectionId: CONNECTION_ID, clientKey: CLIENT_KEY, openId: OPEN_ID, credentialRef: CREDENTIAL_REF },
    { credentialRef: CREDENTIAL_REF, accessToken: 'tt-social-access-v1', openApiOrigin: fixtureOrigin },
    { maxRequests: 12 },
  );

  // Read-only surface has no publish/post/write methods
  assert.equal(typeof reader.publishVideo, 'undefined');
  assert.equal(typeof reader.postVideo, 'undefined');
  assert.equal(typeof reader.deleteVideo, 'undefined');

  // Bounded profile read
  const profileResult = await reader.readProfile({ fields: ['display_name', 'username', 'follower_count'] });
  assert.equal(profileResult.provenance, 'tiktok_social_fixture');
  assert.equal(profileResult.profile.openId, OPEN_ID);
  assert.equal(profileResult.profile.displayName, 'MarCom Official Creator');
  assert.equal(profileResult.profile.username, 'marcom_official');
  assert.equal(profileResult.profile.followerCount, 15200);
  assert.equal(profileResult.profile.isVerified, true);

  // Bounded paged video list read (missing metrics remain null, never coerced to 0)
  const page1 = await reader.listVideos({ maxCount: 2 });
  assert.equal(page1.videos.length, 2);
  assert.equal(page1.videos[0].id, '7300000000000000001');
  assert.equal(page1.videos[0].viewCount, 25400);
  assert.equal(page1.videos[1].id, '7300000000000000002');
  assert.equal(page1.videos[1].viewCount, null);
  assert.equal(page1.videos[1].commentCount, null);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.nextCursor, 2);

  const page2 = await reader.listVideos({ cursor: page1.nextCursor, maxCount: 2 });
  assert.equal(page2.videos.length, 1);
  assert.equal(page2.videos[0].id, '7300000000000000003');
  assert.equal(page2.hasMore, false);
  assert.equal(page2.nextCursor, null);

  // Bounded video query read
  const queried = await reader.queryVideos({
    videoIds: ['7300000000000000001', '7300000000000000003', '7300000000000000001'],
  });
  assert.equal(queried.videos.length, 2);
  assert.deepEqual(queried.videos.map(v => v.id), ['7300000000000000001', '7300000000000000003']);

  // Bounds validation on maxCount, videoIds, and disallowed fields
  await assert.rejects(reader.listVideos({ maxCount: 21 }), /maxCount/);
  await assert.rejects(reader.listVideos({ maxCount: 0 }), /maxCount/);
  await assert.rejects(reader.queryVideos({ videoIds: [] }), /videoIds/);
  await assert.rejects(
    reader.queryVideos({ videoIds: Array.from({ length: 21 }, (_, idx) => String(7300000000000000000 + idx)) }),
    /videoIds/,
  );
  await assert.rejects(reader.readProfile({ fields: ['secret_field'] }), /disallowed field/);
  await assert.rejects(reader.listVideos({ fields: ['private_secret'] }), /disallowed field/);

  // Upstream open_id mismatch rejected
  state.returnedOpenId = 'open_id_other_creator';
  await assert.rejects(reader.readProfile(), /does not match authorized openId/);
  state.returnedOpenId = null;

  // Upstream unrequested video ID in queryVideos rejected
  state.injectUnexpectedVideoId = true;
  await assert.rejects(reader.queryVideos({ videoIds: ['7300000000000000001'] }), /unrequested video ID/);
  state.injectUnexpectedVideoId = false;

  // JSON error envelope: rate limit classified without leaking token
  state.forceApiError = 'rate_limit_exceeded';
  await assert.rejects(
    reader.listVideos({ maxCount: 1 }),
    (err) => {
      assert.equal(err.category, 'rate_limit');
      assert.ok(!err.message.includes('tt-social-access-v1'));
      return true;
    },
  );

  // JSON error envelope: auth error classified as 42501 without leaking token
  state.forceApiError = 'scope_not_authorized';
  await assert.rejects(
    reader.readProfile(),
    (err) => {
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes('tt-social-access-v1'));
      return true;
    },
  );
  state.forceApiError = null;

  // HTTP 429 with raw non-JSON body classified as rate_limit without leaking upstream text
  state.forceHttpError = { status: 429, rawText: 'Rate limit hit for token tt-social-access-v1' };
  await assert.rejects(
    reader.readProfile(),
    (err) => {
      assert.equal(err.category, 'rate_limit');
      assert.ok(!err.message.includes('tt-social-access-v1'));
      return true;
    },
  );

  // HTTP 403 classified as 42501 without leaking body
  state.forceHttpError = { status: 403, body: { error: { code: 'permission_denied', message: 'Denied tt-social-access-v1' } } };
  await assert.rejects(
    reader.readProfile(),
    (err) => {
      assert.equal(err.code, '42501');
      assert.ok(!err.message.includes('tt-social-access-v1'));
      return true;
    },
  );
  state.forceHttpError = null;

  // Bounded request budget enforced
  const tightReader = createTikTokSocialReader(
    { tenantId: TENANT_ID, connectionId: CONNECTION_ID, clientKey: CLIENT_KEY, openId: OPEN_ID, credentialRef: CREDENTIAL_REF },
    { credentialRef: CREDENTIAL_REF, accessToken: 'tt-social-access-v1', openApiOrigin: fixtureOrigin },
    { maxRequests: 1 },
  );
  await tightReader.readProfile();
  await assert.rejects(tightReader.readProfile(), /exceeded bounded request budget/);
});

test('TikTok-Signature t/s HMAC verifier enforces signature integrity, replay window, payload size, client_key/openId scope, and event allowlist', () => {
  const route = {
    tenantId: TENANT_ID,
    connectionId: CONNECTION_ID,
    clientKey: CLIENT_KEY,
    openId: OPEN_ID,
    clientSecret: 'fixture-webhook-client-secret',
  };
  const payload = {
    client_key: CLIENT_KEY,
    event: 'authorization.removed',
    create_time: FIXED_NOW_SEC - 5,
    user_openid: OPEN_ID,
    content: '{"reason":"user_revoked"}',
  };
  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const signatureHeader = computeTikTokWebhookSignature(rawBody, FIXED_NOW_SEC - 5, route.clientSecret);
  assert.match(signatureHeader, /^t=\d+,s=[0-9a-f]{64}$/);
  assert.equal(verifyTikTokWebhookSignature(rawBody, signatureHeader, route.clientSecret), true);

  const event = verifyAndParseTikTokSocialWebhookEvent(rawBody, signatureHeader, route, { now: () => FIXED_NOW_MS });
  assert.equal(event.tenantId, TENANT_ID);
  assert.equal(event.connectionId, CONNECTION_ID);
  assert.equal(event.provider, 'tiktok_social');
  assert.equal(event.clientKey, CLIENT_KEY);
  assert.equal(event.openId, OPEN_ID);
  assert.equal(event.eventName, 'authorization.removed');
  assert.ok(event.dedupKey.startsWith(`tiktok_social:${CLIENT_KEY}:${OPEN_ID}:authorization.removed:`));

  // Tampered body rejected with 42501
  const tampered = Buffer.from(JSON.stringify({ ...payload, content: '{"reason":"tampered"}' }), 'utf8');
  assert.equal(verifyTikTokWebhookSignature(tampered, signatureHeader, route.clientSecret), false);
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(tampered, signatureHeader, route, { now: () => FIXED_NOW_MS }),
    (err) => err.code === '42501',
  );

  // Malformed header and extra/duplicate keys rejected with 42501
  assert.equal(verifyTikTokWebhookSignature(rawBody, 't=abc,s=nothex', route.clientSecret), false);
  assert.equal(verifyTikTokWebhookSignature(rawBody, signatureHeader + ',x=injected', route.clientSecret), false);
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(rawBody, 'missing-equals', route, { now: () => FIXED_NOW_MS }),
    (err) => err.code === '42501',
  );

  // Stale replay timestamp and future timestamp rejected
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(rawBody, signatureHeader, route, { now: () => FIXED_NOW_MS + 400_000 }),
    /replay window/,
  );
  const futureSig = computeTikTokWebhookSignature(rawBody, FIXED_NOW_SEC + 600, route.clientSecret);
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(rawBody, futureSig, route, { now: () => FIXED_NOW_MS }),
    /replay window/,
  );

  // Oversized and empty payloads rejected
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(Buffer.alloc(0), signatureHeader, route, { now: () => FIXED_NOW_MS }),
    /payload size/,
  );
  const oversized = Buffer.alloc(262_145, 'a');
  const oversizedSig = computeTikTokWebhookSignature(oversized, FIXED_NOW_SEC, route.clientSecret);
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(oversized, oversizedSig, route, { now: () => FIXED_NOW_MS }),
    /payload size/,
  );

  // Cross-client_key and cross-openId rejected with 42501
  const otherClientBody = Buffer.from(JSON.stringify({ ...payload, client_key: 'other_client_key_99' }), 'utf8');
  const otherClientSig = computeTikTokWebhookSignature(otherClientBody, FIXED_NOW_SEC, route.clientSecret);
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(otherClientBody, otherClientSig, route, { now: () => FIXED_NOW_MS }),
    (err) => err.code === '42501',
  );

  const otherUserBody = Buffer.from(JSON.stringify({ ...payload, user_openid: 'open_id_other_user' }), 'utf8');
  const otherUserSig = computeTikTokWebhookSignature(otherUserBody, FIXED_NOW_SEC, route.clientSecret);
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(otherUserBody, otherUserSig, route, { now: () => FIXED_NOW_MS }),
    (err) => err.code === '42501',
  );

  // Unallowlisted event rejected
  const badEventBody = Buffer.from(JSON.stringify({ ...payload, event: 'account.delete.all' }), 'utf8');
  const badEventSig = computeTikTokWebhookSignature(badEventBody, FIXED_NOW_SEC, route.clientSecret);
  assert.throws(
    () => verifyAndParseTikTokSocialWebhookEvent(badEventBody, badEventSig, route, { now: () => FIXED_NOW_MS }),
    /Unsupported TikTok Social webhook event/,
  );
});
