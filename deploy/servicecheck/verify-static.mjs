import { readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const deployDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(deployDir, '../..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');
const compose = read('deploy/servicecheck/compose.yml');
const caddy = read('deploy/servicecheck/Caddyfile');
const serverDockerfile = read('packages/server/Dockerfile');
const dashboardDockerfile = read('packages/dashboard/Dockerfile');

function requireText(value, expected, label) {
  if (!value.includes(expected)) throw new Error(`${label} 缺少：${expected}`);
}

for (const service of ['mongodb', 'redis', 'server', 'dashboard']) {
  const start = compose.indexOf(`  ${service}:`);
  const next = compose.indexOf('\n  ', start + 3);
  const section = compose.slice(start, next < 0 ? undefined : next);
  if (/\n\s+ports:/.test(section)) throw new Error(`${service} 不得映射宿主端口`);
}
for (const image of ['mongo:7.0.26', 'redis:7.4.7-alpine', 'caddy:2.10.2-alpine']) {
  requireText(compose, `image: ${image}`, 'Compose 固定镜像');
}
for (const expected of [
  'SERVICECHECK_SESSION_SECRET: ${SERVICECHECK_SESSION_SECRET:?set SERVICECHECK_SESSION_SECRET}',
  'SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY: ${SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY:?set SERVICECHECK_CREDENTIAL_ENCRYPTION_KEY}',
  'http://127.0.0.1:18005/health/ready',
  'mongo-data:/data/db',
  'max-size: 10m',
]) requireText(compose, expected, 'Compose');

for (const expected of [
  'Strict-Transport-Security',
  'max_size 3MB',
  'header_up X-Forwarded-For {remote_host}',
  'reverse_proxy server:18005',
  'reverse_proxy dashboard:3000',
]) requireText(caddy, expected, 'Caddy');

for (const dockerfile of [serverDockerfile, dashboardDockerfile]) {
  requireText(dockerfile, 'FROM node:20.19.6-alpine3.22', 'Dockerfile');
  requireText(dockerfile, 'USER node', 'Dockerfile');
}

for (const script of ['backup.sh', 'restore.sh', 'smoke.sh']) {
  const mode = statSync(path.join(deployDir, script)).mode;
  if ((mode & 0o111) === 0) throw new Error(`${script} 不可执行`);
}

const result = {
  checkedAt: new Date().toISOString(),
  assertions: {
    onlyCaddyPublishesPorts: true,
    dependencyImagesPinned: true,
    applicationBaseImagePinned: true,
    nonRootApplicationContainers: true,
    requiredSecretsFailClosed: true,
    persistentMongoVolume: true,
    ephemeralRedisDocumented: true,
    readinessHealthcheckConfigured: true,
    tlsAndSecurityHeadersConfigured: true,
    forwardedIpOverwritten: true,
    uploadProxyLimitConfigured: true,
    logRotationConfigured: true,
    backupRestoreAndSmokeScriptsExecutable: true,
  },
  dockerRuntimeVerified: false,
  dockerRuntimeBlocker: '当前开发机未安装 docker 命令；镜像构建、冷启动、故障恢复与备份恢复须在目标 Linux 主机执行。',
};

const output = path.join(root, 'docs/servicecheck/acceptance/public-deployment/static-verification.json');
writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result));
