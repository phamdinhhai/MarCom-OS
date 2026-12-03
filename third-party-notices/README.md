# Third-party notices

| Material | Version | License |
|---|---|---|
| Bootstrap CSS | 5.3.8 | MIT, `node_modules/bootstrap/LICENSE` |
| Adport CLI and Meta module | 0.19.0 | Apache-2.0, installed package `LICENSE` files |
| Shopee SDK | 2.15.0 | MIT, `node_modules/@congminh1254/shopee-sdk/LICENSE` |
| PostgREST test runtime | 14.16 | MIT, pinned image and upstream license |
| Playwright Python test runtime | 1.49.1 | Apache-2.0, optional browser test |
| Adport Google and TikTok Ads modules | 0.19.0 | Apache-2.0, installed package license files |
| TikTok Shop API SDK | 0.1.1 | MIT, published package license |
| KiotViet Client SDK | 0.5.0 | MIT, published package license |
| node-postgres | 8.23.1 | MIT, published package license |

Package integrity and transitive dependency pins are in [package-lock.json](../package-lock.json). Source pins and fixture evidence are in [P0-002](../docs/evidence/P0-002.md) and [P0-003](../docs/evidence/P0-003.md).
## P0-005 product reporting

- Chart.js `4.5.1`, MIT, publish commit `9c5cf9fac7ec04a71b516e2aff3f7d76876be369`. The locally served UMD artifact ships with `node_modules/chart.js/LICENSE.md` and its embedded license banner. [Upstream](https://github.com/chartjs/Chart.js/tree/9c5cf9fac7ec04a71b516e2aff3f7d76876be369)
- Chart.js transitively uses `@kurkle/color@0.3.4`, MIT, publish commit `a0c1acd578abdff7918fcd4365a9651639872412`. [Upstream](https://github.com/kurkle/color/tree/a0c1acd578abdff7918fcd4365a9651639872412)
- Optional Claude Ads Core `3.0.0`, MIT, commit `660b53340df3a0fb58347d3b4ea5bd4feff3145b`. Operators supply the pinned source distribution with its LICENSE. MarCom calls the diagnostic module directly. [Upstream](https://github.com/AgriciDaniel/claude-ads/tree/660b53340df3a0fb58347d3b4ea5bd4feff3145b)
- ForkLab-only Adport Cloud evaluation `v0.19.1`, Apache-2.0, commit `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8`. The isolated branch applies a lockfile-only `cross-spawn@7.1.0` remediation. It is not vendored into the MarCom root runtime. [Evaluation](../docs/evidence/P0-006.md)
