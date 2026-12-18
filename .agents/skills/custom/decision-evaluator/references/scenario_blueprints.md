# 通用决策模型量化字段 Schema 规范

本文档归属于 [`decision-evaluator`](../SKILL.md)，定义 CEX 永续合约评估与 Web3 预测市场概率估计的**字段类型与层级规范 (Abstract Schema)**，适用于所有受支持的决策模型。

启用决策模型后，Agent 根据情景动态构造 `state`、`instructions` 与 `criteria`。长任务与多来源核查交给独立上下文子 Agent；无配置时继续 Agent 协作分析与经批准的交易，不构造模拟请求。

> [!CAUTION]
> **严禁把 Demo 或示例假数据写入业务路径！**
> `state` 中的客观字段必须来自现场 API 或可核对来源，主观分析单独标注来源与时间，离线测试 fixture 必须与生产评估隔离。

---

## 核心设计法则

1. **结构化 Instructions (`question` + `goal` + `inputs`)**：
   - 在 `inputs` 中声明各指标的优先级与约束（如：独立去水赔率为基准，阵容变动为折损项），[`decision_client.mjs`](../scripts/decision_client.mjs) 会自动按目标协议展平或透传。
2. **概率与执行约束分离 (`allowed`)**：
   - 赛事/行情方向判断中不把账户可用资金或禁选方向作为胜率证据；执行闸门由代码独立校验。
3. **软指标凭证与不确定性**：
   - 记录来源、采集时间与影响方向；缺乏证据保持 `null`/未知。

---

## 规范一：CEX 永续合约多空评估

[合约评估入口](../../../../../scripts/futures_evaluator.mjs) 接收真实扫描结果与 `agentAssessment`，通过 `--describe-input` 输出契约。

```bash
node scripts/futures_evaluator.mjs --describe-input
node scripts/futures_evaluator.mjs --evaluate --stdin --provider auto
node scripts/futures_evaluator.mjs --evaluate --file tmp/futures-analysis.json --provider decision --model models/gemini-decision-2
```

- 扫描器保留每周期 200 根已收盘 K 线；决策模型接收最小快照（每周期最近 8 根已收盘 K 线、`currentCandle` 独立标注、完整指标与来源时间），并过滤 `agentAssessment`、`tradePlan`、`allowed` 与凭证字段。
- `questions.direction` 使用 `choice` 题型，选项为 `LONG`、`SHORT`、`WAIT`、`NO_TRADE`；返回必须包含四方向合法概率分布与最大概率一致的 `choice`。
- 禁止把模型方向概率当成已校准胜率或套用二元赔付 EV；净盈亏和风险检查由 `computePlan` 单独完成。

---

## 规范二：Web3 预测市场概率估计与 EV 字段规范

调用 [预测市场引擎](../../prediction-quant/scripts/engine.mjs) 时，评估器同时向决策模型发起三个独立题型：

1. `direction` (`choice`): `execute_plus_ev` / `reject_negative_ev` / `pass_no_bet`
2. `outcome_probability` (`noul`): 0.0 ~ 1.0 胜率估计
3. `risk_score` (`score`): 5 级风险评估

```json
{
  "state": {
    "eventId": "<真实事件 ID>",
    "marketId": "<真实市场 ID>",
    "market": "<市场标题>",
    "targetOutcome": "<目标选项>",
    "opponentOutcome": "<对手选项>",
    "marketPrice": 0.50,
    "liquidityUsd": 5000,
    "sharpBookmaker": {
      "source": "<独立赔率来源或 null>",
      "observedAt": "<ISO 时间或 null>",
      "fairProbability": null
    },
    "sentiment": {
      "polarScore": null,
      "rosterRisk": null,
      "fatigueRisk": null
    }
  }
}
```

- 存在已验证独立去水赔率锚点时，模型概率调整幅度限制在锚点 `±5` 个百分点；无锚点时标记为未校准模型估计。
- `Agent` 选择 `pass`/`reject` 时，决策模型的入场建议不能覆盖该否决；成本或风控数据缺失时 `readyForHumanApproval=false`。
