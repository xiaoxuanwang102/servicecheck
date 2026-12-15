# 两阶段回归门验收

工程验证日期：2026-12-08。当前结论为“工程通过，待产品验收”。

## 执行语义

1. 每个候选回归轮次先创建 `stage=target_gate` 的评测，只运行优化任务选中的公开失败案例。
2. 目标案例必须全部完成、全部通过且无 Critical；对应基线证据必须确实为失败案例。
3. 未通过时任务进入 `target_gate_failed`，完整公开集与隐藏集评测不会创建，用户可编辑候选后开始下一轮。
4. 通过时才创建 `stage=full_regression` 的子评测，保留 `parentGateEvaluationId`，并继续运行完整固定测试集。
5. 完整回归仍使用基线冻结的模型、知识库、Judge、规则和测试集版本；最终报告才展示 Fixed、Regression 和隐藏集汇总。

## 后端状态变化

| 阶段 | Evaluation | Optimization Task | 下一步 |
|---|---|---|---|
| 目标门排队 | `target_gate / queued` | `regression_queued` | Worker 仅领取目标公开案例 |
| 目标门运行 | `target_gate / running` | `regression_running` | 隐藏集不参与 |
| 目标门失败 | `target_gate / completed` | `target_gate_failed` | 不创建完整回归；编辑并重试 |
| 目标门通过 | `target_gate / completed` | `regression_queued` | 创建一个 `full_regression` 子评测 |
| 完整回归运行 | `full_regression / running` | `regression_running` | 运行完整公开集与隐藏集 |
| 完整回归完成 | `full_regression / completed` | `awaiting_decision` | 查看退化并人工采纳/拒绝 |

## 自动化与构建

- 专项：2 suites / 19 tests，通过。
- Server 主测试：16 suites / 144 tests，通过。
- PDF 集成：1 suite / 2 tests，通过。
- Server、SDK、Dashboard 生产构建：全部通过。
- 自动化覆盖目标门评测创建、只执行选择案例、失败时零完整回归、通过后只创建一个完整回归，以及完整回归冻结条件继承。

## 页面证据

- `01-target-gate-failed.png`：目标案例 0/1，通过门失败，页面明确说明“已阻断完整回归”并提供编辑重试。
- `02-target-gate-passed-full-result.png`：第 2 轮目标案例 1/1 通过，随后展示完整回归的 Fixed/Regression、隐藏集汇总和人工决策入口。

截图使用固定本地 fixture，明确未调用真实模型；它只用于状态和交互验收，不替代真实 Provider 质量判断。

## 仍待真实环境验收

- 使用用户本人在设置页填写的 Key，确认目标门失败时数据库中没有 `full_regression` 记录。
- 在真实目标门通过后核对 Bull 中仅新增一个完整回归任务，并验证多实例下全局租约持续到完整回归结束。
