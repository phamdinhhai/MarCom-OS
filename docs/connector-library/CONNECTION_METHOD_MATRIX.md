# Connection method matrix

| Provider | Native OAuth | Authorized API credentials / SDK | Existing MCP | CSV fallback | Current state |
|---|---|---|---|---|---|
| Meta Ads | Implemented in Adport, configuration-required locally | Implemented read adapter and fixture runtime | Official public MCP endpoint unconfirmed. Adport MCP remains application-hosted | Supported | Fixture verified, authorization blocked |
| Google Ads | Implemented in Adport, configuration-required locally | Implemented read adapter and fixture runtime | Official public MCP endpoint unconfirmed. Adport MCP remains application-hosted | Supported | Fixture verified, authorization blocked |
| TikTok Ads | Implemented in Adport, configuration-required locally | Implemented read adapter and fixture runtime | Official public MCP endpoint unconfirmed. Adport MCP remains application-hosted | Supported | Fixture verified, authorization blocked |
| Shopee | Not an Adport OAuth provider | Implemented server-side SDK/profile path | Existing application MCP candidates remain fallback/reference | Supported | Fixture verified, profile authorization blocked |
| TikTok Shop | Not an Adport OAuth provider | Implemented server-side SDK/profile path | Existing application MCP candidates remain fallback/reference | Supported | Fixture verified, profile authorization blocked |
| KiotViet | Not an Adport OAuth provider | Implemented server-side SDK/profile path | No approved provider-hosted MCP adopted | Supported | Fixture verified, profile authorization blocked |
| Lazada | Not implemented in main shell | Candidate SDKs require targeted adoption | Unconfirmed | Supported through import path | Blocked on selected source and owner scope |
| Sapo / Pancake | Not implemented in main shell | Candidate API/MCP paths require owner scope | Unconfirmed | Supported through import path | Blocked on owner app and tenant credentials |

States are tracked independently. Configuration readiness, fixture verification and live authorization are not interchangeable.

