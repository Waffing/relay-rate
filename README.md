# 中转站实际价格倍率检测网

[在线计算](https://bl.bhsq.top/) · [多站对比](https://bl.bhsq.top/#compare) · [管理后台](https://bl.bhsq.top/admin)

填写中转倍率和缓存命中率，即可估算一次模型请求的人民币成本，并换算成统一充值基准下的满缓倍率。命中率需要从自己的账单或使用记录中取得。网站不调用模型、不消耗额度，也无需提供 API Key。

## 使用方法

1. 选择模型，输入倍率和缓存命中率。默认按 GPT-6.3 Astra、0.03×、80% 命中、150K 输入和 200 输出计算。
2. 在「进阶设置」里调整输入、计费输出和购买每美元额度实际花费的人民币金额。支持一次比较多个输入量。Claude 可将部分未命中输入指定为缓存写入。
3. 点击「加入对比」保存站点。多站对比共用当前模型、档位和用量，每个站点独立设置倍率、命中率和充值成本。价格升降序、最低价标记和节省比例会随输入变化。
4. 通过右上角切换琉璃光影、极简白昼、温润纸笺或深夜琉璃。主题和个人对比列表仅保存在当前浏览器。清理站点数据会清除这些记录。

## 计算口径

1K = 1,000 tokens。下式的输入量 `T`、输出量 `O`、缓存写入量 `W` 均以百万 tokens 计。`H` 是命中比例，`R` 是站点倍率，`E` 是购买 1 美元额度的人民币成本。`I`、`C`、`A`、`B` 分别代表普通输入、缓存读取、输出和缓存写入单价。

```text
官方原价（美元） = (T × (1 − H) − W) × I + T × H × C + O × A + W × B
实际花费（元）   = 官方原价 × R × E
满缓基准（元）   = (T × C + O × A) × 1
等效满缓倍率     = 实际花费 ÷ 满缓基准
```

满缓基准固定按 1 元购买 1 美元额度。比如默认 150K 请求的官方原价为 $0.296，满缓基准为 ¥0.068。当每美元充值成本从 1 元变成 2 元，实际花费从 ¥0.008880 变为 ¥0.017760，等效倍率从 0.1306× 变为 0.2612×。满缓基准为零时显示「无法计算」。写入量不能超过未命中输入量，付费推理 tokens 需计入输出。

| 默认输入 | 普通上传 | 缓存读取 | 输出 | 实际花费 | 等效满缓倍率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100K | ¥0.004800 | ¥0.000960 | ¥0.000240 | ¥0.006000 | 0.1250× |
| 150K | ¥0.007200 | ¥0.001440 | ¥0.000240 | ¥0.008880 | 0.1306× |
| 200K | ¥0.009600 | ¥0.001920 | ¥0.000240 | ¥0.011760 | 0.1336× |

计算使用 decimal.js，运算精度为 48 位有效数字，展示时舍入。每项独立显示，末位舍入可能产生微小差异。最终扣费以站点账单为准。

## 初始定价

2026 年 12 月 25 日核验。下表单位为美元 / 百万 tokens。在线费率以页面「官方定价」中的来源与核验时间为准。

| 模型 | 档位 | 普通输入 | 缓存读 | 输出 | 5 分钟缓存写 |
| --- | --- | ---: | ---: | ---: | ---: |
| [GPT-6.3 Astra](https://openai.com/index/introducing-gpt-6-3-astra/) | 标准 | 8 | 0.40 | 40 | — |
| [GPT-6.2 Astra](https://openai.com/index/introducing-gpt-6-2-astra-sol/) | 标准 | 8 | 0.40 | 40 | — |
| [GPT-6.2 Sol](https://openai.com/business/pricing/#api) | 标准 | 2 | 0.10 | 10 | — |
| [Claude Opus 5.6](https://claude.com/pricing) | 标准 | 4 | 0.20 | 20 | 5 |
| [Claude Opus 5.5](https://claude.com/pricing) | 标准 | 4 | 0.20 | 20 | 5 |
| [DeepSeek V4.1 Flash](https://api-docs.deepseek.com/quick_start/pricing/) | 峰时 | 0.30 | 0.006 | 1.20 | — |
| DeepSeek V4.1 Flash | 谷时 | 0.15 | 0.003 | 0.60 | — |
| [DeepSeek V4 Pro](https://api-docs.deepseek.com/quick_start/pricing/) | 峰时 | 1.32 | 0.044 | 3.96 | — |
| DeepSeek V4 Pro | 谷时 | 0.66 | 0.022 | 1.98 | — |

- 当前未核实这些标准费率按思考强度单独计价。后台允许添加独立的思考强度、时段和上下文档位。档位由用户手动选择，输入量超出已核验范围时提示按选中费率估算。上述 OpenAI 标准价格的已核验范围为 272K 以下。
- DeepSeek 默认选峰时。北京时间周一至周五 09:00–12:00、14:00–18:00 为峰时，中国法定节假日除外。历史 V3、R1 接口初始停用且未填入推测价格，启用前需录入可追溯的历史费率和核验日期。
- 初始定价只在创建数据库时写入。升级应用会沿用已有数据库中的设置和价格。

## 本地启动

需要 Node.js 24 或更新版本及 npm。Linux 和 macOS 在项目根目录执行以下命令。

```sh
git clone https://github.com/Waffing/relay-rate.git
cd relay-rate
./start.sh
```

脚本在没有 `.env` 和外部管理密码时自动生成本机专用随机密码，随后安装锁定依赖、构建并启动服务。访问 [首页](http://localhost:3000) 和 [后台](http://localhost:3000/admin)。首次登录只需输入 `.env` 中的 `ADMIN_PASSWORD`，无需用户名。已有 `.env` 会保留，空白密码会阻止启动。

要手动启动，可将 `.env.example` 复制为 `.env`，填写密码后依次执行 `npm ci`、`npm run build`、`npm start`。开发时执行 `npm run dev`，浏览器打开 Vite 显示的地址。开发代理的后端端口为 3000。

| 环境变量 | 用途 | 默认值 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | 必填，初始化或重置管理密码，12–1024 个字符，建议使用独立随机值 | 无 |
| `PORT` | 直接运行 Node 时的监听端口 | `3000` |
| `DATA_DIR` | 直接运行时的 SQLite 存放目录 | `./data` |
| `SECURE_COOKIES` | HTTPS 部署设为 `1`，本地 HTTP 保持 `0` | `0` |
| `TRUST_PROXY` | 仅在单层受信反向代理后设为 `1` | `0` |
| `HOST_PORT` | Compose 仅绑定宿主机回环地址的端口 | `17843` |
| `DOCKERFILE` | Compose 构建入口，可指定 `deploy/Dockerfile.runtime` | `Dockerfile` |
| `RELEASE` | 本地镜像标签，建议使用提交短哈希 | `local` |

## 后台和定价更新

- 在「模型定价」中管理厂商、费率、上下文范围、排序、来源和启用状态。首个档位为默认档位。停用或删除默认模型前，先在「网站设置」中选择其他启用模型。
- 点击「核验官网定价」后，服务端仅访问代码中预设的厂商页面。仅已启用的内置模型与受支持档位参与，手工新建档位单独维护。若官网格式改变、请求超时或字段缺失，对应项目保留原价。预览有效期 15 分钟。检查差异和来源后，勾选并确认发布。
- 「发布历史」可查看最近 50 条官网发布或回滚记录。相关模型被后续修改时，系统会阻止旧记录覆盖新值。手工编辑模型和设置直接生效，不计入官网发布历史。
- 「网站设置」支持默认模型、输入输出、倍率、命中率、充值成本、快捷预设、书签开关、网站标题、公告和说明文字。「中转站书签」中的启用条目可供访客加载，请勿录入私密内容。
- 在后台顶部点击「修改密码」，输入当前密码并两次填写新密码，点击「保存新密码」。保存后所有设备都要重新登录，未发布的预览随会话清除。管理会话有效期 12 小时，使用 HttpOnly、SameSite=Strict Cookie、请求来源检查、CSRF 令牌和密码验证限速。
- 后台改密只在 SQLite 中保存带随机盐的 scrypt 验证值，服务器上的 `.env` 不会随之改写。保留数据库和原有 `ADMIN_PASSWORD` 即可在重启、更新时沿用后台设置的新密码。首次升级至支持改密的版本会清除旧会话。
- 忘记密码时，将 `.env` 中的 `ADMIN_PASSWORD` 更换为与原配置不同的随机值。用 Docker 部署时执行 `docker compose up -d --force-recreate --wait`，直接运行 Node 时重启服务。新的环境变量会重置管理密码并清除所有会话，请在普通升级时保持该值不变。

## Docker 与 VPS 部署

需要现代 Docker Engine 和 Docker Compose v2.20.2 或以上版本。首次安装时在项目目录中创建 `.env`，也可以自行从示例配置填写。下列命令只在文件不存在时生成密码。

```sh
umask 077
if [ ! -e .env ]; then
  printf 'ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env
fi
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:17843/api/health
```

默认 Dockerfile 进行多阶段构建。运行容器以普通用户身份启动，根文件系统只读，数据库位于 `relay-rate_db` 卷的 `/data/relay-rate.sqlite`。`GET /api/health` 检查数据库，`GET /api/public/config` 返回公开配置。Compose 限制内存、CPU 和日志大小。

小内存服务器可以先在开发机构建，再将 `dist/`、`deploy/Dockerfile.runtime`、`.dockerignore` 和 `compose.yaml` 按原目录结构复制到服务器。服务器 `.env` 中增加 `DOCKERFILE=deploy/Dockerfile.runtime` 和对应的 `RELEASE` 后执行 `docker compose up -d --build --wait`。构建和传输均不需要携带本机 `.env` 或数据库。

### Nginx 与 HTTPS

1. 先将域名指向 VPS。在 `.env` 设置 `TRUST_PROXY=1` 和 `SECURE_COOKIES=1`，重新执行 `docker compose up -d --wait`。不要对公网直接开放容器端口。
2. 参考 [虚拟主机示例](deploy/nginx.conf.example)，替换示例域名。先创建 `/var/www/relay-rate/.well-known/acme-challenge`，只启用 HTTP 段。使用本机实际运行的 Nginx 执行 `nginx -t` 和 `nginx -s reload`。
3. 执行 `certbot certonly --webroot -w /var/www/relay-rate -d example.org`，将域名替换为自己的域名。证书签发后启用 HTTPS 段，再检查并平滑重载。反代要覆盖 `Host`、`X-Forwarded-Proto` 和 `X-Forwarded-For`。
4. 启用 Certbot 续期定时器并配置续期成功后检查、重载 Nginx 的部署钩子。确认 HTTP 跳转、HTTPS 首页、`/admin` 和 `/api/health` 均正常。

### 升级、备份和回滚

```sh
docker compose ps
docker compose logs --tail=80 web
docker compose restart web
```

升级前保留上一版镜像标签、Compose 和 `.env` 的受限备份。Linux 上使用宿主机 SQLite 命令可在线导出一致的快照。备份包含会话和配置，请限制访问并保存在公开仓库之外。

```sh
umask 077
mkdir -p "$HOME/relay-rate-backups"
volume=$(docker volume inspect relay-rate_db --format '{{.Mountpoint}}')
snapshot="$HOME/relay-rate-backups/relay-$(date +%Y%m%d-%H%M%S).sqlite"
sqlite3 "$volume/relay-rate.sqlite" ".backup '$snapshot'"
sqlite3 "$snapshot" 'PRAGMA integrity_check;'
```

需要回退应用时，恢复上一版 Compose 配置和镜像标签，再执行 `docker compose up -d --no-build --wait`。若还要恢复数据库，应先停服并备份当前卷，将旧数据库及对应的 `-wal`、`-shm` 文件一起移到安全目录，再把快照复制为 `relay-rate.sqlite` 并恢复容器用户的写权限。避免执行会删除数据库卷的 `docker compose down -v`。

## 开发与验证

前端使用 React、TypeScript、Vite、Tailwind CSS 和 Motion，后端使用 Express、Zod 与 Node 内置 SQLite。主要代码位于 `client/`、`server/`、`shared/`。服务端由 esbuild 打包，运行时只需 `dist/` 和 Node.js。

```sh
npm ci
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:ui
npm audit --registry=https://registry.npmjs.org
```

浏览器测试启动独立临时服务和内存数据库，模拟官网变价，覆盖计算、主题、移动端、复制、站点排序与持久化、后台编辑、发布、回滚、修改密码、重新登录及退出。截图保存在 `test-results/ui/`，不会提交到仓库。
