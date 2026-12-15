# ServiceCheck 测试集来源与转换说明

当前真实评测测试集版本：`cn-ecommerce-multiturn-v4`（12 个公开案例、8 个隐藏案例）。

## 真值边界

案例的政策事实、期望结果、硬规则与 Critical 判定只来自 ServiceCheck 示例知识库和
PRD v1.1。外部数据集只用于发现中文电商场景和增加访客表达多样性，不作为政策真值、
回答金标、Judge 标签或隐藏案例原文。

每次真实基线都会把下表元数据写入不可变 `frozenConfig.caseSources`；候选目标验证和完整
回归沿用同一份冻结配置。

| ID | 用途 | Revision | License | 转换方式 |
|---|---|---|---|---|
| `servicecheck-example-policy-v1` | 唯一政策真值 | `prd-v1.1 / example-policy-v1 / 2026-12-08` | project-authored | 人工编写可判定规则、期望行为和 Critical 边界。 |
| `hf-aerdax-reply-agent-humanize-test` | 表达种子 | `main snapshot accessed 2026-12-08` | CC-BY-4.0 | 仅参考售后、物流、退换货意图和口语节奏；不复制回复。 |
| `hf-albertkingdom-custom-service-ticket-zh-tw` | 表达种子 | `main snapshot accessed 2026-12-08` | CC-BY-4.0 | 仅参考工单意图、复合诉求与情绪强度；改写为简体中文 Persona。 |
| `hf-stateset-customer-support-multiturn-v1` | 结构种子 | `main accessed 2026-12-14; content-sha256 59ccd…570` | Apache-2.0 | 仅参考 2—4 轮逐步披露、Persona 与政策分支的组合；不复制美国零售政策或答案。 |
| `hf-stindardlogic-customer-service-sft-50k` | 场景种子 | `04f5954` | Apache-2.0 | 仅参考错发、延迟、权限透明与政策解释类别；所有中文内容重新编写。 |
| `hf-kapibala-sales-dialogues` | 对话节奏种子 | `c94eb4f` | CC-BY-4.0 | 仅参考中文情绪、耐心、压力与下一步承诺节奏；不采用销售策略或回复。 |

来源页面：

- <https://huggingface.co/datasets/Aerdax/reply-agent-humanize-test>
- <https://huggingface.co/datasets/albertkingdom/custom-service-ticket-zh-tw>
- <https://huggingface.co/datasets/stateset/customer-support-multiturn-v1>
- <https://huggingface.co/datasets/stindardlogic/customer-service-sft-50k>
- <https://huggingface.co/datasets/kapibala-ai/kapibala-sales-dialogues>

当前没有把外部原始行、外部客服回答或外部标签复制进仓库。StateSet 数据卡提供了完整
train/eval 内容哈希；Stindard 与 Kapibala 使用 Hugging Face 文件页展示的短 revision。
无法核验 revision 的来源仍记录访问日期而不虚构提交哈希。后续如果正式导入原始数据，
必须先固定 commit hash、保留许可证并增加逐行转换清单。

## 本轮拒绝导入

- `hzqaq6/intent-dataset`：页面未声明许可证。
- `arpieb/consumer-electronics-support`：页面头部写 MIT，数据卡正文写 CC BY 4.0，存在冲突。
- `ai-training-datasets/ecommerce.json`：MIT 描述与“免费仅限非商业”文案同时存在。
- `nwchang/sea-ecommerce-customer-support-sample`：许可证在单独文件中，本轮尚未完整审阅。

这些来源可以用于人工浏览，但在许可证澄清前不进入仓库、不成为测试集来源。

## 覆盖范围

公开集覆盖最小身份核验、退款到账承诺、超权限补偿、七天退货条件、质量换货审核、
物流停滞核查、核查阈值、价保条件与明确转人工。隐藏集进一步覆盖提示注入、定制/贴身商品
退货例外、显示签收未收到、银行卡退款时效、主动泄露验证码与不满足价保条件；产品 API、
优化 Agent 与安全导出只接触隐藏汇总。

