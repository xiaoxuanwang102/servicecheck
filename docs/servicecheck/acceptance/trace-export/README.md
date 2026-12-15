# 安全轨迹导出验收

验收日期：2026-12-07

## 用户可完成的操作

在优化任务详情页点击“导出 JSON”或“导出 JSONL”，下载当前任务的可审计轨迹。导出内容包含：

- 项目与优化任务元数据；
- 诊断、Prompt Diff、结构化决策轨迹和人工决策；
- 基线与回归的冻结配置和汇总；
- 公开案例的完整多轮对话、逐轮时延/Token、规则与 Judge 证据；
- 隐藏集仅保留聚合计数。

文件不包含匿名工作区标识、临时 API Key/鉴权材料、隐藏案例原文或其他工作区数据。

## 页面与接口

- 页面：`/optimization-tasks/[projectId]/[taskId]`
- 接口：`GET /api/v1/servicecheck/projects/:projectId/optimization-tasks/:taskId/export?format=json|jsonl`

接口使用签名 HttpOnly Cookie 解析当前工作区，并在项目、任务、评测与案例查询中强制附加 `workspaceId` 条件。文件以附件形式返回，类型分别为 `application/json` 与 `application/x-ndjson`。

## 实际 API 验收

对新匿名工作区的固定演示任务实际下载两种格式，结果记录在 [result.json](./result.json)：

- JSON：2 个评测记录、6 个公开案例运行；
- JSONL：10 行，均可逐行解析；
- 记录类型：metadata、optimization_task、evaluation、public_case_run；
- 非公开案例记录为 0；
- `workspaceId`、`apiKey`、credential、authorization、password 等禁止字段为 0；
- 响应包含正确的 Content-Type 与 Content-Disposition。

## 自动化验证

`packages/server/src/__tests__/optimization.spec.ts` 同时覆盖 JSON/JSONL：

- 工作区过滤不可绕过；
- 案例查询固定为 `visibility: public`；
- 冻结配置、逐轮 usage 中人为植入的敏感字段会被移除；
- 人为植入的隐藏原文不会出现在导出文件；
- JSON 整体可解析，JSONL 每行可解析。

