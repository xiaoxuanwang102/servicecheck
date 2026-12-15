# ServiceCheck

面向中文电商客服的 Prompt 评测与优化工作台。它会用 4–6 轮访客 Persona 对话复现客服场景，结合硬规则和固定 Judge 定位失败证据，生成一个候选 Prompt，并在相同冻结条件下完成回归与人工采纳/拒绝。

> 当前版本：MVP Beta。核心产品链路、匿名工作区、20 条审核案例、任务中心、Prompt Diff、两阶段回归、安全导出与成本/性能统计已实现。真实 Provider 仍需要用户自己的 API Key 做最终抽样验收。

![ServiceCheck 评估任务中心](docs/servicecheck/acceptance/task-centers/conversation-center.png)

## 五分钟本地运行（推荐）

只需要安装 [Git](https://git-scm.com/) 和 [Docker Desktop](https://www.docker.com/products/docker-desktop/)，不需要单独安装 Node.js、MongoDB 或 Redis。

```bash
git clone https://github.com/xiaoxuanwang102/servicecheck.git
cd servicecheck
docker compose up --build -d
```

首次构建需要拉取固定版本的 Node.js、MongoDB 和 Redis 镜像，时间取决于网络。启动后检查状态：

```bash
docker compose ps
```

当四个服务均为 `healthy`，打开：

- 工作台：[http://localhost:3010](http://localhost:3010)
- API 健康检查：[http://localhost:18005/health/ready](http://localhost:18005/health/ready)

首次访问会自动创建匿名工作区和只读演示项目。浏览演示不需要模型 Key；只有运行新评测或优化时才需要在“模型设置”页填写 Key。

### 停止与再次启动

```bash
# 停止，保留项目和报告
docker compose down

# 再次启动
docker compose up -d

# 查看日志
docker compose logs -f server dashboard
```

如需删除所有本地项目和报告，才执行：

```bash
docker compose down -v
```

此命令会删除 MongoDB 持久卷，数据无法从工作台恢复。

## 第一次体验路径

1. 打开首页，进入带“演示数据 · 未调用真实模型”标识的示例项目。
2. 在“评估任务”查看公开集多轮对话、失败证据和隐藏集汇总。
3. 在“优化任务”查看 Agent 诊断、Prompt Diff、Fixed 与 Regression。
4. 在“模型设置”选择 OpenAI、Anthropic Claude、DeepSeek 或阿里云百炼 Qwen，并测试临时 Key。
5. 新建项目，上传 TXT、Markdown 或文本型 PDF 知识库，创建基线。
6. 生成候选、必要时人工编辑、运行回归，最后采纳或拒绝。

Key 使用 AES-256-GCM 加密后仅临时保存在 Redis，默认两小时；不会进入 MongoDB、任务队列、日志、Trace、报告或导出。Redis 容器重启后可能需要重新配置 Key。

## 当前功能

- 首次访问自动创建匿名工作区，所有业务数据按 `workspace_id` 服务端强制隔离
- 只读完整演示链路，无 Key 也能体验失败证据、Diff、Fixed/Regression 与人工决定
- 不可变 Prompt/知识库版本及清晰父子关系
- TXT/MD/PDF 上传、2 MB 限制、50,000 字符保存上限和 20,000 字符模型注入提示
- 12 条公开 + 8 条隐藏的中文电商多轮案例；隐藏集只展示聚合
- 访客/客服动态 4–6 轮对话，`known_info` / `hidden_info` 受服务端披露规则约束
- 硬规则 + 固定 Judge，全对话证据与终止原因
- 一个候选 Prompt、风险分流、高风险人工预审、两阶段回归、人工采纳/拒绝
- 会话、评估、优化三个任务中心
- JSON/JSONL 安全轨迹导出、Token/时延/P50/P95/估算成本
- OpenAI、Anthropic、DeepSeek、阿里云百炼 Qwen 固定官方端点

完整 P0 状态见 [PRD P0 gap audit](docs/servicecheck/p0-gap-audit.md)，验收证据见 [docs/servicecheck/acceptance](docs/servicecheck/acceptance)。

## 模型与数据边界

- 外部数据只用于用户表达、情绪和多轮行为种子，不作为政策真值或回答金标。
- 正式案例的政策事实、期望动作、硬规则和 Critical 均来自项目自有、人工审核的电商知识库。
- 受限来源和原始外部数据不会提交到公开仓库；来源、revision、许可证与转换说明保留在 manifest 中。
- 不保存或声称保存模型隐藏思维链，仅保存结构化诊断、证据引用和安全遥测。

## 开发与验证

本机开发建议使用 Node.js 20/22 LTS（20.16+、低于 24）和 pnpm 10：

```bash
pnpm install --frozen-lockfile
pnpm --filter @chanl/eval-server test
pnpm --filter @chanl/scenarios-core test --runInBand
pnpm build
node docs/servicecheck/acceptance/test-set-v4/verify.mjs
```

项目结构：

```text
packages/server          NestJS API、Bull 队列与 ServiceCheck 业务
packages/dashboard       Next.js 工作台
packages/sdk             TypeScript SDK
packages/scenarios-core  多轮场景执行与 Provider 适配
data/servicecheck        可公开的数据清单和筛选产物
examples/servicecheck-experience  本地体验知识库与合成对话
docs/servicecheck        架构决策、里程碑与验收证据
```

## 公开部署说明

GitHub 用于源码下载和协作；GitHub Pages 无法运行 NestJS、MongoDB、Redis 和 Bull。若后续需要公网体验，可使用 [deploy/servicecheck/README.md](deploy/servicecheck/README.md) 的单机 Linux + Docker Compose + Caddy 方案。

## 开源与致谢

本项目基于 [chanl-eval](https://github.com/chanl-ai/chanl-eval) 二次开发，保留其 Next.js、NestJS、MongoDB、Redis/Bull 等基础能力，并新增 ServiceCheck 产品链路。代码按 [MIT License](LICENSE) 发布；第三方数据归属与使用限制见 [data/servicecheck/sources/licenses/ATTRIBUTION.md](data/servicecheck/sources/licenses/ATTRIBUTION.md)。
