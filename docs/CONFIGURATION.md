# 配置说明

v4.1 增加可选的根字段 `remoteKeys`，默认是空数组。仅 [HTTPS 构建](HTTPS.md) 会把选中的服务发布到登录后的家庭服务页。

程序优先加载本地 `config.local.mjs`，文件不存在时使用 `config.example.mjs`。更改后重新构建；配置有语法或校验错误时构建失败，不会静默退回示例。

## 构建配置

```js
export default {
  enableHealth: false,
  personalNetworks: ['127.0.0.1', '::1', '192.0.2.0/24'],
  excludedNetworks: ['192.0.2.1'],
  groups: ['效率工具', '搜索服务', '影音娱乐', '系统工具'],
  prefs: {
    theme: 'dark',
    network: 'auto',
    lanHost: '192.0.2.10',
    wanHost: 'nas.example.com',
    autoCheck: false,
    mobileLayout: 'compact'
  },
  services: [
    {
      key: 'notes',
      name: '示例笔记',
      icon: 'chat',
      description: '替换成自己的笔记服务',
      port: 8081,
      path: '/notes',
      lanUrl: 'http://192.0.2.10:8081/notes',
      wanUrl: 'https://notes.example.com/notes',
      group: '效率工具',
      tags: ['示例', '笔记'],
      favorite: true
    }
  ]
};
```

以上使用文档保留地址。`lanHost` 和 `wanHost` 填主机名或 IP。服务未填写独立地址时，用主机、端口和 `path` 生成通用链接。入口检测使用固定内网地址。

| 字段 | 说明 |
|---|---|
| `enableHealth` | 是否在生成的 Nginx 中开放固定 HTTP 检测，默认 `false` |
| `personalNetworks` | Nginx 允许的原始连接来源，填写 IPv4、IPv6 或 CIDR，默认仅回环地址 |
| `excludedNetworks` | 从上述范围排除的来源，可填网关等转发地址 |
| `prefs.theme` | `dark`、`light` 或 `system` |
| `prefs.network` | `auto`、`lan` 或 `wan` |
| `prefs.autoCheck` | 页面可见时每 60 秒检查；另需服务端已启用检测 |
| `prefs.mobileLayout` | `compact` 两列紧凑，`detail` 单列详情 |
| `groups` | 默认分组，服务的 `group` 须在其中 |
| `services[].key` | 唯一的小写字母、数字、连字符标识；以字母开头，最多 40 字符 |
| `services[].port` | 1—65535 整数，用于生成通用链接和固定检测 |
| `services[].path` | 通用链接及固定检测路径，默认 `/`。填写不含查询参数的完整路径 |
| `services[].lanUrl`、`services[].wanUrl` | 可选的完整内网及外网地址。每个链接可独立配置协议、端口和路径 |
| `services[].access` | `lan` 强制通用 NAS 地址使用内网主机，默认 `auto` |
| `services[].icon` | 内置图标名或在页面编辑时使用短文本/emoji |
| `containerName` | 可选显示及搜索元数据；不会连接 Docker Socket |

使用 SearXNG 时保留一个 `key: 'searxng'` 的服务，修改名称和端口即可。内置图标包括 `grid`、`chat`、`search`、`download`、`music`、`nas`、`globe` 等，完整清单见 `src/icons.mjs`。

## 浏览器设置与迁移

浏览器中编辑服务、分组、收藏、主题和访问方式会保存到当前来源的 localStorage。构建配置是新浏览器的初始值；已有浏览器配置不会在刷新时被新默认值覆盖。“补充常用入口”可以添加缺少的模板服务。

自动访问模式按页面主机名选择内外网。相应的独立地址优先，其次使用通用地址，最后回退到唯一已填的地址。通用地址里已识别的 NAS 主机随模式切换。浏览器设置只影响卡片跳转。固定检测目标在本地构建配置中修改。

新版本写入 `nas-docker-dashboard-v4`，同一来源的 `nas-docker-dashboard-v3` 和 `nas-docker-dashboard` 留作迁移来源。迁移保留原链接，主动清空的列表仍为空。导入时可按分组预览，默认追加新入口并保留冲突项。恢复整份配置前会尝试保存本地副本。

## 可选 HTTP 检测

1. 在本地配置中设 `enableHealth: true`，填写部署服务器可访问的内网主机与端口。
2. 按部署说明重新构建并部署两个页面及 Nginx 配置，验证访客来源访问检测路径返回 404。
3. 在页面手动“检查入口”，或启用自动检查。

浏览器向同源 `/api/health/<固定服务键>` 发 HEAD。Nginx 对配置中的固定 HTTP 地址发无凭据 GET，返回入口响应和耗时。重定向会保留上游状态，未取得上游耗时时省略耗时。

固定检测不支持卡片的任意 URL、登录会话、路径参数或 HTTPS 上游。自定义 HTTPS 反代卡片仍可作为普通导航使用。检测接口有速率、超时和前端并发限制，但不会代替反向代理访问控制。

本机开发检测还需设置 `NAV_ENABLE_CHECKS=1` 再启动 `server.mjs`。该模式明确显示“本机内网 HTTP 检测”；它与生产 Nginx 的检测来源不同。
