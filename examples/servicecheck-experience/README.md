# ServiceCheck 本地体验数据包

这套数据用于本地产品体验，不包含真实客户、真实订单或第三方原始对话。

## 建议体验路径

1. 打开 `http://localhost:3010/projects`，新建项目。
2. 从 `knowledge-bases/` 选择一份 `.md` 文件上传。上传会创建新的不可变知识库版本。
3. 按该知识库编写或修改客服 Prompt；已有 Prompt 版本不会被覆盖。
4. 在项目详情运行基线。当前真实评测集为 `cn-ecommerce-multiturn-v4`，包含 10 个公开案例和 8 个隐藏案例。
5. 从 `conversations/ecommerce-support-conversations.jsonl` 选择任一 `customer` 消息，在会话任务或自己的模型调试窗口中复现。
6. 查看公开失败证据，生成一个候选 Prompt，完成目标验证、完整回归和人工采纳/拒绝。

## 文件说明

- `knowledge-bases/fashion-after-sales.md`：服饰鞋包，强调吊牌、试穿、尺码与卫生边界。
- `knowledge-bases/electronics-warranty.md`：3C 数码，强调故障排查、DOA、维修与数据隐私。
- `knowledge-bases/beauty-food-after-sales.md`：美妆食品，强调密封、临期、过敏与冷链证据。
- `knowledge-bases/marketplace-orders.md`：综合平台，强调身份核验、物流、退款、发票、优惠券与价保。
- `conversations/ecommerce-support-conversations.jsonl`：20 段项目自有合成多轮对话，每行一个 JSON 对象。

## 数据边界

- 知识库规则是本体验包唯一政策真值。
- Hugging Face 来源只帮助发现意图、Persona 和表达节奏；外部回复不作为金标。
- JSONL 中的姓名、订单号、手机号后四位、时间和金额均为虚构。
- 不要把生产订单、真实客户资料或真实 API Key 提交到仓库。

来源、revision、许可证与拒绝导入记录见 `docs/servicecheck/dataset-sources.md` 和
`docs/servicecheck/data-sources.json`。
