# 部署说明

## 当前部署状态

- 仓库：<https://gitee.com/hlxii63/word_gunmu>
- 平台：腾讯云 EdgeOne Makers（原 EdgeOne Pages）
- 海外项目：`makers-ltx2g5w0tvv2`，默认域名 <https://word-gunmu.edgeone.run>，区域 global，自动跟随 Gitee 推送部署
- 大陆项目：`makers-tlhgrdwceuvg`，默认域名 <https://word-gunmu-cn.zh-cn.edgeone.cool>，区域 mainland，需手动触发部署
- 代码源：Gitee `master` 分支
- 后端：`cloud-functions/api/[[default]].js`
- 持久化：EdgeOne Blob（命名空间 `wordgunmu`）

### 默认域名只有 3 小时预览链接

平台已经不提供长期可用的默认域名。实测（2026-12，两个项目分别部署 `3a3306b`）：

| 项目 | 默认域名 | 直接访问 |
| --- | --- | --- |
| 海外（global） | `word-gunmu.edgeone.run` | `401 eo_time missing` |
| 大陆（mainland） | `word-gunmu-cn.zh-cn.edgeone.cool` | `401 eo_time missing` |

- 默认域名只接受带 `?eo_time=...&eo_token=...` 的限时预览链接，有效期约 3 小时；直接打开一律 401，国内外都一样。
- 控制台「预览」按钮会生成这种链接；这是平台规则，不是项目配置或函数的问题。
- `DescribePagesEncipherToken` 能取到 `Token` / `Timestamp`，但把这两个值原样拼进 `eo_time` / `eo_token` 会返回 `wrong token`，说明链接里的校验值不是直接取这个接口，不能靠脚本自造。

要获得长期可访问的地址，只能**绑定自定义域名**：

- 项目加速区域选 **global / overseas**：自定义域名**不需要 ICP 备案**，中国大陆访客走跨境线路，能用但速度一般。
- 项目加速区域含 **mainland**：加速快，但域名必须完成 ICP 备案。

绑定流程：`CreatePagesZoneCustomDomain`（或控制台域名管理）→ 按提示加 CNAME → 等归属验证和免费证书签发。域名在腾讯云 DNSPod 时，解析记录也可以通过 API 一起加。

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
    "maxDuration": 60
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

> 当前版本没有“忘记密码”或改密页面；初始化密码写在服务端环境变量里，后续版本再补账号安全流程。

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

## GitHub Pages（纯静态版）

如果只想要一个**长期、免费、能直接打开**的网址，可以把这个仓库发布到 GitHub Pages。当前线上地址是 <https://hlxii63.github.io/word_gunmu1/>（仓库名是 `word_gunmu1`）。它只有静态文件，所以社区功能会关闭：

| 功能 | GitHub Pages |
| --- | --- |
| 首页 / 本机关卡库 | ✅ |
| 出题编辑器、导入导出 | ✅ |
| 试玩（本机关卡） | ✅ |
| 社区题库、账号、审核、上传 | ❌ 显示「纯静态版」提示 |
| 社区共享进度、作者标答 | ❌ |

### 步骤

1. 在 GitHub 新建仓库（当前用 `word_gunmu1`）；用 **Import a repository** 导入 `https://gitee.com/hlxii63/word_gunmu.git`，或者把本地仓库 `git push` 到 GitHub。
2. 仓库 **Settings → Pages → Build and deployment**：Source 选 `Deploy from a branch`，Branch 选 `master`、目录选 `/ (root)`，保存。
3. 等 1–2 分钟，打开 `https://<你的用户名>.github.io/word_gunmu1/`（当前是 <https://hlxii63.github.io/word_gunmu1/>）。

仓库根目录的 `.nojekyll` 会关闭 Jekyll 预处理：避免以下划线开头的文件被跳过，也加快构建。

### 纯静态版的行为

所有页面共用 `js/host.js`：启动时探测一次 `api/health`。

- 探测成功：正常进入社区模式（EdgeOne 部署）。
- 探测失败（404 / 网络错误）：页面顶部出现金色提示条，社区、账号、上传、后台、玩家主页显示「纯静态版」说明；`play.html?community=…` 会提示打不开。
- 本机关卡库、编辑器、试玩完全不受影响。

### 保持两边同步

GitHub Pages 的导入是**一次性**的，之后的同步有两种做法：

- **仓库镜像（当前使用）**：Gitee 仓库设置里开启「仓库镜像管理」，指向 GitHub 仓库；之后 `git push origin master` 会由 Gitee 自动同步过去，GitHub Pages 随之重建。
- **手动推送**：本地再加一个远端，每次改完推一次：

```bash
git remote add github git@github.com:<你的用户名>/word_gunmu1.git
git push github master
```

镜像同步通常有几分钟延迟；改了页面对着旧版本时先等一会儿，或在 GitHub 仓库的 **Actions / Deployments** 里看最近一次 Pages 构建。

### 以后想恢复社区

把同一份代码部署到 EdgeOne（见上文）并绑定自定义域名，源码不用改：`js/host.js` 会自动切回社区模式。

## 本地预览

```bash
cd word_gunmu
npm install
python3 -m http.server 8080
```

打开 `http://127.0.0.1:8080/`。

本地静态服务器**没有** `/api` 和 Blob，因此：

- 本机关卡库、编辑器、试玩可以正常使用。
- 社区页面会显示「纯静态版」提示（`js/host.js` 探测不到 `/api/health`）；需要部署到 EdgeOne 或自行 mock API 才能联调社区。
- 不要直接双击 `file://` 打开，部分浏览器会限制 localStorage。

## 备选托管

| 平台 | 静态页面 | 社区后端 |
| --- | --- | --- |
| EdgeOne Makers | ✅ | ✅ Cloud Functions + Blob |
| Netlify Drop | ✅ | ❌ 需另接函数 / 数据库 |
| Cloudflare Pages | ✅ | ❌ 需另接 Workers / D1 |
| GitHub Pages | ✅ | ❌ 纯静态 |
| 自有服务器 | ✅ | 需自行部署 Node API 与数据库 |

如果换到纯静态托管，`community.html`、`upload.html`、`admin.html`、`player.html` 会显示「纯静态版」说明，`play.html?community=…` 会提示打不开；本机编辑器和试玩不受影响。

## 常见问题

### 首页能开，社区接口 404

确认 `cloud-functions/api/[[default]].js` 已提交，且 EdgeOne 项目识别到 `cloud-functions` 目录。静态资源优先于函数路由，`/api/*` 不应被静态文件占用。

### 所有 `/api/*` 返回 500

看 EdgeOne 函数日志。常见原因：

- 没有设置 `SEED_ADMIN_PASSWORD`；
- `@edgeone/pages-blob` 未安装；
- 函数包没有带上 `_lib/core.cjs`。

### 默认域名打开 401

见上文「默认域名只有 3 小时预览链接」。默认域名现在只发 3 小时预览链接，直接访问一律 401，不是代码错误。临时自测就去控制台点「预览」；长期分享必须绑自定义域名。

### 想改用 PostgreSQL

当前账号的 EdgeOne PostgreSQL 还未开通（控制台提示需要申请）。Blob 版本适合小规模社区；开通 PostgreSQL 后，可以把 `cloud-functions/_lib/store.js` 替换为 `@edgeone/makers-pg` 实现，API 层不需要改。
