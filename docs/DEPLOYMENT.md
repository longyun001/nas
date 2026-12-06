# 部署、更新与回滚

## Docker Compose

先创建 `config.local.mjs`，填写内网主机和允许访问个人页的连接来源。 [配置说明](CONFIGURATION.md)

```sh
docker compose up -d --build
```

最终镜像由 Nginx 提供两个页面。Compose 默认将端口映射到 `127.0.0.1:8880`。局域网部署时，在本地 Compose 文件把端口映射到自己的内网地址，并在 `personalNetworks` 填写可信客户端范围。

Docker 或反向代理可能改变 Nginx 看到的连接来源。若内网请求返回访客页，核对请求主机名和 Nginx 的原始连接地址。公网反代保留外网主机名。部署使用网关转发时，将该转发地址从个人页可信范围排除。

启用检测时，确认容器能访问配置中的固定内网目标。若为导航自身创建卡片，按实际端口设置链接。

## 已有 Nginx 或静态托管

执行 `node build.mjs` 后，将以下文件部署到带 `ngx_http_realip_module` 的 Nginx。

| 构建文件 | Nginx 路径 |
|---|---|
| `dist/guest.html` | `/usr/share/nginx/html/index.html` |
| `dist/index.html` | `/etc/nginx/nav-personal.html` |
| `deploy/default.conf` | `/etc/nginx/conf.d/default.conf` |
| `deploy/nav-health-common.conf` | `/etc/nginx/nav-health-common.conf` |

生成的 `default.conf` 由 Nginx 的 `http {}` 包含。并入已有站点时先备份原配置，再用 `nginx -t` 检查、重载和验证。已有 Nginx 容器可将上述四个文件只读挂载。

Nginx 同时检查原始 TCP 连接来源和请求主机名。匹配可信来源和内网主机名才返回个人页。其他请求得到访客首页，访问个人页内部路径与检测接口时返回 404。

公开静态站点仅使用 `dist/guest.html`。个人页可以放在已有内网静态站点。修改界面脚本应编辑 `src/` 后重新构建，以更新 CSP 哈希。

## 更新与回滚

1. 从个人页导出浏览器配置，备份两个 HTML 文件和配套 Nginx 配置。
2. 更新代码后重新构建并测试。执行 `nginx -t` 后重载 Nginx。
3. 验证内网个人页、外网访客首页、服务跳转和检测口径。从独立外网复测远程入口及访客访问限制。
4. 回滚时恢复上一版页面和配套 Nginx 配置，检查语法再重载。Docker 也可切回本地备份镜像。回到 v4 之前应核对该版本的访客展示规则。

浏览器配置与 Web 文件分开保存。恢复旧页面不会自动恢复浏览器卡片，清空浏览器数据也不会删除服务器上的应用。

## 验证范围

仓库测试覆盖核心逻辑、配置、CSP、访客页面和 Nginx 配置生成。实际容器、网络和服务连接按部署环境验证。
