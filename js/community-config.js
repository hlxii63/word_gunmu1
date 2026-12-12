/* 字格 · 社区后端配置
 *
 * mode = 'gitee' 时，社区题库直接用 Gitee 仓库当数据仓库：
 *   浏览、试玩、投稿、删除都在浏览器里调用 Gitee 开放接口，
 *   所以 GitHub Pages 这种纯静态托管也能有社区。
 *
 * ⚠️ 这里的 token 会随网页一起公开（任何人查看源码都能看到）。
 *    它只对你的 Gitee 账号有写权限，请不要在宣传前长期留着。
 *    宣传或公开之前：去 Gitee「设置 → 私人令牌」删掉这一枚，重新生成一枚，
 *    并把下面的 token 换成新值，或者把 mode 改成 'edgeone' 用真正的后端。
 */
(function (root) {
  'use strict';
  root.WGCOMMUNITY = {
    mode: 'gitee',
    owner: 'hlxii63',
    ownerName: '贺泺羲',
    repo: 'word_gunmu',
    branch: 'community',
    dbPath: 'community/db.json',
    token: '17d5cce36a84afcfd0141c9e8c10fe9a'
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
