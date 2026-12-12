/* 字格 · 玩家主页 */
(function () {
  'use strict';
  const C = window.WGCore;
  const UI = window.WGUI;
  const API = window.WGAPI;

  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    const id = UI.getParam('id');
    const host = await WGHost.probe();
    if (host.static) {
      WGHost.banner();
      fail('纯静态版没有社区后端，玩家主页不可用。', '这是纯静态版');
      return;
    }
    if (!id) return fail('没有指定玩家。');
    try {
      const data = await API.getPlayer(id);
      render(data);
      const levels = await API.listLevels({ author: id, limit: 24, sort: 'latest' });
      renderLevels(levels.items, levels.total);
    } catch (err) {
      fail(err.message || '玩家读取失败。');
    }
  }

  function render(data) {
    const user = data.user;
    const name = user.displayName || user.username;
    document.getElementById('playerAvatar').textContent = name.slice(0, 1).toUpperCase();
    document.getElementById('playerName').textContent = name;
    document.getElementById('playerMeta').textContent = '@' + user.username + (user.bio ? ' · ' + user.bio : '');
    document.getElementById('playerStats').innerHTML =
      '<div class="player-stat"><strong>' + data.publishedLevels + '</strong><span>发布关卡</span></div>' +
      '<div class="player-stat"><strong>' + data.completedLevels + '</strong><span>通关关卡</span></div>' +
      '<div class="player-stat"><strong>' + UI.formatDate(user.createdAt) + '</strong><span>加入时间</span></div>';
    document.title = name + ' · 玩家主页 · 字格';
  }

  function renderLevels(items, total) {
    const host = document.getElementById('playerLevels');
    const empty = document.getElementById('playerEmpty');
    document.getElementById('playerLevelsSub').textContent = total ? '共 ' + total + ' 个公开关卡' : '还没有公开关卡';
    if (!items.length) {
      host.innerHTML = '';
      empty.classList.remove('hide');
      return;
    }
    empty.classList.add('hide');
    host.innerHTML = items.map(level => {
      const stats = level.stats;
      const rate = Math.max(0, Math.min(100, stats.progressRate || 0));
      return '<article class="community-card">' +
        '<div class="community-card-top">' +
          '<div style="min-width:0"><div class="community-card-title">' + UI.escapeHtml(level.title) + '</div>' +
            '<div class="community-card-author">' + level.wordCount + ' 词 · 难度 ' + level.difficulty + ' · ' + UI.formatDate(level.publishedAt) + '</div></div>' +
        '</div>' +
        '<div class="community-progress">' +
          '<div class="community-progress-head"><span>全站完成度</span><strong>' + rate + '%</strong></div>' +
          '<div class="community-bar"><i style="width:' + rate + '%"></i></div>' +
          '<div class="community-progress-sub"><span>' + (stats.players ? stats.players + ' 人挑战 · ' + stats.completed + ' 人通关' : '还没有人挑战') + '</span></div>' +
        '</div>' +
        '<div class="community-card-foot"><span class="muted small">' + (level.wrap ? '有单词可穿越边界' : '不穿越边界') + '</span>' +
          '<a class="btn btn-soft btn-sm" href="play.html?community=' + encodeURIComponent(level.id) + '">' + UI.icon('play', 14) + '试玩</a></div>' +
      '</article>';
    }).join('');
  }

  function fail(message, title) {
    document.getElementById('playerCard').innerHTML =
      '<div class="empty-state" style="padding:30px 12px"><h3>' + UI.escapeHtml(title || '找不到这个玩家') + '</h3><p>' + UI.escapeHtml(message) + '</p>' +
      '<a class="btn btn-primary" href="community.html" style="margin-top:14px">返回社区</a></div>';
  }
})();
