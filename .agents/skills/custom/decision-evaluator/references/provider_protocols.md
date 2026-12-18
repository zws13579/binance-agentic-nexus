# 决策模型协议差异与路由说明 (Provider Protocols)

[`decision_client.mjs`](../scripts/decision_client.mjs) 对外暴露统一的规范接口（`{ state, model, questions }` -> `{ model, provider, protocol, answers, usage, metrics }`），内部自动完成 5 种线协议的请求转换、响应归一化与严格数值校验。

## 1. 五种线协议对照

| 协议 | 请求体要点 | 响应体要点 | 注意事项 |
| :--- | :--- | :--- | :--- |
| `decisions_map` | `{ model, state, questions }` (`noul` / `choice` / `score`) | `{ model, answers: { [id]: ... }, usage }` | 若目标模型为 `gemini-decision-*`，客户端会自动把 `{ question, goal, inputs }` 展平为字符串并序列化对象 `state`，避免 Gemini 400；Clef/Liquid/Nemotron 在 `noul` 题型可能不返回 `confidence`，归一化为 `null` |
| `gemini_native` | `{ model, input, questions }`，Header `x-goog-api-key` | `{ answers: { [id]: ... }, usage, prompt_feedback? }` | `instructions` 仅接受字符串或 `{ type }` 多模态块；触发 `prompt_feedback.block_reason` 时直接抛出 `DECISION_API_BLOCKED` |
| `openai_decisions` | `{ model, input, questions: [...] }` (`predicate` / `choice.choices` / `score.levels[{label,description}]`) | `{ answers: [{ name, type, ... }] }` | 响应 `answers` 为数组；`score.levels` 必须使用 `label` 而非 `value` |
| `cloudflare_native` | `{ state, questions }`，POST 到 `/accounts/{accountId}/ai/run/@cf/cloudflare/...` | `{ success, result: { answers? \| [id]: ... } }` | `noul` 字段可能返回 `probability` / `noul`；`choice` 可能为 `selected` / `choice` |
| `nvidia_nim` | `{ model, state, questions }`，POST 到 `/v1/systemone` 或 Magpie `/v1/magpie/native/nvidia/v1/systemone` | `{ model, answers: { [id]: ... } }` | `noul` 同时返回 `noul` 与 `probabilities: { yes, no }`，归一化为 `{ true, false }` |

## 2. Magpie 本地网关路由规则 (`http://127.0.0.1:3425`)

当 `DECISION_BASE_URL` 或 `--base-url` 指向回环地址（`127.0.0.1` / `localhost` / `[::1]`）时：

- `models/gemini-decision-2`、`models/gemini-decision-1`、`@cf/cloudflare/clef`、`@cf/cloudflare/clef-flash`、`openrouter/*`：路由至 `/v1/decisions`（`decisions_map`）。
- `cloudflare-workers-ai/@cf/cloudflare/clef*`：自动剥离 `cloudflare-workers-ai/` 前缀，避免 Magpie `/v1/decisions` 返回 400。
- `nvidia/nemotron-3.5-decision-8b`（未带 `openrouter/` 前缀）：
  - 默认自动路由至 `/v1/magpie/native/nvidia/v1/systemone`（`nvidia_nim`）；
  - 指定 `--provider openai` 时路由至 `/v1/magpie/native/nvidia/v1/decisions`（`openai_decisions`）。
- `openrouter/nvidia/nemotron-3.5-decision-8b`、`openrouter/cloudflare/clef-2`、`openrouter/cloudflare/clef-omni`、`openrouter/liquid/d1.2`、`openrouter/liquid/d1.3-ultra`：路由至 `/v1/decisions`。

## 3. 计费口径

所有支持模型均按零输出 token（或极少内部 token）设计，优先读取服务端返回的 `usage.cost`；未提供时使用 `DECISION_INPUT_COST_PER_M` / `DECISION_OUTPUT_COST_PER_M` 覆盖值；否则按内置目录估算（`costSource: 'catalog_estimate'`）或记为 `unknown`。
