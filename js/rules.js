/*
 * 字格 Word Gunmu · 规则与按钮图例
 */
(function (root) {
  'use strict';

  const UI = root.WGUI;
  const Store = root.WGStore;

  const PLAY_LEGEND = [
    ['rules', '规则', '随时打开这份说明。'],
    ['list', '字母表', '查看棋盘上每种字母的数量，以及尺寸、条件摘要。'],
    ['zoomIn', '放大 / 缩小', '调整棋盘大小；手机上也可以双指缩放页面。'],
    ['undo', '撤销一步', '撤回当前连线的最后一个格子。'],
    ['eraser', '清空', '清空当前正在画的线，不会删除已找到的答案。'],
    ['check', '验证', '按距离规则检查当前连线；成功才会计入进度。'],
    ['refresh', '重新开始', '清空本关进度与计时，从头再来。'],
    ['back', '返回关卡库', '离开本关，返回我的关卡库。']
  ];

  const COMPLETE_LEGEND = [
    ['refresh', '再玩一次', '清空本关进度与计时，重新挑战。'],
    ['edit', '返回编辑器', '打开当前关卡的编辑器，继续修改题目。'],
    ['list', '返回关卡库', '回到我的关卡库。']
  ];

  const EDITOR_LEGEND = [
    ['save', '保存', '题目与标答分别保存在浏览器本地，修改后也会自动保存。'],
    ['undo', '撤销 / 重做', '回退字母、连线、题目和条件修改；快捷键 Ctrl/⌘ + Z。'],
    ['keyboard', '字母刷', '选一个字母后点格子即可放置；键盘直接敲字母也可以，Backspace 擦除。'],
    ['eraser', '橡皮', '擦掉格子字母；经过该格的标答连线会一并删除。'],
    ['sparkles', '随机填字', '按等概率或自定义权重填充空格。'],
    ['grid', '棋盘尺寸', '设置列数与行数；缩小棋盘可能清除越界内容。'],
    ['target', '判定条件', '为当前选中的单词设置「表达式 ∈ 集合」的取值条件；每个单词的条件可以不同。'],
    ['edit', '连线标答', '选中单词后依次点击格子，手动录入一条答案。'],
    ['sparkles', '智能填词', '选中单词后点击前两个格子，自动寻找并填入一条合法连线。'],
    ['flag', '求解 / 校验', '检查是否存在解、查看其他连法、校验标答与等价公式。'],
    ['upload', '导入', '导入题目 JSON 或答案 JSON。'],
    ['download', '导出', '题目与答案必须分别导出为两个文件。'],
    ['plus', '添加单词', '在题目列表中加入目标单词、分类和出现次数。'],
    ['trash', '删除', '删除单词或某一条标答连线；删除字母会连带删除经过它的线。']
  ];

  function legend(items) {
    return '<div class="legend-grid">' + items.map(([ic, title, desc]) =>
      '<div class="legend-item"><span class="legend-icon">' + UI.icon(ic, 18) + '</span>' +
      '<div><strong>' + UI.escapeHtml(title) + '</strong><span>' + UI.escapeHtml(desc) + '</span></div></div>'
    ).join('') + '</div>';
  }

  function show(options) {
    const opts = options || {};
    const body =
      '<div class="rules-intro">' +
        '<div class="formula-card">' +
          '<span class="formula-label">每一步的距离</span>' +
          '<span class="formula">n = √(Δx² + Δy²)</span>' +
          '<span class="formula-note">Δx、Δy 是相邻两个字母的横纵坐标差 · 整条连线必须共线同向</span>' +
        '</div>' +
        '<p>在棋盘上依次点出题目里的单词。一条单词的连线必须<strong>始终沿同一条直线</strong>，不能转弯；每一段连线的距离 <strong>n</strong> 还必须满足<strong>这个单词自己的</strong>判定条件；同一关中不同单词可以有不同的条件。全部单词完成即可通关。</p>' +
      '</div>' +
      '<section class="rules-section">' +
        '<h3><span>01</span> 选择单词，依次连线</h3>' +
        '<p>先在题目列表中选一个单词，再按字母顺序点击棋盘。下一个格子必须是单词的下一个字母；<strong>整条线必须保持直线，不能转弯</strong>。同一格不能在一个单词里重复使用。</p>' +
        '<p>单词右侧的 <strong>×m</strong> 表示这个单词在盘面上出现了 m 次，需要连出 m 条<strong>不同</strong>的线。第一次点错时，点击路径中较早的格子可以截断重来。</p>' +
      '</section>' +
      '<section class="rules-section">' +
        '<h3><span>02</span> 距离条件与穿越边界</h3>' +
        '<p>每一步都会算出取值，只有符合<strong>当前单词</strong>的条件才有效。条件写成「表达式 ∈ 集合」：表达式可以是 n（距离）、n²、dx、dy 或它们的组合，集合可以是区间、整数集 ℤ、离散点，并可用 ∪ / ∩ 任意组合，例如：</p>' +
        '<div class="mini-examples">' +
          '<span class="mono">n = 2</span>' +
          '<span class="mono">n ∈ [1, 2]</span>' +
          '<span class="mono">n² = 5</span>' +
          '<span class="mono">2n ∈ {2, 4, 6}</span>' +
          '<span class="mono">([1, 2] ∪ [5, 6]) ∩ ℤ</span>' +
        '</div>' +
        '<p>穿越边界是<strong>每个单词单独</strong>的设置：打开单词的「条件」面板，勾选「允许穿越边界」后，这个单词的线才可以从棋盘一边穿出、从对边进入。穿越时取<strong>绝对值最小</strong>的等价位移，例如宽 8 的棋盘上横向从第 8 列到第 2 列，Δx = 2。</p>' +
        '<p class="small muted">表达式里可用 <span class="mono">dx / dy</span>（横纵坐标差）、<span class="mono">adx / ady</span>（绝对值）、<span class="mono">n / n2</span>（距离 / 距离平方），运算符 <span class="mono">+ - * / % ^</span>（指数也可写成 <span class="mono">**</span>，如 <span class="mono">n ** 2</span>）与函数 <span class="mono">abs / sqrt / floor / ceil / min / max</span>。集合里 <span class="mono">[a, b)</span> 是区间，<span class="mono">ℤ</span> 是整数集，<span class="mono">{1, 3, 5}</span> 或 <span class="mono">{1..9}</span> 是离散取值，单边区间写成 <span class="mono">[2, )</span>。</p>' +
        '<p>画完后点 <strong>验证</strong>。成功会留下绿色细线，相关格子边框变绿，题目文本按进度变绿；失败会指出第一步不符合条件并显示距离。</p>' +
      '</section>' +
      '<section class="rules-section">' +
        '<h3><span>03</span> 通关</h3>' +
        '<p>当所有单词都找齐要求的次数，弹出通关结算。试玩页不会读取答案文件，验证完全按照数学条件进行，所以同一道题可能存在多种合法连法。</p>' +
      '</section>' +
      '<section class="rules-section">' +
        '<h3><span>04</span> 按钮图例</h3>' +
        '<details class="legend-details" open><summary>试玩页按钮</summary>' + legend(PLAY_LEGEND) + '</details>' +
        '<details class="legend-details"><summary>通关弹窗按钮</summary>' + legend(COMPLETE_LEGEND) + '</details>' +
        '<details class="legend-details"><summary>编辑器按钮</summary>' + legend(EDITOR_LEGEND) + '</details>' +
      '</section>' +
      '<section class="rules-section">' +
        '<h3><span>05</span> 条件速查</h3>' +
        '<div class="rules-table">' +
          '<div><span class="mono">n = 1</span><span>只能连上下左右相邻的格子</span></div>' +
          '<div><span class="mono">n² = 5</span><span>国际象棋“马”的走法（1×2 / 2×1）</span></div>' +
          '<div><span class="mono">n ∈ [2, 3]</span><span>每步距离在 2 到 3 之间（含端点）</span></div>' +
          '<div><span class="mono">dx = 0</span><span>只能纵向直线移动</span></div>' +
          '<div><span class="mono">n ∈ ℤ</span><span>每步距离必须是整数（1、2、3…）</span></div>' +
          '<div><span class="mono">2n ∈ {2, 4, 6}</span><span>距离只能是 1、2、3</span></div>' +
          '<div><span class="mono">n ∈ [1, 2] ∪ [4, 5]</span><span>两段距离，并集写法</span></div>' +
          '<div><span class="mono">([1, 2] ∪ [5, 6]) ∩ ℤ</span><span>先并再交，只取整数</span></div>' +
        '</div>' +
      '</section>' +
      (opts.mode === 'editor'
        ? '<div class="callout callout-info">' + UI.icon('info', 18) + '<span>编辑器里的操作都可以撤销；题目和答案分开保存，导出的答案文件请自己保管。</span></div>'
        : '<div class="callout callout-tip">' + UI.icon('sparkles', 18) + '<span>第一次进入会自动播放一个单词的连线演示，它只用于演示，不计入进度。</span></div>');

    const modal = UI.openModal({
      title: '怎么玩 · Word Gunmu',
      eyebrow: '规则 / 图例',
      body,
      className: 'modal-rules',
      actions: [
        { label: '开始游戏', primary: true, icon: 'play' }
      ],
      onClose: () => {
        try { Store && Store.markRulesSeen(); } catch (_) { /* ignore */ }
        if (typeof opts.onClose === 'function') opts.onClose();
      }
    });
    return modal;
  }

  root.WGRules = { show };
})(typeof globalThis !== 'undefined' ? globalThis : this);
