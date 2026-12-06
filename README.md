# NAS Navigation · NAS 导航

NAS Navigation v4 是自托管的服务导航。构建生成个人页和静态访客首页，可用已有 Nginx 或 Docker 部署。

如果你从 v3 升级，可以先看新版用法、配置迁移和两个入口的验证步骤。 [v4 更新说明](docs/V4.md)

项目使用原生 HTML、CSS 和 JavaScript，参考 Homepage 的分组与搜索，以及 Sun-Panel 的双地址与分组整理。 [上游参考](UPSTREAM.md)

**本仓库只包含程序代码、文档和虚构示例。** 示例地址使用文档保留 IP `192.0.2.10` 和域名 `nas.example.com`，不指向实际设备。仓库不包含个人服务清单、浏览器导出、备份、现场报告、截图、账号或凭据。HTTP 检测默认关闭。

## 功能

- 个人页提供服务卡片和收藏。访客首页单独构建，访问检测接口需要符合个人页的访问条件。
- 每个入口可填写独立的内网、外网地址，支持不同协议、端口和路径。
- 分组可折叠。整理时可拖动、调整顺序或移动卡片，手机可选择两列紧凑或单列详情。
- 名称、说明、标签搜索；`Ctrl+K` / `/` 聚焦，方向键选择，Enter 打开；可接入自己的 SearXNG。
- 深色、浅色和跟随系统主题，支持内网、外网和自动链接模式。
- 浏览器本地保存配置。导入 JSON 时可按分组预览，选择保留或更新冲突项，也可恢复整份配置。
- 兼容 v3 和旧版浏览器配置，迁移时保留原链接和旧存储键。
- 可选的固定目标同源 HTTP 检测，区分入口响应、需要登录、访问受限和响应异常。
- 无前端第三方依赖、CDN、外部字体或遥测脚本。

## 本地快速预览

需要 Node.js 22 或更新版本，无须安装依赖包：

```sh
git clone https://github.com/longyun001/nas.git
cd nas
node build.mjs
node --test tests/*.test.mjs
node server.mjs
```

个人页在 `http://127.0.0.1:8877/`，访客首页在 `http://127.0.0.1:8877/guest`。默认展示三个虚构服务。卡片和偏好按浏览器来源保存在 localStorage，换设备或访问地址时可通过导出和导入迁移。

## 配置自己的服务

复制示例为本地配置；该文件已被 Git 忽略。

```sh
cp config.example.mjs config.local.mjs
```

PowerShell 可使用：

```powershell
Copy-Item config.example.mjs config.local.mjs
```

在 `config.local.mjs` 设置主机、可信局域网范围和服务，再运行 `node build.mjs`。服务卡片也可在个人页直接编辑。 [配置说明](docs/CONFIGURATION.md)

构建会将主机及默认服务写入 HTML 和 Nginx 配置，所以 `config.local.mjs`、`dist/`、`deploy/` 和个人导出文件都不属于本仓库的公开发布内容。

## 部署

使用 Docker Compose：

```sh
docker compose up -d --build
```

默认只映射到本机 `http://127.0.0.1:8880/`。个人页需要配置 Nginx 收到的可信连接来源及内网主机名。Docker 镜像包含构建时的本地配置，应保存在自己的部署环境中。 [部署说明](docs/DEPLOYMENT.md)

公开静态托管使用 `dist/guest.html`。个人页为 `dist/index.html`，应部署在受控的内网站点上。需要按来源分流或开启入口检测时，使用生成的 Nginx 配置。

## 状态的含义

| 显示 | 含义 |
|---|---|
| 入口响应 | 收到 2xx 或 3xx HTTP 响应 |
| 需要登录 | 收到 HTTP 401 |
| 访问受限 | 收到 HTTP 403 |
| 响应异常 | 收到 5xx |
| 检测失败 / 未检测 | 没有取得可验证的结果 |

检测只表示部署服务器到固定内网 HTTP 入口的响应，不能证明容器或业务健康，也不代表独立外网可达。自定义地址未匹配固定目标时不会套用其他服务的状态。

## 目录与检查

```text
config.example.mjs       虚构示例配置
config.mjs               本地配置加载及字段校验
src/                     页面、样式、图标、交互与核心逻辑
build.mjs                个人页、访客首页与 Nginx 配置生成
server.mjs               仅监听回环地址的开发预览
tests/                   核心行为、配置与构建测试
docs/                    配置、部署和隐私说明
release-files.json       公开发布文件白名单
scripts/check-public.mjs 发布前检查
```

```sh
node build.mjs
node --test tests/*.test.mjs
node scripts/check-public.mjs
```

测试覆盖旧配置迁移、双地址、分组整理、导入冲突、CSP 哈希、访客页面与固定检测配置。

发布与隐私边界见 [隐私说明](docs/PRIVACY.md)。上游代码和许可证链接见 [参考记录](UPSTREAM.md)。
