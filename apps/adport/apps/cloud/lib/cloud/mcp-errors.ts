export type McpOperationalErrorCode =
  | 'INVALID_CONFIG'
  | 'UNKNOWN_ENDPOINT'
  | 'ORGANIZATION_SCOPE_DENIED'
  | 'ENDPOINT_DISABLED'
  | 'INVALID_ENDPOINT_URL'
  | 'ENDPOINT_IDENTITY_MISMATCH'
  | 'NOT_CONFIGURED'
  | 'BLOCKED_EXTERNAL'
  | 'MISSING_CREDENTIAL'
  | 'TOOL_NOT_ALLOWLISTED'
  | 'ASSET_SCOPE_DENIED'
  | 'INVALID_TOOL_ARGS'
  | 'UNTRUSTED_PAYLOAD'
  | 'UPSTREAM_ERROR';

export class McpOperationalError extends Error {
  constructor(
    readonly code: McpOperationalErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'McpOperationalError';
  }
}
