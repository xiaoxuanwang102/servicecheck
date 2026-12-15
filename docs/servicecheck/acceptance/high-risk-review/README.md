# 高风险候选预审与手动回归验收

工程验证日期：2026-12-08。当前结论为“工程通过，待产品验收”，不代表最终产品交付。

## 用户可完成的操作

1. 普通风险候选会自动进入一次回归；高风险候选停在“等待高风险预审”。
2. 高风险候选可确认原版本运行，或编辑后“保存为新候选并运行”。
3. 编辑会创建不可变子版本，保留 Agent 原候选、父版本、来源优化任务和本轮 Diff。
4. 回归失败后进入“回归未完成，可编辑重试”；结果不理想时也能编辑并创建下一轮。
5. 优化详情保留每轮候选、触发方式、状态、说明与人工编辑 Diff。

## 页面路径

- 优化任务中心：`http://localhost:3010/optimization-tasks`
- 高风险预审入口：`http://localhost:3010/projects/:projectId`
- 优化详情与回归历史：`http://localhost:3010/optimization-tasks/:projectId/:taskId`

## 状态迁移

| 当前状态 | 动作 | 下一状态 | 服务端约束 |
|---|---|---|---|
| 正在诊断 | 普通风险候选生成 | 等待运行 | 自动创建且仅创建一个回归 |
| 正在诊断 | 高风险候选生成 | 等待高风险预审 | 回归评测数为 0，不进入评测队列 |
| 等待高风险预审 | 确认原候选 | 等待运行 | 必须有有效临时 Key；重复点击由 Redis 原子租约阻断 |
| 等待高风险预审 | 编辑并运行 | 等待运行 | 创建不可变子版本，保留 parent 与 sourceOptimizationTaskId |
| 等待运行 | Worker 领取任务 | 运行中 | 回归轮次同步标记为运行中 |
| 运行中 | 模型/凭证/解析失败 | 回归未完成 | 不采纳 Prompt，保留失败轮次并允许继续编辑 |
| 运行中 | 回归完成 | 等待人工决策 | 展示公开分类和隐藏集汇总 |
| 回归未完成 / 等待人工决策 | 编辑并运行 | 等待运行 | 创建后续轮次，不覆盖历史 |
| 等待人工决策 | 人工采纳 / 拒绝 | 已采纳 / 已拒绝 | 服务端校验状态迁移 |

## 自动化证据

- 专项测试：2 suites / 15 tests，通过。
- Server 主测试：16 suites / 140 tests，通过。
- PDF 集成：1 suite / 2 tests，通过。
- Server、SDK、Dashboard 生产构建：全部通过。
- 覆盖：高风险人工动作前零回归、失败状态可恢复、编辑生成带血缘的子版本、并发点击只启动一个回归、失败后编辑形成第 2 轮、隐藏内容不进入导出。

## 浏览器证据

- `00-initial-task-center.png`：无 Key 优化任务中心与只读演示任务。
- `01-waiting-pre-review.png`：高风险阻断、规则依据、完整 Diff、编辑区和 Key 引导。
- `02-edit-diff-and-regression-result.png`：Fixed/Regression、隐藏集仅汇总、两轮历史、人工编辑 Diff 与下一步人工审核。

截图由本机 Chrome 无头模式在 1536px 桌面视口生成。`seed-acceptance-fixture.mjs` 只向指定匿名验收工作区写入带 `acceptanceFixture=high-risk-review-v1` 标记的固定数据，不调用真实模型，也不计作生产验收数据。等待态输出明确验证 `regressionCountBeforeHumanAction: 0`。

复验命令：

```bash
MONGODB_URI=mongodb://127.0.0.1:27217/chanl-eval \
node docs/servicecheck/acceptance/high-risk-review/seed-acceptance-fixture.mjs \
  <workspaceId> waiting
```

将最后一个参数改为 `result`，即可复验人工编辑后的第 2 轮与结果页面。

## 仍待人工/真实 Provider 验收

- 使用用户本人在设置页填写的 OpenAI/Anthropic Key 完成一次真实高风险确认、失败恢复和再次回归。
- 在公开部署环境验证多实例 Redis 租约与 Bull 队列并发行为。
- 当前本地 fixture 用于界面和状态证据，不替代真实模型质量判断。
