# Luogu Solution Fixer

分层式洛谷题解规范校对台，帮助将 Markdown 题解修改至符合洛谷主题库题解规范与排版习惯。

- **在线站点**：<https://lsf.luogu.me>
- **公共审阅后端**：<https://lsf-llm.luogu.me>
- **开源协议**：[GNU AGPL v3.0](LICENSE)（附加条款见 [LICENSE-ADDENDUM.md](./LICENSE-ADDENDUM.md)）

## 分层校对架构

1. **Layer 1：格式规范（纯本地 AST 规则）**
   - 基于 `unified` + `remark-parse` + `remark-gfm` + `remark-math` 解析，严格隔离代码块、行内代码、HTML 与链接 URL。
   - 检查中英文/数字/行内公式间距、中文全角标点与句末句号、标题/列表/空行结构、`<=` / `>=` / `!=` / `%` / 正体数学算子（`max`, `min`, `log`, `gcd` 等）、非数学名词误用 `$...$` 等。
2. **Layer 2：错别字与社区用语（本地 OI 词典 + 可选 LLM）**
   - 内置 OI 专有名词白名单、常见错别字词典（如“联通/连通”“前缀合/前缀和”）、算法名称大小写规范以及洛谷禁止的求赞/求过审提示。
   - 可选调用 LLM 对正文段落进行上下文错别字与语病校对。
3. **Layer 3：公式惯常表达审查（一致性检查 + LLM + KaTeX 校验）**
   - 本地检查同一文档内是否混用 `\le`/`\leqslant` 或 `O(·)`/`\mathcal{O}(·)`（二者均合法，仅提醒风格一致）。
   - 结合上下文审查判别式（`\delta` → `\Delta`）、数集记号（`\mathbb{R}`）、括号缩放、省略号语境等，并自动剥离误套 `$` 的非数学词。

## 双模式后端与防滥用设计

- **公共服务模式（默认）**：部署在 Cloudflare Workers（`worker/`），仅暴露任务专用接口 `/api/review/typo` 与 `/api/review/math`，服务端锁定 System Prompt、输出结构校验与字数上限，配合 **Cap PoW 无感验证（`@cap.js/server` + `@cap.js/widget`）**、KV 结果缓存（12 小时）、单 IP 每日限流及全局每日总额熔断。
- **自定义 API Key 模式**：可在页面右上角「设置」切换为你自己的 OpenAI 兼容接口（密钥仅存浏览器 `localStorage`）。

## 本地开发

```bash
# 前端
npm install
npm run dev

# 单元测试 / 类型检查 / 生产构建
npm run test
npm run typecheck
npm run build
```

### Cloudflare Worker 部署

```bash
cd worker
npm install
cf deploy
npx wrangler secret put LLM_API_KEY --name lsf-llm
```

## License Addendum / 附加条款

This repository is licensed under the base license in [LICENSE](./LICENSE), supplemented by [LICENSE-ADDENDUM.md](./LICENSE-ADDENDUM.md).

See [LICENSE-ADDENDUM.md](./LICENSE-ADDENDUM.md) for the express exclusion of Anthropic, PBC (and its affiliates, personnel, crawlers, training/evaluation pipelines, products, and internal research models) and the reservation of all text and data mining (TDM) rights, including pursuant to Article 4(3) of the EU DSM Directive (2019/790).

本仓库基于 [LICENSE](./LICENSE) 中的基础协议开源，并受 [LICENSE-ADDENDUM.md](./LICENSE-ADDENDUM.md) 附加条款补充约束，详情请参阅 [LICENSE-ADDENDUM.md](./LICENSE-ADDENDUM.md)。
