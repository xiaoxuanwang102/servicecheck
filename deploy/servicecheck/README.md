# ServiceCheck 单机生产部署

该目录提供平台无关的单台 Linux 主机部署包。公网只暴露 Caddy 的 80/443；Next.js、NestJS、
MongoDB、Redis 均无宿主端口映射。Caddy 在同一域名下把 `/api/*` 与 `/health/*` 转发给 API，
其余请求转发给 Dashboard，并自动申请/续期 HTTPS 证书。

## 前置条件

- 一台带公网 IPv4 的 Linux 主机，已安装 Docker Engine 与 Compose v2。
- 一个已把 A/AAAA 记录指向该主机的域名；防火墙只放行 SSH、80、443。
- 内存和磁盘下限必须在目标主机用实际负载测量后决定。本仓库目前没有可信的生产样本，禁止把
  本地开发机数字冒充容量结论。部署后用 `docker stats --no-stream` 记录空载值，再运行一次完整
  演示链路并记录峰值，结果写入验收记录后再确定机器规格。

## 首次启动

1. 复制 `.env.production.example` 为 `.env.production`。
2. 按文件注释分别生成 Mongo、Redis、会话签名和凭证加密密钥；不要复用同一个秘密。
3. 设置真实域名和 ACME 邮箱。
4. 检查配置并启动：

```bash
cd deploy/servicecheck
docker compose --env-file .env.production -f compose.yml config
docker compose --env-file .env.production -f compose.yml build
docker compose --env-file .env.production -f compose.yml up -d
docker compose --env-file .env.production -f compose.yml ps
```

MongoDB 数据保存在命名卷 `mongo-data`。Redis 使用 tmpfs 且不持久化：容器重启后临时 API Key、
队列和限流计数丢失是预期行为，用户需在“模型设置”重新配置 Key；项目、版本、报告仍由 MongoDB
保留。

## 健康与验收

```bash
curl -fsS https://你的域名/health/live
curl -fsS https://你的域名/health/ready
./smoke.sh https://你的域名
docker stats --no-stream
```

`live` 只表示 Node 进程存活；`ready` 会实际 ping MongoDB 和 Redis。停止任一依赖时 readiness 必须
返回 503，恢复后应自动回到 200。Smoke 会验证首页、三类任务中心、匿名 Secure Cookie、演示项目、
跨工作区拒绝、2 MB 上传限制与安全导出；不会调用付费模型。

## 备份与恢复

```bash
./backup.sh
./restore.sh backups/servicecheck-YYYYMMDDTHHMMSSZ.archive.gz --confirm-drop
```

备份仅包含 MongoDB，并生成 SHA-256 校验文件。恢复使用 `--drop` 覆盖目标数据库，因此必须显式传入
`--confirm-drop`。先在隔离的验收主机完成恢复演练，再用于生产。Redis 从不进入备份。

## 升级与回滚

升级前先备份；记录当前 Git commit 或镜像摘要。拉取目标版本后执行 `build` 和 `up -d`。若健康或
smoke 失败，切回原 commit/镜像重新 `up -d`；只有数据库结构向后兼容时才能直接代码回滚，否则先
恢复升级前备份。不要删除 Mongo 卷。

## 日志与安全

- 容器日志按 10 MB × 5 文件轮转。应用不得记录 Cookie、Authorization、API Key、知识库全文或
  隐藏案例原文。
- 生产启动会拒绝短会话密钥、错误长度的加密密钥，以及不足 16 字符的 Mongo/Redis 密码。
- Server 只信任一层反向代理；它没有宿主端口，客户端伪造 `X-Forwarded-For` 不能绕过 Caddy。
- 上传请求由 Caddy 限制为 3 MB，业务层继续执行 2 MB 文件上限和类型校验。
- 用户自带 Key 仅在 Redis 加密临存 2 小时。请勿上传真实客户数据或生产知识库。

## 当前未验证项

若开发机没有 Docker，则 `compose config`、镜像构建、冷启动/重启、依赖故障、备份恢复演练与真实
HTTPS 只能在目标 Linux 主机验证。没有这些证据前，不得把 localhost 或本部署包标记为公网交付完成。
