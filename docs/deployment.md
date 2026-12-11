# 部署说明

## 为什么 Gitee 仓库没有 Pages 入口

Gitee Pages 已经停止服务（2024 年起关闭）。仓库的「服务」菜单里只保留 JavaDoc、质量分析、Jenkins 等集成，不再提供 Pages；这不是仓库设置漏了，也没有可以补开的开关。

- Gitee 仍可用于代码托管、版本管理和协作。
- 静态站点需要换一个托管平台。

参考反馈：[Gitee Pages 是永久停用了吗](https://gitee.com/oschina/git-osc/issues/IC6I0L)、[Gitee Pages 服务状态讨论](https://gitee.com/oschina/git-osc/issues/IAJJZV)。

## 推荐：EdgeOne Pages Drop（腾讯云，国内访问较好）

1. 打开 <https://pages.edgeone.ai/zh/drop>，注册/登录腾讯云账号。
2. 把本项目**根目录**（包含 `index.html`、`css/`、`js/`、`data/`）拖入上传区；或在控制台导入 Git 仓库。
3. 设置一个项目名（会得到 `*.edgeone.app` 地址），等待部署完成。
4. 打开生成的地址，检查首页、编辑器、试玩页三个页面。

> 项目是纯静态文件，不需要构建命令，也不需要安装依赖。若平台要求填构建目录，留空或填 `/`。

## 备选：Netlify Drop

1. 打开 <https://app.netlify.com/drop>。
2. 把项目根目录拖入页面。
3. 得到 `*.netlify.app` 地址。

国内访问 Netlify 可能不稳定；如果主要给国内用户使用，优先 EdgeOne。

## 备选：GitHub Pages / Cloudflare Pages

这两个平台需要 GitHub/GitLab 仓库或对应账号：

- GitHub Pages：把 Gitee 仓库镜像/导入到 GitHub，仓库 Settings → Pages → 选择分支和根目录。
- Cloudflare Pages：连接 GitHub/GitLab 仓库，构建命令留空，输出目录填 `/`。

## 本地预览

```bash
cd word_gunmu
python3 -m http.server 8080
```

打开 `http://127.0.0.1:8080/`。不要直接双击 `file://` 打开，部分浏览器会限制页面间的 localStorage 共享。

## 部署后自检

- 首页出现两个示例关卡。
- 打开编辑器可以改字母、加单词、改分类、改单词条件。
- 试玩页能连出 `SUN`，并且不会请求任何答案文件。
- 手机上按钮不溢出，棋盘可以缩放。
