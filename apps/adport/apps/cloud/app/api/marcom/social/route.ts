import { z } from 'zod';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { buildSocialFixturePreview, listSocialChannels } from '@/lib/cloud/social-analytics';
import { env } from '@/lib/env';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const requestSchema = z.object({
  organizationId: z.string().regex(UUID_PATTERN),
  channel: z.enum(['facebook_pages', 'instagram_business', 'tiktok_social']),
  action: z.enum(['fixture_preview']),
}).strict();

function resolveExpectedOrigin(request: Request): string[] {
  const allowed = [new URL(request.url).origin];
  try {
    allowed.push(new URL(env().ADPORT_CLOUD_BASE_URL).origin);
  } catch {
    // Allow isolated tests where only request origin is configured.
  }
  return allowed;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const organizationId = url.searchParams.get('organizationId') ?? '';
    if (!UUID_PATTERN.test(organizationId)) {
      return noStoreJson({ error: 'Valid organizationId is required.' }, 400);
    }
    await sessionPrincipal(organizationId);
    return noStoreJson({ channels: listSocialChannels() }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}

export async function POST(request: Request) {
  try {
    const originHeader = request.headers.get('origin');
    if (!originHeader || !resolveExpectedOrigin(request).includes(originHeader)) {
      return noStoreJson({ error: 'Same-origin request required.' }, 403);
    }
    const raw = await request.text();
    if (raw.length > 2048) return noStoreJson({ error: 'Request is too large.' }, 413);

    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(JSON.parse(raw));
    } catch {
      return noStoreJson({ error: 'Supply a valid workspace, social channel, and action.' }, 400);
    }

    const principal = await sessionPrincipal(input.organizationId);
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Operator or owner access is required.' }, 403);
    }

    const preview = buildSocialFixturePreview(input.channel);
    return noStoreJson(preview, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return apiError(error, 403);
  }
}
