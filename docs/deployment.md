# 部署说明

## 当前部署状态

- 仓库：<https://gitee.com/hlxii63/word_gunmu>
- 平台：腾讯云 EdgeOne Makers（原 EdgeOne Pages）
- 项目 ID：`makers-ltx2g5w0tvv2`
- 默认域名：<https://word-gunmu.edgeone.run>
- 代码源：Gitee `master` 分支，推送后自动构建部署
- 后端：`cloud-functions/api/[[default]].js`
- 持久化：EdgeOne Blob（命名空间 `wordgunmu`）

### 默认域名的 401 限制

`word-gunmu.edgeone.run` 是平台默认域名。根据 EdgeOne 的规则：

- **非中国大陆网络**可以直接访问默认域名。
- **中国大陆网络**访问默认域名必须带 `?eo_token=...&eo_time=...` 的限时预览参数，链接有效期约 3 小时；直接打开会返回 `401 eo_time missing`。
- 这个限制不是项目配置错误，也不是 Gitee / 函数的问题。

要获得长期可访问的地址，需要二选一：

1. **绑定自定义域名**（推荐）
   - 项目加速区域是“全球可用区”或“中国大陆可用区”时，域名必须完成 ICP 备案。
   - 项目加速区域是“全球可用区（不含中国大陆）”时，绑定自定义域名不需要备案，但中国大陆访问速度取决于跨境线路。
2. **继续使用控制台的“预览”按钮**生成 3 小时链接，仅适合临时测试。

## EdgeOne 项目配置

项目根目录需要包含：

```text
index.html
community.html
account.html
upload.html
admin.html
player.html
editor.html
play.html
css/
js/
data/
cloud-functions/
edgeone.json
package.json
```

`edgeone.json`：

```json
{
  "installCommand": "npm install --omit=dev",
  "cloudFunctions": {
    "nodejs": { "maxDuration": 60 }
  }
}
```

`package.json` 里的 `@edgeone/pages-blob` 是社区持久化依赖。`cloud-functions/package.json` 声明该目录使用 ESM。

### 必须配置的环境变量

在 EdgeOne 项目 → 设置 → 环境变量中添加：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `SEED_ADMIN_PASSWORD` | 是 | 首次初始化开发者 `hlxii63` 的密码；只放服务端，不写进仓库 |

修改环境变量后必须重新部署。第一个 `/api/*` 请求会创建 `hlxii63`（`developer` / `active`），之后不会重复创建。

> 初始化后建议在 `account.html` 或后台重置密码；当前版本没有“忘记密码”邮件流程。

### 连接 Gitee

1. 在 EdgeOne 控制台新建项目，选择“导入 Git 仓库”。
2. 授权 Gitee，选择 `hlxii63/word_gunmu`，分支 `master`。
3. 构建命令留空；安装命令可用 `npm install --omit=dev`；输出目录留空（根目录）。
4. 部署完成后访问 `/api/health`，应返回：

```json
{ "ok": true, "service": "word-gunmu", "version": 2, "seeded": true }
```

如果返回 `seed_not_configured`，说明环境变量没设置或没有重新部署。

### 部署后自检

- `community.html` 能读取题库；没有关卡时显示空状态。
- `account.html` 可以用 `hlxii63` 登录；`admin.html` 能看到后台。
- 注册一个新账号，状态为“待审核”；开发者后台能看到并可通过。
- 上传一份本机示例关卡，社区出现卡片；打开试玩页能看到全站进度。
- 作者点“标答”能看到金色 / 绿色虚线；普通玩家和开发者看不到。
- 用普通玩家访问 `/api/levels/<id>/answers`，应返回 403。
- 手机宽度下社区卡片、后台行、试玩棋盘不横向溢出。

## 本地预览

```bash
cd word_gunmu
npm install
python3 -m http.server 8080
```

打开 `http://127.0.0.1:8080/`。

本地静态服务器**没有** `/api` 和 Blob，因此：

- 本机关卡库、编辑器、试玩可以正常使用。
- 社区页面会提示连接不到服务；需要部署到 EdgeOne 或自行 mock API 才能联调社区。
- 不要直接双击 `file://` 打开，部分浏览器会限制 localStorage。

## 备选托管

| 平台 | 静态页面 | 社区后端 |
| --- | --- | --- |
| EdgeOne Makers | ✅ | ✅ Cloud Functions + Blob |
| Netlify Drop | ✅ | ❌ 需另接函数 / 数据库 |
| Cloudflare Pages | ✅ | ❌ 需另接 Workers / D1 |
| GitHub Pages | ✅ | ❌ 纯静态 |
| 自有服务器 | ✅ | 需自行部署 Node API 与数据库 |

如果换到纯静态托管，`community.html`、`upload.html`、`admin.html` 仍会显示，但 API 不可用；本机编辑器和试玩不受影响。

## 常见问题

### 首页能开，社区接口 404

确认 `cloud-functions/api/[[default]].js` 已提交，且 EdgeOne 项目识别到 `cloud-functions` 目录。静态资源优先于函数路由，`/api/*` 不应被静态文件占用。

### 所有 `/api/*` 返回 500

看 EdgeOne 函数日志。常见原因：

- 没有设置 `SEED_ADMIN_PASSWORD`；
- `@edgeone/pages-blob` 未安装；
- 函数包没有带上 `_lib/core.cjs`。

### 默认域名打开 401

见上文“默认域名的 401 限制”。这是平台对默认域名的中国大陆访问限制，不是代码错误。

### 想改用 PostgreSQL

当前账号的 EdgeOne PostgreSQL 还未开通（控制台提示需要申请）。Blob 版本适合小规模社区；开通 PostgreSQL 后，可以把 `cloud-functions/_lib/store.js` 替换为 `@edgeone/makers-pg` 实现，API 层不需要改。
