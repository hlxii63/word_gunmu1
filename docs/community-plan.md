# 字格社区 · 第二轮方案

> 状态：主体已于第二轮实现，实现细节见 [community.md](community.md)。
>
> 目标：账号登录与开发者审核、上传关卡、答案不公开、社区题库、共享完成进度、玩家/关卡搜索、开发者权限管理。

## 1. 先定三条底线

1. **答案永不出服务端。** 社区接口只返回题目（字母、单词、每词条件、分类），绝不返回 `solutions`、`checks` 或任何能还原标答的字段。
2. **验证在服务端做。** 玩家提交的每条路径由服务端重新校验字母、直线、每词距离条件和重复次数，通过后才写入进度。
3. **权限只认服务端角色。** 前端隐藏按钮不算权限；开发者接口必须逐个鉴权并记录审计日志。

## 2. 角色与权限

| 角色 | 能力 |
| --- | --- |
| 游客 | 浏览已发布关卡、看排行榜/统计；不能上传、不能保存进度 |
| 玩家 | 注册登录、试玩、保存进度、查看自己的记录、申请成为作者 |
| 作者（已审核） | 上传/更新关卡、查看自己关卡的完整答案、查看自己关卡的统计 |
| 开发者 | 审核作者与关卡、下架/删除内容、处理举报、管理分类、查看审计日志、设置其他开发者 |
| 超级管理员 | 仅用于初始化与应急；不开放注册 |

- 第一个开发者账号由**服务端初始化脚本/环境变量**创建，不能做成“第一个注册的人自动成为开发者”。
- 初始化后强制修改临时密码；开发者账号建议开启二次验证。
- 作者资格需要开发者审核；未通过前只能保存草稿，不能公开发布。

## 3. 核心数据模型

以下为逻辑模型，具体字段以最终数据库为准。

### users
- `id`、`username`（唯一，3–24 字符）、`password_hash`（Argon2id）
- `display_name`、`avatar`、`bio`
- `role`：`player` / `author` / `developer`
- `author_status`：`none` / `pending` / `approved` / `rejected`
- `created_at`、`last_login_at`、`disabled_at`

### levels
- `id`、`author_id`、`title`、`description`
- `difficulty`、`width`、`height`、`words[].wrap`
- `categories`（JSON，分类顺序）
- `words`（JSON：文本、分类、出现次数、每词条件；不含答案）
- `letters`（JSON，按行优先）
- `status`：`draft` / `pending` / `published` / `hidden`
- `version`、`published_at`、`updated_at`
- `word_count`、`required_count`（用于列表和贡献统计）
- `play_count`、`complete_count`、`avg_seconds`

### level_answers（私有表）
- `level_id`、`version`
- `solutions`（JSON，完整标答）
- `checks`（JSON，每词内部校验公式）
- `validated_at`、`validated_by`（服务端校验结果）
- 只允许作者本人和开发者通过专门的“答案查看”接口读取；普通关卡接口不 JOIN 此表。

### progress
- `id`、`user_id`、`level_id`、`level_version`
- `found`（JSON：wordId → 已通过服务端验证的路径数组）
- `elapsed_ms`、`completed`、`completed_at`、`updated_at`
- 唯一键：`(user_id, level_id)`；换版本时按策略迁移或重开。

### level_stats（聚合表，可按小时刷新）
- `level_id`、`players`、`completions`、`avg_seconds`
- `word_stats`（每个单词的完成人数/完成率）
- `category_stats`（每个分类的完成率）

### audit_logs
- `actor_id`、`action`、`target_type`、`target_id`、`detail`、`ip_hash`、`created_at`

### reports（举报，可选但建议）
- `reporter_id`、`level_id`、`reason`、`status`、`handled_by`、`handled_at`

## 4. 答案保护流程

### 上传
1. 作者上传题目 JSON + 答案 JSON。
2. 服务端解析并检查：
   - 题目格式、棋盘尺寸、单词唯一性、分类合法；
   - 每个单词都有至少 `m` 条不同标答；
   - 每条标答都通过字母、直线、每词条件校验；
   - 标答不能重复，路径坐标合法；
   - 可选 `checks` 与对应单词条件等价。
3. 校验失败：返回具体单词/步骤的错误，不发布。
4. 校验通过：题目与答案分表保存；答案表永不出现在公开查询里。
5. 作者已审核可自动发布；否则进入 `pending` 等开发者审核。

### 更新
- 每次更新生成新 `version`；旧版本保留用于已在进行中的进度。
- 更新必须重新上传或保留完整答案并重新校验。
- 已发布关卡被下架时，社区列表立即隐藏，但作者仍可看到自己的数据。

### 试玩
- 前端只拿到题目。
- 玩家点“验证”提交 `wordId + path`；服务端校验后返回 `ok` 或具体错误。
- 客户端只根据服务端结果画绿线、更新进度；不缓存答案。
- 进度同步采用“服务端为准 + 本地乐观更新”，断网时先本地保存，恢复后补交。

## 5. 共享实时完成进度

“共享进度”有两种含义，建议分两步做，避免第一版就做重：

### A. 社区聚合进度（默认，先做）
- 关卡页显示：完成人数、今日试玩人数、平均用时、各分类完成率、各单词完成率。
- 玩家个人主页显示：已通关关卡数、贡献词数、最近完成。
- 数据来自 `level_stats` 聚合，不暴露任何人的具体连线。
- 实时性：提交验证后 1–5 秒内刷新数字即可；不必 WebSocket。

### B. 协作房间（后续增强）
- 房主创建房间，分享 6 位房间码；同一关的玩家共享已找到的连线。
- 服务端用 WebSocket/SSE 广播“某词已找到”，但不广播答案文件。
- 需要额外处理：房间权限、踢人、进度冲突、匿名/实名、刷屏和举报。
- 建议等 A 稳定后再做，避免第一版范围失控。

## 6. 搜索与列表

### 关卡搜索
- 关键词：标题、单词文本、作者名。
- 筛选：分类、难度区间、棋盘尺寸、是否含穿越单词、单词数、是否已通关、排序（最新/最热/最难/最多词）。
- 分页：游标分页，默认 20 条。
- 索引：`levels(status, published_at)`、`levels(difficulty)`、全文索引（标题/单词）。

### 玩家搜索
- 关键词：用户名/昵称。
- 展示：贡献词数、发布关卡数、通关数、加入时间。
- 隐私：默认只展示公开统计；不展示邮箱、登录记录。

## 7. 页面与接口

### 页面
- `community.html`：社区题库、筛选、搜索、排行榜
- `login.html`：登录 / 注册 / 申请作者
- `upload.html`：上传题目+答案、校验结果、草稿/发布
- `player.html?id=`：玩家主页
- `level.html?id=`：社区关卡详情 + 试玩（可复用 `play.html`）
- `admin.html`：开发者审核、内容管理、举报、审计
- 现有 `index.html` 保留为“本地关卡库”，与社区库分开，避免本地数据被覆盖。

### API 草案
```
POST /api/auth/register          {username,password}
POST /api/auth/login             {username,password}
POST /api/auth/logout
GET  /api/me
POST /api/author/apply

GET  /api/levels?q=&category=&difficulty=&sort=&cursor=
GET  /api/levels/:id             # 只含题目，不含答案
POST /api/levels                 # 作者上传，服务端校验
PUT  /api/levels/:id             # 新版本
POST /api/levels/:id/validate    # 服务端校验答案
GET  /api/levels/:id/answer      # 仅作者/开发者
POST /api/levels/:id/verify      # 玩家提交一条路径
GET  /api/levels/:id/progress    # 自己的进度
PUT  /api/levels/:id/progress    # 合并进度
GET  /api/levels/:id/stats       # 聚合进度

GET  /api/players?q=
GET  /api/players/:id
GET  /api/admin/pending
POST /api/admin/authors/:id/approve
POST /api/admin/levels/:id/publish|hide
GET  /api/admin/audit
```

所有写接口要求登录 + CSRF token；上传/验证接口加频率限制。

## 8. 技术选型

### 方案 A：Supabase（最快做原型）
- Postgres + Auth + Row Level Security + Realtime。
- 静态前端继续放 EdgeOne Pages / Netlify；前端直接调 Supabase。
- 优点：开发快，RLS 能做行级权限，实时订阅现成。
- 风险：国内访问稳定性需要实测；答案表必须用 RLS 严格隔离，不能只靠前端。

### 方案 B：国内轻量服务器 + Node + Postgres（推荐正式版）
- 腾讯云/阿里云轻量应用服务器，Node（Fastify/Express）+ PostgreSQL + Redis（可选）+ Caddy/Nginx。
- 静态页面可放 EdgeOne Pages，API 走同一域名或 `api.` 子域名。
- 优点：国内访问稳定、数据可控、方便做审核与审计。
- 成本：需要服务器、域名、备案（若用国内主机和自定义域名）；需要自己维护备份与升级。

### 方案 C：EdgeOne Pages + Edge Functions + KV
- 静态托管和边缘函数一体，国内 CDN 友好。
- 适合轻量 API；复杂关系查询、事务、后台审核仍建议配 Postgres。
- 可作为“静态站点 + 轻 API”的过渡方案。

**建议路线**：先用 A 或 C 做 2A 原型验证交互；确定要长期运营后迁到 B。不要在没有服务端的情况下假装实现“答案不公开”。

## 9. 安全清单

- 密码：Argon2id（或 bcrypt cost ≥ 12），永不明文；登录失败限速。
- 会话：HttpOnly + Secure + SameSite=Lax Cookie；定期轮换；退出即失效。
- CSRF：写接口校验 token；不要只依赖 CORS。
- SQL：全部参数化查询；禁止拼接。
- 输入：长度、字符集、JSON 结构、坐标范围、路径长度全部校验。
- 权限：每个作者/管理员接口都检查资源归属；防止改 `id` 越权。
- 答案：私有表 + 最小权限数据库账号；日志和错误信息不打印答案。
- 速率：登录、注册、验证、上传分别限流；防止枚举和刷进度。
- 审计：审核、下架、查看答案、修改角色都记录 actor/时间/原因。
- 备份：每日数据库备份，至少保留 7 天；定期演练恢复。
- 隐私：只收集必要信息；公开主页不展示邮箱/IP；提供注销与数据导出。

## 10. 实施阶段

### 2A 账号与题库（建议先做）
- 注册/登录/退出、第一个开发者初始化、作者申请与审核。
- 上传题目+答案、服务端完整校验、草稿/发布。
- 社区列表、关卡详情、搜索、作者主页。
- 验收：普通用户拿不到任何答案字段；未审核作者不能发布；答案校验失败有明确错误。

### 2B 进度与统计
- 服务端逐条验证、进度同步、完成统计、分类/单词完成率。
- 个人主页、排行榜、最近完成。
- 验收：刷新/换设备进度一致；伪造路径不能写入；统计不泄露个人连线。

### 2C 协作与治理
- 协作房间（可选）、举报、下架、审计日志、开发者管理界面。
- 验收：权限矩阵逐项测试；下架即时生效；审计可追溯。

## 11. 已确认的产品决定

1. 共享进度采用**全站聚合**：所有访客都能在社区页和试玩页看到完成度、通关人数、分类完成率；暂不做协作房间。
2. 作者注册需开发者审核；通过后上传的关卡由服务端完整校验后**自动发布**，开发者保留下架 / 删除权。
3. 分类由**每个关卡自己维护**，不做社区统一分类树。
4. 开发者账号 `hlxii63` 由服务端环境变量 `SEED_ADMIN_PASSWORD` 初始化，不走“第一个注册者自动成为开发者”。
5. EdgeOne 默认域名只发 3 小时预览链接；长期访问需绑定自定义域名，海外区域不需备案。
6. 答案仅作者本人可见；开发者后台也看不到别人的标答。
7. 作者可以删除自己的关卡；开发者可以下架 / 恢复 / 删除任意关卡。
8. 游客可以浏览和试玩，但不能上传、保存社区进度或计入全站统计。

## 12. 与第一轮数据格式的衔接

- 第一轮题目 JSON 已有 `words[].condition`、`categories`、`letters`，可直接作为社区上传的题目部分。
- 答案 JSON 的 `solutions` 与 `checks` 只进入私有答案表。
- 上传时服务端复用 `js/core.js` 的校验逻辑（Node 可直接 `require`），保证本地编辑器与社区校验规则一致。
- 本地关卡库与社区库分开；提供“复制到社区草稿”而不是自动上传，避免误公开。
