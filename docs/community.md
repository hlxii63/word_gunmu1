# 字格社区 · 第二轮实现说明

> 状态：已实现并部署到 EdgeOne Makers。  
> 产品方案和后续演进见 [community-plan.md](community-plan.md)。

## 1. 权限模型

| 状态 | 能做什么 |
| --- | --- |
| 游客 | 浏览社区、搜索、试玩、看全站进度；不能上传、不能保存社区进度 |
| `pending` | 注册后自动进入；可以登录、浏览、试玩，但不能上传 / 保存 / 计入统计 |
| `active` | 通过开发者审核；上传、试玩、保存进度、计入全站统计 |
| `restricted` | 被开发者限制；可以浏览和试玩，不能写入 |
| `rejected` | 注册申请未通过；不能登录进入社区 |
| `developer` | 审核注册、通过 / 拒绝 / 限制、调整角色、下架 / 删除关卡、看审计 |

- 第一个开发者由 `SEED_ADMIN_PASSWORD` 初始化，用户名固定 `hlxii63`。
- 新注册账号默认 `player` + `pending`，必须由开发者通过。
- 开发者不能查看别人的标答；只有关卡作者本人可以。

## 2. 数据存储

使用 EdgeOne Blob，命名空间 `wordgunmu`。所有读取默认强一致。

```text
meta/seed-v1.json                 初始化标记
users/<userId>.json               账号（含 scrypt 密码哈希）
users/by-name/<lowername>.json    用户名索引
sessions/<sha256(token)>.json     会话
levels/<levelId>.json             题目、作者、状态、时间、统计入口
answers/<levelId>.json            私有标答（只有作者接口读取）
progress/<levelId>/<userId>.json  个人进度：found / elapsed / completed
stats/<levelId>.json              全站聚合：players / completed / wordFound
userstats/<userId>.json           玩家通关数
audit/<auditId>.json              审计日志
```

说明：

- 题目 key 永远不包含 `solutions` / `checks`；答案单独放在 `answers/`。
- `progress` 只保存玩家实际找到的路径，公开统计只读聚合，不返回任何人的具体连线。
- 没有数据库事务；同一用户的进度写入加实例内锁，跨实例的极小概率冲突以“后写覆盖”处理。
- 当前上限：单账号 Blob 1 GB、单值 25 MB；足够小规模社区。

## 3. API

所有接口都在 `/api` 下，由 `cloud-functions/api/[[default]].js` 处理。

### 账号

```text
GET  /api/auth/me
POST /api/auth/register   { username, password, displayName }
POST /api/auth/login      { username, password }
POST /api/auth/logout
```

- 密码使用 Node `scrypt`（N=16384, r=8, p=1）加盐哈希。
- 会话是随机 32 字节 token，数据库只存 SHA-256；Cookie 为 HttpOnly + SameSite=Lax，HTTPS 下加 Secure。
- 写接口要求 `X-WG-Request: 1` 且 Origin 同源。

### 社区

```text
GET  /api/community                     全站概览
GET  /api/levels?q=&sort=&page=&limit=  社区题库
GET  /api/levels/:id                    题目 + 全站统计 + 自己的进度
GET  /api/levels/:id/stats              全站统计
GET  /api/levels/:id/progress           自己的进度
POST /api/levels/:id/start              开始 / 创建进度
POST /api/levels/:id/check              游客校验（不保存）
POST /api/levels/:id/verify             登录玩家校验并保存
POST /api/levels/:id/progress           只同步用时
```

### 上传与作者

```text
POST   /api/levels        上传题目 + 答案，服务端校验
DELETE /api/levels/:id    作者或开发者删除
GET    /api/levels/:id/answers  仅作者本人
```

上传校验：

1. `normalizePuzzle` / `normalizeAnswer`；
2. 棋盘 ≤ 16×16，单词 ≤ 120；
3. 每个单词的有效标答数 ≥ `repeat`；
4. 拒绝失效标答、未知单词 id；
5. 如果答案带 `checks`，逐词检查与距离条件等价；
6. 通过后分配新的 `lvl_...` id，题目和答案分 key 写入。

### 开发者

```text
GET  /api/admin/overview
GET  /api/admin/users?status=&q=
POST /api/admin/users/:id/approve|reject|restrict|unrestrict|role
GET  /api/admin/levels
POST /api/admin/levels/:id/hide|publish|delete
GET  /api/admin/audit
```

### 玩家

```text
GET /api/players?q=
GET /api/players/:id
```

## 4. 全站进度

- 玩家点“验证”后，前端把 `wordId + path + elapsedMs` 提交给 `/verify`。
- 服务端用与浏览器相同的 `js/core.js` 校验字母、直线、每词条件、重复路径，再写入个人进度。
- 每条新路径会让 `stats.totalFound`、`stats.wordFound[wordId]` 加一。
- 首次完成时记录 `firstCompletedAt`、`completed`、`elapsedMs`。
- 社区页和试玩页都用聚合值计算：
  - `progressRate = totalFound / (players × requiredCount)`：全站平均完成度；
  - `completionRate = completed / players`：通关率；
  - 分类完成率 = 分类已找到条数 / 分类总条数。
- 存活时长：未完成时 `now - publishedAt`，完成后 `firstCompletedAt - publishedAt`。
- 游客 / 待审核用户只使用 `/check` 校验，不写进度、不计入统计。

## 5. 作者标答对照

- 试玩页检测 `level.canViewAnswers`（仅作者为 true），显示顶部「标答」按钮。
- 点击后请求 `/api/levels/:id/answers`，把 `solutions` 画成 SVG 虚线：
  - 金色虚线：标答尚未出现在当前进度；
  - 绿色虚线：标答已经出现在当前进度；
  - 选中单词：加粗为青色。
- 下方「标答对照」面板按单词列出标答数量与已找到数量；点击单词或题目卡会打开该词的答案列表，显示每条线的坐标顺序。
- 普通玩家和开发者都拿不到 `answers` 接口。

## 6. 已知边界

- 没有邮箱验证、找回密码、评论、点赞、举报、协作房间。
- 没有关卡版本更新；作者要改题需删除后重新上传。
- Blob 没有唯一索引，注册同名并发是极小概率事件；高并发场景应迁 PostgreSQL。
- 默认域名只提供 3 小时预览链接，直接访问 401；长期访问需绑定自定义域名（海外区域不需备案）。
- 上传内容只做结构和答案校验，不做敏感词 / 版权审核；开发者可下架。
