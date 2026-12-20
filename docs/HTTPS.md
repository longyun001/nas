# v4.1 · 登录后打开家庭服务

这个模式适合从外面访问少数指定的 Web 应用。内网个人页继续使用原有的来源地址与主机名规则。外网首页只提供登录链接。通过 Authelia 登录后，家庭服务页按配置顺序显示卡片。每个应用子域也检查同一登录会话。应用本身的登录和权限继续生效。

只需内网导航时，沿用 [普通部署](DEPLOYMENT.md) 即可。下文的域名、服务、邮箱均为虚构示例。模板只在本机监听，不会创建 DNS 记录、申请证书、配置路由器或开启防火墙。

## 1. 选定服务

在解压后的项目根目录操作。需要 Node.js 22 或以上版本、Docker Compose 和自己管理的 DNS 区域。首次部署复制 `config.example.mjs` 为 `config.local.mjs`。已有本地配置时直接编辑原文件。

- `prefs.wanHost` 填自己的域名，例如 `nas.example.com`。`prefs.lanHost` 填网关容器能连接的内网服务主机。两个字段都不带协议或端口。
- `personalNetworks` 与 `excludedNetworks` 继续控制内网个人页。请按网关实际看到的来源设置，公网流量经代理或地址转换后也要复核。
- 在配置的最外层填写 `remoteKeys: ['notes'],`。每个值须对应 `services` 中唯一的 `key`。示例会转发到内网主机的 HTTP 8081 端口。先改为自己的服务和端口。
- 仅支持独占端口、根路径 `/` 且没有自定义地址的 HTTP 服务。`access: 'lan'`、端口 8880、保留名称 `home` 和 `login` 均不能加入。请核对端口对应的整个应用及其接口都适合经网关访问。不要选择管理后台或只供内网调用的接口。

```sh
node remote/build.mjs
```

命令同时构建普通页面、Nginx 配置和 `runtime/` 下的本地文件。第一次构建生成两份随机密钥，重建会沿用它们。请将 `runtime/auth/` 作为整体加密备份，限制本机读取权限。不要提交该目录、部署产物或本地配置。空列表会阻止新建 HTTPS 配置。要停用已运行的网关，请执行第 5 节的停止命令。

## 2. 准备域名和证书

| 用途 | 示例地址 |
|---|---|
| 访客首页 | `https://nas.example.com:8880/` |
| 登录 | `https://login.nav.nas.example.com:8880/` |
| 家庭服务页 | `https://home.nav.nas.example.com:8880/` |
| 笔记服务 | `https://notes.nav.nas.example.com:8880/` |

将所需域名指向同一个入口。证书要覆盖首页及所有子域，例如同时包含 `nas.example.com` 与 `*.nav.nas.example.com`。把完整证书链保存为 `runtime/tls/fullchain.pem`，对应私钥放入 `runtime/tls/key.pem`。将私钥权限限制为网关可读。仅在 `nav` 子域范围托管自己信任的应用，该范围内会使用共享登录会话。

## 3. 在部署主机上创建账号

在终端交互输入新密码，参考 [Authelia 的 Argon2 命令](https://www.authelia.com/reference/cli/authelia/authelia_crypto_hash_generate_argon2/)。

```sh
docker run --rm -it --network none --entrypoint authelia authelia/authelia:4.39.28 crypto hash generate argon2
```

新建 `runtime/auth/users.yml`。将下方占位文字替换成输出中以 `$argon2id$` 开头的完整摘要，并替换示例用户名和邮箱。不要把明文密码写进文件或命令行。

```yaml
users:
  demo:
    displayname: "Demo"
    password: 'REPLACE_WITH_YOUR_ARGON2ID_DIGEST'
    email: 'demo@example.invalid'
    groups: []
```

模板使用单因素登录。会话闲置 30 分钟或登录满 8 小时后失效。所有通过登录的用户均可进入所选服务，具体数据权限由各应用控制。

## 4. 在本机验收，再决定对外开放范围

两个 Compose 模板都使用 8880 端口。同一主机切换前先停用占用此端口的旧实例，保留原配置。先核对 [Nginx 同端口分流](https://nginx.org/en/docs/stream/ngx_stream_pass_module.html) 与 [Authelia 的 Nginx 集成](https://www.authelia.com/integration/proxies/nginx/) 所需模块。

```sh
docker compose -f compose.https.yaml config --quiet
docker compose -f compose.https.yaml run --rm --no-deps --entrypoint nginx gateway -t -c /etc/nav/nginx.conf
docker compose -f compose.https.yaml up -d
docker compose -f compose.https.yaml ps
```

默认仅绑定 `127.0.0.1:8880`。本机验收时让上表的实际域名临时解析到本机，使用与证书匹配的域名访问。不要关闭证书验证。

1. 用无痕窗口打开 HTTP 首页，应跳转到同域名的 HTTPS 访客首页。访客看不到服务名称或内网地址，访问 `/api/health` 应返回 404。
2. 未登录时直接访问家庭页或应用子域，应进入登录页。登录后核对卡片和目标地址，再验证应用原有的登录与权限。
3. 退出网关会话，重新访问应用子域，确认重新要求登录。另行退出已登录的应用会话。
4. 若需从外网使用，先在本机复制一份 `compose.https.yaml` 为 Git 忽略的 `compose.local.yaml`，将端口绑定地址改为受控接口地址。停止测试实例，再用 `-f compose.local.yaml` 启动。仅向该入口转发 TCP 8880。不要直接映射认证端口和应用端口。
5. 从独立移动网络重做前三项，并确认用内网主机名访问时无法从公网获得个人页。不能确认真实来源时，先将 `personalNetworks` 设为空数组。部分应用还需要在自身设置中配置对外 URL 和允许的来源。

## 5. 更新与回退

下列命令使用示例文件名，若用了本地副本，请换成实际启动时的文件名。

```sh
docker compose -f compose.https.yaml down
```

先停用入口并撤回对外转发。修改 `remoteKeys` 后重新构建、检查和启动。重建失败时不要启动旧的生成文件。浏览器里删除卡片不会撤销网关权限。

回退到普通导航时保留 `runtime/` 的私有备份，按 [普通部署](DEPLOYMENT.md) 重新构建。复核原有内网访问与访客页，确认外网服务子域已停止访问。
