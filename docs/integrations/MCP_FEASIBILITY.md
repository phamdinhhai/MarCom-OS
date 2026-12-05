# Official Ads MCP feasibility

Date: 2026-12-05

The adopted Adport runtime exposes its own REST and MCP surfaces for connected provider operations. The audited official Meta Marketing API and TikTok Business API documentation does not publish a public self-hosted Ads MCP endpoint, transport contract or OAuth client-registration flow that MarCom can invoke directly. No official Meta or TikTok Ads MCP endpoint was therefore integrated or represented as available.

| Provider | Official MCP endpoint verified | Transport/auth contract | Decision |
|---|---|---|---|
| Meta Ads | No public endpoint found in the official Marketing API documentation | No official MCP transport or client-registration contract available | Use native Adport OAuth and Meta Graph/Marketing API adapter |
| TikTok Ads | No public endpoint found in the official TikTok Business API documentation | No official MCP transport or client-registration contract available | Use native Adport OAuth and TikTok Business API adapter |

Adport MCP remains callable through its existing authenticated application boundary. It does not remove Meta or TikTok app review, scopes, asset authorization, token lifecycle or rate-limit requirements. No credentials were extracted from upstream applications. The deterministic provider workflow continues to use the existing server-side runtime and SDK adapters.

