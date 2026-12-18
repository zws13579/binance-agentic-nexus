---
name: decision-evaluator
description: >-
  Autonomously invoke calibrated Decision Models (Gemini Decision 2, NVIDIA Nemotron 3.5
  Decision 8B, Cloudflare Clef / Clef-Flash / Clef-2, Liquid d1, OpenAI Luna, Fastino GLiDE,
  and local Magpie gateways) for Web3/CEX probability estimates, trading risk, anomaly judgments,
  categorical choices, and rubric scoring. Continues with Agent analysis when disabled.
---

# Decision Evaluator (通用决策模型裁决器)

本 Skill 为 BAN 提供跨厂商、协议无关的结构化概率与风险第二意见（默认模型 `models/gemini-decision-2`）。Agent 负责现场分析与人类沟通，代码负责算术与执行闸门；决策模型输出不构成交易授权。

## 支持的模型与协议

通过 [`scripts/decision_client.mjs`](./scripts/decision_client.mjs) 统一封装五大协议族：

| 协议 (`protocol`) | 典型端点 | 支持模型示例 |
| :--- | :--- | :--- |
| `decisions_map` | `/v1/decisions`（Magpie / OpenRouter / 兼容网关） | `models/gemini-decision-2`, `models/gemini-decision-1`, `@cf/cloudflare/clef`, `@cf/cloudflare/clef-flash`, `openrouter/cloudflare/clef-2`, `openrouter/cloudflare/clef-omni`, `openrouter/nvidia/nemotron-3.5-decision-8b`, `openrouter/liquid/d1.2`, `openrouter/liquid/d1.3-ultra`, `fastino/glide-v1.3` |
| `gemini_native` | `https://generativelanguage.googleapis.com/v1beta/decisions` | `models/gemini-decision-2`, `models/gemini-decision-1` |
| `openai_decisions` | `https://api.openai.com/v1/decisions` 或 Magpie `/v1/magpie/native/nvidia/v1/decisions` | `gpt-6-luna`, `gpt-5.6-luna`, `nvidia/nemotron-3.5-decision-8b` |
| `cloudflare_native` | `https://api.cloudflare.com/client/v4/accounts/<id>/ai/run/@cf/cloudflare/...` | `@cf/cloudflare/clef`, `@cf/cloudflare/clef-flash` |
| `nvidia_nim` | `https://integrate.api.nvidia.com/v1/systemone` 或 Magpie `/v1/magpie/native/nvidia/v1/systemone` | `nvidia/nemotron-3.5-decision-8b` |

查看完整内置模型列表与参考定价：`node .agents/skills/custom/decision-evaluator/scripts/decision_client.mjs models`。

## 配置与安全开关

- **启用开关在项目 `.env`**：配置非空 `DECISION_API_KEY`（或回环网关 `DECISION_BASE_URL` / `DECISION_ENDPOINT`，如 `http://127.0.0.1:3425`）且 `DECISION_ENABLED` 不为 `false` 时启用。客户端继承的进程级 API Key 不会静默开启远端调用。
- **地址优先级**：`DECISION_ENDPOINT` > `DECISION_BASE_URL`（本机回环自动识别 Magpie 路由） > 按 `DECISION_PROVIDER` 或 `DECISION_MODEL` 自动匹配官方端点。
- **传输安全**：非本机回环地址强制 HTTPS，拒绝明文 `http://`；HTTP 错误不回显远端响应体或凭据。

## 情景自主触发

启用后，Agent 在以下情景动态构建 `state`、`instructions` 和 `criteria`，无需用户逐次点名：

- 预测市场事件概率估计与候选比较：调用 `.agents/skills/custom/prediction-quant/scripts/engine.mjs --evaluate`（默认 `auto`）；
- CEX 永续合约多空/观望复核：调用 `scripts/futures_evaluator.mjs --evaluate`（默认 `auto`）；
- 其他需要 `noul`（0~1 概率）、`choice`（2~255 互斥选项）或 `score`（有序等级打分）的场景：直接调用 `decision_client.mjs`。

单纯行情读取、确定性算术、格式检查无需调用决策模型。未启用时由当前 Agent 继续分析与经批准的交易。

> [!IMPORTANT]
> **核心原则：特征结构化、权重明确化、风控事前包络化**
> 1. **指导明确**：`instructions` 可用 `{ question, goal, inputs }`（客户端会自动为 Gemini/OpenAI/Cloudflare 展平为规范文本）；多模态图片/文档数组保持原生传递；
> 2. **概率与风控分离**：事件胜率/方向题不把资金上限或禁止下注方向当作胜率证据；执行限制由代码独立核验；
> 3. **禁止 Mock 混入业务**：`--mock` 仅用于离线 schema/链路测试，业务路径必须使用现场真实 API 与可核查来源。

## 防幻觉四大防线

1. **硬数据代码直通**：价格、盘口深度、去水赔率、OI、滑点由脚本直接写入 JSON，严禁模型口算；
2. **软数据保留来源与未知项**：非结构化新闻/阵容附带来源与采集时间，无证据保持 `null`/未知，不用 `0.0` 冒充无风险；
3. **长任务子 Agent 隔离**：多来源调查和冲突复核交给独立上下文子 Agent，传递最小快照，主 Agent 核对引用和时效；
4. **原始事实穿透**：呈报人工审批时并列展示原始事实、Agent 判断、可选决策模型估计与分歧，不把模型输出称为已校准胜率。

## CLI 调用与清理

```bash
# 查看内置模型目录
node .agents/skills/custom/decision-evaluator/scripts/decision_client.mjs models

# 连通性测试（例如通过本地 Magpie 网关）
node .agents/skills/custom/decision-evaluator/scripts/decision_client.mjs test --base-url http://127.0.0.1:3425 --model models/gemini-decision-2

# 通过 tmp/ 文件执行结构化评估（推荐，用后立即清理）
mkdir -p tmp
node .agents/skills/custom/decision-evaluator/scripts/decision_client.mjs --file tmp/payload.json --base-url http://127.0.0.1:3425
rm -f tmp/payload.json

# 离线确定性 Mock（仅测试 schema，不产生业务判断）
node .agents/skills/custom/decision-evaluator/scripts/decision_client.mjs test --mock
```

## 参考文档

- [`references/provider_protocols.md`](./references/provider_protocols.md) — 各模型协议映射、Magpie 路由与差异说明
- [`references/scenario_blueprints.md`](./references/scenario_blueprints.md) — CEX 永续合约与 Web3 预测市场标准化 Payload 规范
