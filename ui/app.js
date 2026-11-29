/* =============================================================================
   SAM Modern — 前端逻辑（纯原生 JS，无框架、无构建）
   协议来源：modern/BRIDGE.md
   ============================================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------------------------
     1. 常量与图标（全部内联 SVG，不使用 emoji / 外链）
     --------------------------------------------------------------------------- */

  var ICON = {
    info: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><path d="M8 7.3v3.4M8 5.2v.1"/></svg>',
    success: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 8.4 6.5 11.4 12.6 4.8"/></svg>',
    error: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5.2 5.2 10.8 10.8M10.8 5.2 5.2 10.8"/></svg>',
    warn: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.6 14.2 13H1.8L8 2.6Z"/><path d="M8 6.6v2.9M8 11.3v.1"/></svg>'
  };

  var SVG_CHECK = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.4 6.3 4.9 8.8 9.6 3.4"/></svg>';
  var SVG_CLOSE = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8"/></svg>';
  var SVG_CLOCK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="5.6"/><path d="M8 5v3.2l2.1 1.3"/></svg>';
  var SVG_RARE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.4 13.6 8 8 13.6 2.4 8Z"/></svg>';
  var SVG_LOCK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="7" width="9.2" height="6.4" rx="1.7"/><path d="M5.7 7V5.3a2.3 2.3 0 0 1 4.6 0V7"/></svg>';

  var TYPE_LABEL = { normal: '正式版', demo: '试玩', mod: '模组', junk: '其他' };

  // 稀有成就：全服解锁率低于阈值。数据来自 Steam 的 GetAchievementAchievedPercent。
  var RARE_PCT = 5;
  // 稀有度档位：pct=0 表示不按稀有度过滤
  var RARE_OPTIONS = [
    { label: '全部成就', pct: 0 },
    { label: '稀有 < 1%', pct: 1 },
    { label: '稀有 < 5%', pct: 5 },
    { label: '稀有 < 10%', pct: 10 }
  ];
  // 解锁顺序：0 = 随机（默认），1 = 常见先（全服解锁率高的先），2 = 稀有先，3 = 手动排序。
  // 1/2 只影响「按数量随机」模式；指定成就时按你勾选的顺序来，选 3 则可以自己拖顺序。
  var ORDER_OPTIONS = [
    { label: '随机顺序' },
    { label: '常见 → 稀有' },
    { label: '稀有 → 常见' },
    { label: '手动排序' }
  ];
  function orderText(order) {
    if (order === 1) return '（按稀有度从常见到稀有排序）';
    if (order === 2) return '（按稀有度从稀到常见排序）';
    if (order === 3) return '（按你手动排的顺序）';
    return '';
  }

  /* ---------------------------------------------------------------------------
     2. 单一数据源
     --------------------------------------------------------------------------- */

  var state = {
    mode: 'picker',
    mock: false,
    booted: false,
    meta: { appId: 0, gameName: '', steamId: '', userName: '', language: 'zh-CN' },
    status: { text: '正在初始化…', busy: false },
    picker: { games: [], total: 0, query: '', type: 'all', loading: true, scanning: 0 },
    game: {
      appId: 0, name: '', capsule: null, capsules: null,
      achievements: [], stats: [],
      summary: { total: 0, unlocked: 0 },
      unlock: { active: false, done: 0, total: 0, next: 0 },
      loading: false
    },
    ui: { tab: 'achievements', query: '', filter: 'all', sort: 'default', selected: {} },
    pending: { ach: {}, stats: {} },
    saving: false,
    schedule: { jobs: [], loaded: false },
    // 版本号以主机下发的 appInfo 为准（AppInfo.cs 里那一份）；这里的值只是没有主机时的回退。
    app: { version: '', releasesUrl: '' }
  };

  // 打开过的游戏记下「已解锁 / 总数」，卡片第二行才有东西可显示。
  // 游戏库和游戏页是两个进程，但共用同一个 WebView2 用户目录和 https://sam.ui 源，
  // 所以 localStorage 是跨进程共享的 —— 这是唯一不用改主机代码就能把进度带回游戏库的办法。
  var PROGRESS_KEY = 'sam.progress.v1';
  var sessionProgress = {};

  // 上次看的是哪一类游戏。类型筛选是个长期偏好（比如只关心「试玩」），
  // 每次开窗都回到「全部」等于每次都要重新点一遍。
  var PICKER_TYPE_KEY = 'sam.pickerType.v1';

  function loadPickerType() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(PICKER_TYPE_KEY) : null;
      if (raw === 'all' || (raw && Object.prototype.hasOwnProperty.call(TYPE_LABEL, raw))) return raw;
    } catch (err) { }
    return 'all';
  }

  function savePickerType(type) {
    try {
      if (window.localStorage) window.localStorage.setItem(PICKER_TYPE_KEY, type);
    } catch (err) { }
  }

  // 成就列表的排序方式是个长期偏好：习惯「最稀有优先」的人每次开窗都要重新点一遍太烦。
  var ACH_SORT_KEY = 'sam.achSort.v1';

  function loadAchSort() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(ACH_SORT_KEY) : null;
      if (raw && Object.prototype.hasOwnProperty.call(ACH_SORTS, raw) && raw !== 'default') return raw;
    } catch (err) { }
    return 'default';
  }

  function saveAchSort(sort) {
    try {
      if (window.localStorage) window.localStorage.setItem(ACH_SORT_KEY, sort);
    } catch (err) { }
  }

  function loadProgress() {
    var next = {};
    try {
      var raw = window.localStorage ? window.localStorage.getItem(PROGRESS_KEY) : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') next = parsed;
      }
    } catch (err) {
      next = {};
    }
    var before = JSON.stringify(sessionProgress);
    var after = JSON.stringify(next);
    sessionProgress = next;
    return before !== after;
  }

  function saveProgress() {
    try {
      if (window.localStorage) window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(sessionProgress));
    } catch (err) { }
  }

  function recordProgress(appId, total, unlocked) {
    var key = String(appId);
    if (!key || key === '0' || !(total > 0)) return;
    var prev = sessionProgress[key];
    if (prev && prev.total === total && prev.unlocked === unlocked) return;
    sessionProgress[key] = { total: total, unlocked: unlocked };
    saveProgress();
  }

  var els = {};
  var modalState = null;
  // 最后一个真正被聚焦过的元素。用来兜底「关闭弹窗后焦点该回哪」：
  // 用鼠标点按钮时 WebView2 有时不把焦点给按钮，activeElement 还是 body，
  // 直接把焦点「还给 body」等于什么都没还，键盘用户会掉出文档流。
  var lastFocusEl = null;
  var saveGuard = 0;
  var handshakeSeen = false;
  var paintedSent = false;

  /* ---------------------------------------------------------------------------
     3. 通用工具
     --------------------------------------------------------------------------- */

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setHidden(el, hide) {
    if (!el) return;
    el.hidden = !!hide;
    el.style.display = hide ? 'none' : '';
  }

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : (fallback || 0);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  // 输入框逐字触发整表重绘，代价很高；统一走 120ms 防抖，回车/清空仍然立即生效。
  function debounce(fn, wait) {
    var timer = 0;
    var wrapped = function () {
      var args = arguments, self = this;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = 0;
        fn.apply(self, args);
      }, wait || 120);
    };
    wrapped.cancel = function () {
      if (timer) { clearTimeout(timer); timer = 0; }
    };
    return wrapped;
  }

  function fmtTime(ts) {
    var sec = Number(ts);
    if (!sec || !isFinite(sec) || sec <= 0) return '';
    var d = new Date(sec * 1000);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  // 相对时间只给左栏「最近解锁」用：绝对时间戳在窄栏里又长又难读。
  function fmtAgo(ts) {
    var sec = Number(ts);
    if (!sec || !isFinite(sec) || sec <= 0) return '';
    var diff = Math.floor(Date.now() / 1000 - sec);
    if (diff < 0) diff = 0;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
    if (diff < 86400 * 30) return Math.floor(diff / 86400) + ' 天前';
    return fmtTime(sec).slice(0, 10);
  }

  function fmtNumber(value, isFloat) {
    var n = Number(value);
    if (!isFinite(n)) return '0';
    if (!isFloat) return String(Math.round(n));
    var rounded = Math.round(n * 100) / 100;
    return String(rounded);
  }

  function monogram(name) {
    var s = String(name === null || name === undefined ? '' : name).trim();
    if (!s) return '?';
    if (/^[A-Za-z0-9]/.test(s)) {
      var words = s.split(/\s+/).filter(function (w) { return w.length > 0; });
      if (words.length > 1) {
        return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
      }
      return s.slice(0, 2).toUpperCase();
    }
    return s.slice(0, 2);
  }

  function hash32(str) {
    var h = 2166136261;
    var s = String(str);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  // 占位图标/封面上的缩写：单色，不用渐变（渐变文字既装饰又降低对比度）
  function monoStyle(size) {
    return 'font-size:' + size + 'px;font-weight:600;letter-spacing:.02em;line-height:1;color:var(--text-3);';
  }

  function fallbackIcon(text) {
    return '<span class="aicon-fallback"><span style="' + monoStyle(21) + '">' + esc(text) + '</span></span>';
  }

  function fallbackCover(text, hue) {
    var style = 'filter:hue-rotate(' + (hue || 0) + 'deg);';
    return '<div class="gcover-fallback" style="' + style + '">' +
      '<span style="' + monoStyle(44) + '">' + esc(text) + '</span></div>';
  }

  function own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  /* ---------------------------------------------------------------------------
     4. 与 C# 主机的桥接
     --------------------------------------------------------------------------- */

  function getBridge() {
    if (typeof window.chrome === 'object' && window.chrome && window.chrome.webview) {
      return window.chrome.webview;
    }
    return null;
  }

  function hasBridge() {
    var b = getBridge();
    return !!(b && typeof b.postMessage === 'function');
  }

  function send(cmd, payload) {
    if (!hasBridge()) return false;
    var message = { cmd: cmd };
    if (payload) {
      for (var k in payload) {
        if (own(payload, k)) message[k] = payload[k];
      }
    }
    try {
      getBridge().postMessage(message);
      return true;
    } catch (err) {
      console.warn('[SAM] 发送命令失败：' + cmd, err);
      return false;
    }
  }

  /* ---------------------------------------------------------------------------
     5. 事件处理（C# → JS）
     --------------------------------------------------------------------------- */

  function handleEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    var name = ev.ev;
    if (typeof name !== 'string') return;

    switch (name) {
      case 'ready':
        onReady(ev);
        break;
      case 'status':
        state.status.text = ev.text ? String(ev.text) : '';
        state.status.busy = !!ev.busy;
        renderStatus();
        break;
      case 'toast':
        toast(ev.kind || 'info', ev.title || '', ev.text || '');
        break;
      case 'error':
        openModal({
          title: ev.title || '发生错误',
          text: ev.text || '主机返回了未描述的错误。',
          danger: false,
          confirmText: '我知道了',
          showCancel: false
        });
        break;
      case 'games':
        onGames(ev);
        break;
      case 'gamesProgress':
        onGamesProgress(ev);
        break;
      case 'game':
        onGame(ev);
        break;
      case 'stored':
        onStored(ev);
        break;
      case 'unlockRun':
        onUnlockRun(ev);
        break;
      case 'scheduleList':
        onScheduleList(ev);
        break;
      case 'scheduleStarted':
        onScheduleEvent(ev, 'started');
        break;
      case 'scheduleDone':
        onScheduleEvent(ev, 'done');
        break;
      case 'scheduleMissed':
        onScheduleEvent(ev, 'missed');
        break;
      case 'schedulePool':
        onSchedulePool(ev);
        break;
      case 'appInfo':
        onAppInfo(ev);
        break;
      case 'updateResult':
        onUpdateResult(ev);
        break;
      case 'updateProgress':
        onUpdateProgress(ev);
        break;
      case 'updateInstalled':
        onUpdateInstalled(ev);
        break;
      case 'mock':
        if (!state.mock) enterMock();
        break;
      case 'window':
        applyWindowState(!!ev.maximized);
        break;
      default:
        console.warn('[SAM] 未识别的事件：' + name, ev);
    }
  }

  function onReady(ev) {
    readyAt = (window.performance && performance.now) ? performance.now() : Date.now();
    handshakeSeen = true;
    state.booted = true;
    state.meta.appId = num(ev.appId, 0);
    state.meta.gameName = ev.gameName ? String(ev.gameName) : '';
    state.meta.steamId = ev.steamId ? String(ev.steamId) : '';
    state.meta.userName = ev.userName ? String(ev.userName) : '';
    state.meta.language = ev.language ? String(ev.language) : 'zh-CN';
    state.mode = ev.mode === 'game' ? 'game' : 'picker';

    if (state.mode === 'game') {
      state.game.appId = state.meta.appId;
      state.game.name = state.meta.gameName;
      // 主机把上次的快照塞在 ready 里一起发过来：直接一次画完整界面。
      // 若分两步（先 ready 后 game），第一步会渲染出「0 个成就 / 转圈」的空骨架，
      // 第二步才填内容 —— 切换时看到的那一两帧闪烁就是这么来的。
      if (ev.cachedGame && typeof ev.cachedGame === 'object') {
        ev.cachedGame.cached = true;
        onGame(ev.cachedGame);
        announcePainted();
        return;
      }
      state.game.loading = true;
      state.status.text = '正在读取成就与统计数据…';
      state.status.busy = true;
    } else {
      if (Array.isArray(ev.cachedGames) && ev.cachedGames.length > 0) {
        onGames({ games: ev.cachedGames, cached: true, total: ev.cachedGames.length });
        announcePainted();
        return;
      }
      state.picker.loading = true;
      state.status.text = '正在扫描游戏库…';
      state.status.busy = true;
    }
    render();
    announcePainted();
  }

  // 首屏已经画完（含布局、图片解码与首次绘制）再通知主机亮窗口。
  // 主机收到 ui/painted 才把窗口从屏幕外挪进来：这样旧窗口会一直停在
  // 「正确的上一页」，直到新窗口内容已就绪才交接，中间不会露出空壳。
  var readyAt = 0;
  var paintProbe = { layoutMs: 0, imageMs: 0 };

  function announcePainted() {
    if (paintedSent) return;
    paintedSent = true;
    var t0 = readyAt || 0;
    afterPaint(function () {
      paintProbe.layoutMs = Math.round(((window.performance && performance.now) ? performance.now() : Date.now()) - t0);
      var t1 = (window.performance && performance.now) ? performance.now() : Date.now();
      waitVisibleImages(function () {
        paintProbe.imageMs = Math.round(((window.performance && performance.now) ? performance.now() : Date.now()) - t1);
        afterPaint(function () {
          send('ui/painted', { layoutMs: paintProbe.layoutMs, imageMs: paintProbe.imageMs });
        });
      });
    });
  }

  // 两次 rAF：第一次回调在样式与布局之后，第二次回调之后浏览器才真正绘制。
  function afterPaint(fn) {
    var raf = window.requestAnimationFrame;
    if (typeof raf !== 'function') {
      fn();
      return;
    }
    raf(function () {
      raf(fn);
    });
  }

  // 成就图标 / 封面是 WebView2 异步解码的：DOM 已经就位、文字已经排版，
  // 但位图还没到，这时窗口亮起来就是一屏灰色占位块，再等 100~200ms 才
  // 「啪」地变成图标。所以亮窗口之前先等视口附近的图片解码完。
  // 只等视口附近的：下面几百个成就还在 lazy 队列里，等它们纯属白等；
  // 并且最多等 IMAGE_WAIT_MS，绝不把窗口无限期留在屏幕外。
  var IMAGE_WAIT_MS = 400;

  function waitVisibleImages(done) {
    var all = document.querySelectorAll('img');
    var pending = [];
    var limit = (window.innerHeight || 800) + 240;
    for (var i = 0; i < all.length; i++) {
      var img = all[i];
      if (img.complete) continue;
      // display:none 的容器（当前没在显示的另一个视图）里图片没有布局盒，
      // 不能算「可见」，否则会白等它们到超时。
      if (!img.getClientRects().length) continue;
      var rect = img.getBoundingClientRect();
      if (rect.bottom < -240 || rect.top > limit) continue;
      pending.push(img);
    }
    if (pending.length === 0) {
      done();
      return;
    }

    var remaining = pending.length;
    var finished = false;
    var timer = setTimeout(flush, IMAGE_WAIT_MS);

    function flush() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      for (var k = 0; k < pending.length; k++) {
        pending[k].removeEventListener('load', one);
        pending[k].removeEventListener('error', one);
      }
      done();
    }

    function one() {
      remaining--;
      if (remaining <= 0) flush();
    }

    for (var j = 0; j < pending.length; j++) {
      if (pending[j].complete) {
        remaining--;
        continue;
      }
      pending[j].addEventListener('load', one);
      pending[j].addEventListener('error', one);
    }
    if (remaining <= 0) flush();
  }

  function onGames(ev) {
    var list = Array.isArray(ev.games) ? ev.games : [];
    state.picker.games = list.map(function (g) {
      return {
        id: g && g.id !== undefined ? g.id : 0,
        name: g && g.name ? String(g.name) : '未命名游戏',
        type: g && TYPE_LABEL[g.type] ? g.type : 'junk',
        // 本机装过但 Steam 说当前账号没拥有：卡片上要打「未在库中」。
        unowned: !!(g && g.unowned),
        capsule: g && g.capsule ? String(g.capsule) : null,
        capsules: g && Array.isArray(g.capsules) ? g.capsules.map(String) : null
      };
    });
    state.picker.total = typeof ev.total === 'number' ? ev.total : state.picker.games.length;
    var cached = !!ev.cached;
    state.picker.loading = false;
    state.status.busy = cached;
    state.status.text = cached
      ? '正在刷新游戏库…'
      : '扫描完成，共找到 ' + state.picker.total + ' 个游戏';
    if (state.mode !== 'picker') {
      state.mode = 'picker';
    }
    render();
  }

  function onGamesProgress(ev) {
    state.picker.scanning = num(ev.scanning, 0);
    state.picker.loading = true;
    state.status.text = '正在扫描游戏库… 已发现 ' + state.picker.scanning + ' 个';
    state.status.busy = true;
    renderStatus();
  }

  function normalizeAchievement(a) {
    var id = a && a.id !== undefined && a.id !== null ? String(a.id) : '';
    return {
      id: id,
      name: a && a.name ? String(a.name) : id,
      desc: a && a.desc ? String(a.desc) : '',
      icon: a && a.icon ? String(a.icon) : null,
      iconLocked: a && a.iconLocked ? String(a.iconLocked) : null,
      achieved: !!(a && a.achieved),
      unlockTime: a && typeof a.unlockTime === 'number' && a.unlockTime > 0 ? a.unlockTime : null,
      hidden: !!(a && a.hidden),
      protect: !!(a && a.protect),
      rarity: a && typeof a.rarity === 'number' && a.rarity >= 0 ? a.rarity : -1
    };
  }

  function normalizeStat(s) {
    var min = num(s && s.min, 0);
    var max = num(s && s.max, 0);
    if (max <= min) max = Math.max(min + 1, 1);
    var id = s && s.id !== undefined && s.id !== null ? String(s.id) : '';
    return {
      id: id,
      name: s && s.name ? String(s.name) : id,
      value: num(s && s.value, min),
      isFloat: !!(s && s.isFloat),
      min: min,
      max: max,
      incrementOnly: !!(s && s.incrementOnly),
      protect: !!(s && s.protect)
    };
  }

  function onGame(ev) {
    var previousAppId = state.game.appId;
    var cached = !!ev.cached;
    state.booted = true;
    state.mode = 'game';
    state.game.appId = num(ev.appId, state.meta.appId);
    if (previousAppId !== state.game.appId) {
      state.game.unlock = { active: false, done: 0, total: 0, next: 0 };
      // 换游戏了：上一个游戏的勾选没有意义（id 空间不同），清掉。
      clearSelection();
      if (els.selBar) setHidden(els.selBar, true);
    }
    state.game.name = ev.name ? String(ev.name) : (state.meta.gameName || '未知游戏');
    if (ev.capsule) state.game.capsule = String(ev.capsule);
    else if (!state.game.capsule) state.game.capsule = capsuleForAppId(state.game.appId);
    state.game.capsules = Array.isArray(ev.capsules) ? ev.capsules.map(String) : null;
    state.game.achievements = (Array.isArray(ev.achievements) ? ev.achievements : []).map(normalizeAchievement);
    state.game.stats = (Array.isArray(ev.stats) ? ev.stats : []).map(normalizeStat);
    state.game.summary = {
      total: ev.summary && typeof ev.summary.total === 'number' ? ev.summary.total : state.game.achievements.length,
      unlocked: ev.summary && typeof ev.summary.unlocked === 'number'
        ? ev.summary.unlocked
        : countUnlocked(state.game.achievements)
    };
    recordProgress(state.game.appId, state.game.summary.total, state.game.summary.unlocked);
    // 缓存快照只是先垫一层内容，Steam 数据马上会再推一次并整表覆盖。
    // 这里必须把 loading 关掉，否则 renderGame 只画转圈、不画列表，缓存就白推了。
    state.game.loading = false;
    state.pending = { ach: {}, stats: {} };
    state.saving = false;
    window.clearTimeout(saveGuard);
    state.status.busy = cached;
    state.status.text = cached
      ? '正在载入《' + state.game.name + '》…'
      : '已载入《' + state.game.name + '》：' +
        state.game.achievements.length + ' 个成就、' + state.game.stats.length + ' 项统计';
    render();
  }

  function onUnlockRun(ev) {
    // manual 是前端本地状态（主机不知道这次是「指定成就」还是随机挑的），
    // 每次进度事件都要带过来，否则进度条文案会退回「随机解锁中」。
    var wasManual = !!(state.game.unlock && state.game.unlock.manual);
    if (ev && ev.active) {
      state.game.unlock = {
        active: true,
        done: num(ev.done, 0),
        total: num(ev.total, 0),
        next: num(ev.next, 0),
        manual: wasManual
      };
      if (ev.id) {
        var a = findAch(ev.id);
        if (a) {
          a.achieved = true;
          if (typeof ev.unlockTime === 'number' && ev.unlockTime > 0) a.unlockTime = ev.unlockTime;
          delete state.pending.ach[a.id];
        }
      }
      state.status.text = (wasManual ? '指定解锁进行中：' : '随机解锁进行中：') + state.game.unlock.done + ' / ' + state.game.unlock.total +
        (state.game.unlock.next > 0 ? '，下一个约 ' + state.game.unlock.next + ' 秒后解锁。' : '。');
      state.status.busy = true;
      renderGame();
      renderStatus();
      return;
    }

    state.game.unlock = {
      active: false,
      done: num(ev && ev.done, 0),
      total: num(ev && ev.total, 0),
      next: 0
    };
    state.status.busy = false;
    var label = wasManual ? '指定解锁' : '随机解锁';
    if (ev && ev.cancelled) {
      state.status.text = '已停止' + label + '：本次共解锁 ' + state.game.unlock.done + ' 个成就。';
    } else if (ev && ev.finished) {
      state.status.text = label + '完成：本次共解锁 ' + state.game.unlock.done + ' 个成就。';
    }
    renderGame();
    renderStatus();
  }

  function renderUnlockBar() {
    if (!els.unlockBar) return;
    var u = state.game.unlock || { active: false, done: 0, total: 0, next: 0 };
    var show = state.mode === 'game' && u.active;
    setHidden(els.unlockBar, !show);
    // 解锁进行中不能再来一轮，但不用 disabled：用户刚点完这个按钮，把它 disabled
    // 会把焦点甩到 body（键盘用户直接失位）。改成 aria-disabled + 忙碌光标，
    // 点下去由 onRandomUnlock 里的守卫给一句提示。
    if (els.btnRandom) {
      els.btnRandom.disabled = false;
      els.btnRandom.classList.toggle('is-busy', !!show);
      els.btnRandom.setAttribute('aria-disabled', show ? 'true' : 'false');
    }
    if (!show) return;

    var pct = u.total > 0 ? (u.done / u.total) * 100 : 0;
    // 只改 transform：width 会让每一帧都重新布局整条工具行
    if (els.unlockBarFill) {
      els.unlockBarFill.style.transform = 'scaleX(' + (Math.max(0, Math.min(100, pct)) / 100) + ')';
    }
    if (els.unlockBarText) {
      var text = (u.manual ? '指定解锁中：' : '随机解锁中：') + u.done + ' / ' + u.total + ' 个成就';
      if (u.next > 0) text += '，下一个约 ' + fmtGap(u.next) + '后';
      els.unlockBarText.textContent = text;
    }
  }

  function onStored(ev) {
    window.clearTimeout(saveGuard);
    state.saving = false;
    state.pending = { ach: {}, stats: {} };
    render();
  }

  function countUnlocked(list) {
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i].achieved) n++;
    }
    return n;
  }

  /* ---------------------------------------------------------------------------
     6. 读取期望值（本地待保存改动优先）
     --------------------------------------------------------------------------- */

  function desiredAch(a) {
    return own(state.pending.ach, a.id) ? !!state.pending.ach[a.id] : !!a.achieved;
  }

  function desiredStat(s) {
    return own(state.pending.stats, s.id) ? Number(state.pending.stats[s.id]) : s.value;
  }

  function findAch(id) {
    var key = String(id);
    var list = state.game.achievements;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === key) return list[i];
    }
    return null;
  }

  function findStat(id) {
    var key = String(id);
    var list = state.game.stats;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === key) return list[i];
    }
    return null;
  }

  function progressInfo() {
    var list = state.game.achievements;
    var unlocked = 0;
    for (var i = 0; i < list.length; i++) {
      if (desiredAch(list[i])) unlocked++;
    }
    return { unlocked: unlocked, total: list.length };
  }

  function dirtyCount() {
    var n = 0;
    var i;
    var list = state.game.achievements;
    for (i = 0; i < list.length; i++) {
      if (own(state.pending.ach, list[i].id) && !!state.pending.ach[list[i].id] !== !!list[i].achieved) n++;
    }
    var stats = state.game.stats;
    for (i = 0; i < stats.length; i++) {
      if (own(state.pending.stats, stats[i].id) && Number(state.pending.stats[stats[i].id]) !== stats[i].value) n++;
    }
    return n;
  }

  function collectChanges() {
    var achievements = {};
    var stats = {};
    var i;
    var list = state.game.achievements;
    for (i = 0; i < list.length; i++) {
      var a = list[i];
      if (own(state.pending.ach, a.id)) {
        var want = !!state.pending.ach[a.id];
        if (want !== !!a.achieved) achievements[a.id] = want;
      }
    }
    var statList = state.game.stats;
    for (i = 0; i < statList.length; i++) {
      var s = statList[i];
      if (own(state.pending.stats, s.id)) {
        var v = Number(state.pending.stats[s.id]);
        if (isFinite(v) && v !== s.value) stats[s.id] = v;
      }
    }
    return { achievements: achievements, stats: stats };
  }

  /* ---------------------------------------------------------------------------
     7. 渲染
     --------------------------------------------------------------------------- */

  function render() {
    document.body.setAttribute('data-mode', state.mode);
    renderTitlebar();
    renderToolbar();
    if (state.mode === 'picker') {
      setHidden(els.viewPicker, false);
      setHidden(els.viewGame, true);
      renderPicker();
    } else {
      setHidden(els.viewPicker, true);
      setHidden(els.viewGame, false);
      renderGame();
    }
    renderStatus();
    window.requestAnimationFrame(markLoadedImages);
  }

  function renderTitlebar() {
    if (state.mode === 'picker') {
      els.brandSub.textContent = state.picker.total > 0
        ? '共 ' + state.picker.total + ' 个游戏 · 选择要管理的游戏'
        : '成就与统计编辑工具';
    } else {
      els.brandSub.textContent = state.game.name ? state.game.name : '成就与统计编辑工具';
      els.brandSub.title = state.game.name || '';
    }
    setHidden(els.mockChip, !state.mock);
    if (state.mock) {
      els.mockChip.title = '当前为演示数据，未连接 Steam';
    }
    var who = state.meta.userName;
    if (who) {
      els.userChip.textContent = who;
      els.userChip.title = state.meta.steamId ? 'SteamID：' + state.meta.steamId : who;
      setHidden(els.userChip, false);
    } else {
      setHidden(els.userChip, true);
    }
    els.brandMark.title = state.mode === 'game'
      ? '返回游戏库（Esc 也可返回）'
      : (state.mock ? '返回游戏列表（演示模式）' : 'Steam 成就管理器');
    renderScheduleChip();
  }

  function setActive(container, key, value) {
    if (!container) return;
    var items = container.querySelectorAll('.seg__item');
    for (var i = 0; i < items.length; i++) {
      var attr = items[i].getAttribute(key);
      var on = attr === value;
      if (on) items[i].classList.add('is-active');
      else items[i].classList.remove('is-active');
      items[i].setAttribute('aria-selected', on ? 'true' : 'false');
      items[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function renderToolbar() {
    setHidden(els.tbPicker, state.mode !== 'picker');
    setHidden(els.tbGame, state.mode !== 'game');
    setActive(els.pickerTypeSeg, 'data-type', state.picker.type);
    setActive(els.achFilterSeg, 'data-filter', state.ui.filter);
    setActive(els.achSortSeg, 'data-sort', state.ui.sort);
    setActive(els.gameTabs, 'data-tab', state.ui.tab);

    var onAchTab = state.ui.tab === 'achievements';
    setHidden(els.achSearchWrap, !onAchTab);
    setHidden(els.achFilterSeg, !onAchTab);
    // 排序只在「成就」页且确实有成就可排时才出现，统计页/空列表不占位置。
    setHidden(els.achSortSeg, !onAchTab || state.game.achievements.length === 0);
    setHidden(els.achActions, !onAchTab);

    renderSaveButton();
  }

  function renderSaveButton() {
    var dirty = dirtyCount();
    // 徽标常驻：0 也要显示，否则用户无法一眼确认「现在确实没有未保存改动」。
    // 0 用弱化色，和「有改动」的强调色区分开。
    setHidden(els.saveBadge, false);
    els.saveBadge.textContent = String(dirty);
    if (dirty === 0) els.saveBadge.classList.add('is-idle');
    else els.saveBadge.classList.remove('is-idle');
    setHidden(els.saveSpinner, !state.saving);
    els.saveLabel.textContent = state.saving ? '保存中…' : '保存改动';
    els.btnSave.disabled = !state.saving && dirty === 0;
    if (state.saving) els.btnSave.classList.add('is-busy');
    else els.btnSave.classList.remove('is-busy');
    els.btnSave.title = dirty > 0
      ? '保存 ' + dirty + ' 处改动（Ctrl+S）'
      : '暂无可保存的改动';
  }

  function renderStatus() {
    els.statusText.textContent = state.status.text || '';
    els.statusText.title = state.status.text || '';
    setHidden(els.statusSpinner, !state.status.busy);

    var parts = [];
    if (state.mode === 'picker') {
      var shown = filteredGames().length;
      parts.push('共 <b>' + state.picker.total + '</b> 个游戏');
      if (state.picker.type !== 'all') parts.push('只看 <b>' + (TYPE_LABEL[state.picker.type] || '') + '</b>');
      if (shown !== state.picker.total) parts.push('筛选出 <b>' + shown + '</b> 个');
    } else {
      var p = progressInfo();
      parts.push('成就 <b>' + p.unlocked + '</b> / <b>' + p.total + '</b>');
      parts.push('统计 <b>' + state.game.stats.length + '</b> 项');
      var d = dirtyCount();
      if (d > 0) parts.push('待保存 <b>' + d + '</b>');
    }
    var sj = state.schedule.jobs || [];
    if (sj.length > 0) parts.push('定时 <b>' + sj.length + '</b> 个');
    if (state.mock) parts.push('演示模式');
    els.statusMeta.innerHTML = parts.map(function (t) {
      return '<span>' + t + '</span>';
    }).join('');
  }

  /* ---------- Picker ---------- */

  function filteredGames() {
    var q = state.picker.query.trim().toLowerCase();
    var type = state.picker.type;
    return state.picker.games.filter(function (g) {
      if (type !== 'all' && g.type !== type) return false;
      if (!q) return true;
      if (String(g.name).toLowerCase().indexOf(q) >= 0) return true;
      return String(g.id).indexOf(q) >= 0;
    });
  }

  // 各类型有多少个游戏。只按类型统计，不受搜索影响 —— 搜索时数字保持稳定，
  // 用户才能看出「是搜索没命中，还是这个类型本来就没东西」。
  function typeCounts() {
    var counts = { all: state.picker.games.length };
    for (var key in TYPE_LABEL) {
      if (Object.prototype.hasOwnProperty.call(TYPE_LABEL, key)) counts[key] = 0;
    }
    for (var i = 0; i < state.picker.games.length; i++) {
      var t = state.picker.games[i].type;
      if (counts[t] !== undefined) counts[t] += 1;
    }
    return counts;
  }

  // 数量写进段控，0 个的档位置灰禁点：点进去必然是空列表，不如不让点。
  function syncTypeSeg() {
    if (!els.pickerTypeSeg) return;
    var counts = typeCounts();
    var items = els.pickerTypeSeg.querySelectorAll('.seg__item');
    for (var i = 0; i < items.length; i++) {
      var type = items[i].getAttribute('data-type');
      var n = counts[type] || 0;
      var numEl = items[i].querySelector('.seg__num');
      if (numEl) numEl.textContent = n > 0 ? String(n) : '';
      var empty = type !== 'all' && n === 0;
      if (empty) items[i].classList.add('is-empty');
      else items[i].classList.remove('is-empty');
      items[i].disabled = empty;
      items[i].setAttribute('aria-disabled', empty ? 'true' : 'false');
    }
  }

  function ensurePickerType() {
    if (state.picker.type === 'all') return;
    var counts = typeCounts();
    if (counts[state.picker.type] > 0) return;
    state.picker.type = 'all';
    savePickerType('all');
  }

  function clearPickerFilter() {
    state.picker.query = '';
    state.picker.type = 'all';
    savePickerType('all');
    if (els.pickerSearch) els.pickerSearch.value = '';
    setHidden(els.pickerSearchClear, true);
    setActive(els.pickerTypeSeg, 'data-type', 'all');
    renderPicker();
    renderStatus();
    if (els.pickerSearch) els.pickerSearch.focus();
  }

  /* 把候选封面串成一个属性，图片加载失败时按顺序换下一个。 */
  function capList(g) {
    var list = [];
    if (g && Array.isArray(g.capsules)) {
      for (var i = 0; i < g.capsules.length; i++) {
        var u = g.capsules[i];
        if (u && list.indexOf(u) < 0) list.push(String(u));
      }
    }
    if (g && g.capsule && list.indexOf(String(g.capsule)) < 0) list.unshift(String(g.capsule));
    return list;
  }

  function coverImgHtml(g) {
    var list = capList(g);
    if (list.length === 0) return '';
    return '<img src="' + esc(list[0]) + '" data-caps="' + esc(list.join('|')) +
      '" data-caps-idx="0" alt="" decoding="async"' + (arguments.length > 1 && arguments[1] ? ' loading="lazy"' : '') + ' />';
  }

  function typeTagHtml(type) {
    var key = TYPE_LABEL[type] ? type : 'junk';
    return '<span class="gtag gtag--' + key + '">' + TYPE_LABEL[key] + '</span>';
  }

  // 卡片第二行：能拿到进度就给进度，拿不到就给 AppID。
  // 永远返回一句非空文案，否则卡片高度会随数据有无而跳动。
  function cardMetaText(g) {
    var p = sessionProgress[String(g.id)];
    if (p && p.total > 0) return p.unlocked + ' / ' + p.total + ' 成就';
    return 'AppID ' + g.id;
  }

  function gameCardHtml(g, index) {
    var mono = monogram(g.name);
    var hue = hash32('' + g.id) % 300;
    var out = [];
    out.push('<button type="button" class="game-card" data-id="' + esc(g.id) + '"');
    out.push(' title="' + esc(g.unowned
      ? g.name + '（本机装过，但 Steam 显示当前账号未拥有：可能是家庭共享被收回、免费周末结束或已退款）'
      : g.name) + '">');
    out.push('<span class="game-card__cover" data-mono="' + esc(mono) + '">');
    var cover = coverImgHtml(g, true);
    out.push(cover || fallbackCover(mono, hue));
    out.push('</span>');
    // 正式版占绝大多数，逐张标注等于没标；只有例外（试玩/模组/其他）才显示标签。
    // 「未在库中」是扫描兜底带出来的：本机装过/跑过，但 Steam 说当前账号没拥有（家庭共享、免费周末结束等）。
    var tags = [];
    if (g.type && g.type !== 'normal') tags.push(typeTagHtml(g.type));
    if (g.unowned) tags.push('<span class="gtag gtag--unowned">未在库中</span>');
    out.push(tags.length ? '<span class="game-card__tags">' + tags.join('') + '</span>' : '');
    out.push('<span class="game-card__name">' + esc(g.name) + '</span>');
    out.push('<span class="game-card__meta">' + esc(cardMetaText(g)) + '</span>');
    out.push('<span class="game-card__hover"></span>');
    out.push('</button>');
    return out.join('');
  }

  function skeletonHtml(count) {
    var out = [];
    for (var i = 0; i < count; i++) {
      out.push('<div class="skel"><div class="skel__cover"></div></div>');
    }
    return out.join('');
  }

  function renderPicker() {
    if (state.picker.loading && state.picker.games.length === 0) {
      setHidden(els.gameGrid, true);
      setHidden(els.pickerEmpty, true);
      els.pickerSkeleton.classList.add('is-on');
      els.pickerSkeleton.innerHTML = skeletonHtml(8);
      return;
    }
    els.pickerSkeleton.classList.remove('is-on');
    els.pickerSkeleton.innerHTML = '';

    // 重新扫描后某个类型可能一个都不剩了，别把用户困在空列表里。
    ensurePickerType();
    setActive(els.pickerTypeSeg, 'data-type', state.picker.type);
    syncTypeSeg();

    var list = filteredGames();
    setHidden(els.gameGrid, list.length === 0);
    setHidden(els.pickerEmpty, list.length > 0);

    if (list.length === 0) {
      if (state.picker.games.length === 0) {
        els.pickerEmptyTitle.textContent = '还没有可管理的游戏';
        els.pickerEmptyText.textContent = '未在 Steam 库中找到任何游戏，试试点击右上角「重新扫描」。';
        setHidden(els.pickerEmptyAction, true);
      } else {
        // 这里一定是有筛选条件才空：没有条件时 filteredGames 等于全部游戏。
        var q = state.picker.query.trim();
        var typeLabel = TYPE_LABEL[state.picker.type] || '';
        els.pickerEmptyTitle.textContent = '没有匹配的游戏';
        if (q && state.picker.type !== 'all') {
          els.pickerEmptyText.textContent = '「' + typeLabel + '」里没有名称或 AppID 包含「' + q + '」的游戏。';
        } else if (q) {
          els.pickerEmptyText.textContent = '没有名称或 AppID 包含「' + q + '」的游戏。';
        } else {
          els.pickerEmptyText.textContent = '「' + typeLabel + '」分类下暂时没有游戏。';
        }
        if (els.pickerEmptyAction) els.pickerEmptyAction.textContent = '清空筛选';
        setHidden(els.pickerEmptyAction, false);
      }
      els.gameGrid.innerHTML = '';
      return;
    }
    setHidden(els.pickerEmptyAction, true);
    els.gameGrid.innerHTML = list.map(gameCardHtml).join('');
    markLoadedImages();
  }

  /* ---------- Game ---------- */

  // 全服解锁率是否低于阈值（rarity < 0 表示 Steam 没有给出百分比，不算稀有）
  function isRareAt(a, pct) {
    return !!a && typeof a.rarity === 'number' && a.rarity >= 0 && a.rarity < pct;
  }

  function isRare(a) {
    return isRareAt(a, RARE_PCT);
  }

  function fmtPct(v) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0) return '—';
    if (v >= 10) return Math.round(v) + '%';
    if (v >= 1) return (Math.round(v * 10) / 10) + '%';
    return (Math.round(v * 100) / 100) + '%';
  }

  function achMatches(a, on) {
    var filter = state.ui.filter;
    if (filter === 'unlocked' && !on) return false;
    if (filter === 'locked' && on) return false;
    if (filter === 'rare' && !isRare(a)) return false;
    var q = state.ui.query.trim().toLowerCase();
    if (!q) return true;
    if (String(a.name).toLowerCase().indexOf(q) >= 0) return true;
    if (String(a.desc).toLowerCase().indexOf(q) >= 0) return true;
    return String(a.id).toLowerCase().indexOf(q) >= 0;
  }

  // 成就排序。default 保持 Steam 返回的原始顺序（那是游戏内的排列逻辑，通常有意为之）。
  // 稀有度用 game 里下发的全服解锁率（rarity 是百分比，越小越稀有）；
  // rarity < 0 表示 Steam 没给这个数字（隐藏成就常见），这类一律沉到最后，
  // 否则会被当成「0% = 最稀有」排在最前面，反而误导。
  var ACH_SORTS = {
    default: null,
    rarityAsc: function (a, b) {
      var ra = (a && typeof a.rarity === 'number' && a.rarity >= 0) ? a.rarity : Infinity;
      var rb = (b && typeof b.rarity === 'number' && b.rarity >= 0) ? b.rarity : Infinity;
      if (ra !== rb) return ra - rb;
      return String(a.name).localeCompare(String(b.name), 'zh-Hans-CN');
    },
    rarityDesc: function (a, b) {
      var ra = (a && typeof a.rarity === 'number' && a.rarity >= 0) ? a.rarity : -Infinity;
      var rb = (b && typeof b.rarity === 'number' && b.rarity >= 0) ? b.rarity : -Infinity;
      if (ra !== rb) return rb - ra;
      return String(a.name).localeCompare(String(b.name), 'zh-Hans-CN');
    },
    name: function (a, b) {
      return String(a.name).localeCompare(String(b.name), 'zh-Hans-CN');
    }
  };

  function sortAchList(list) {
    var cmp = ACH_SORTS[state.ui.sort];
    if (!cmp) return list;
    // 复制一份再排，别把 state.game.achievements 的顺序改掉（切回「默认」要能还原）
    return list.slice().sort(cmp);
  }

  function filteredAch() {
    var list = state.game.achievements.filter(function (a) {
      return achMatches(a, desiredAch(a));
    });
    return sortAchList(list);
  }

  /* ---------- 多选 ---------- */

  // 选中的成就 id 集合。切换游戏时清空（不同游戏的 id 混在一起没有意义）。
  function selectedIds() {
    var out = [];
    for (var id in state.ui.selected) {
      if (Object.prototype.hasOwnProperty.call(state.ui.selected, id)) out.push(id);
    }
    return out;
  }

  function selectedCount() {
    return selectedIds().length;
  }

  function clearSelection() {
    state.ui.selected = {};
  }

  function toggleSelected(id) {
    if (!id) return;
    if (state.ui.selected[id]) delete state.ui.selected[id];
    else state.ui.selected[id] = true;
  }

  // 只改 DOM，不整表重绘 —— 重绘会丢滚动位置，几百行时尤其明显。
  function paintSelection() {
    var n = selectedCount();
    if (els.selBar) setHidden(els.selBar, n === 0);
    if (els.selBarCount) els.selBarCount.textContent = '已选 ' + n + ' 项';
    if (!els.achGrid) return;
    var rows = els.achGrid.querySelectorAll('.ach');
    for (var i = 0; i < rows.length; i++) {
      var id = rows[i].getAttribute('data-id');
      var on = !!state.ui.selected[id];
      rows[i].classList.toggle('is-selected', on);
      rows[i].setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }

  // 把当前筛选出来的成就全选上（不是整个游戏，避免误伤看不见的行）。
  function selectAllVisible() {
    var list = filteredAch();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id) state.ui.selected[list[i].id] = true;
    }
    paintSelection();
  }

  // 批量把选中的成就设成解锁 / 锁定。走和单行 toggleAch 同一条 pending 通道，
  // 所以「保存改动」按钮的计数和撤销都自然生效。
  function applySelection(achieve) {
    var ids = selectedIds();
    if (ids.length === 0) return;
    var changed = 0;
    for (var i = 0; i < ids.length; i++) {
      var a = findAch(ids[i]);
      if (!a) continue;
      if (a.protect) continue; // 受保护的成就改不了，静默跳过
      var cur = desiredAch(a);
      if (cur === achieve) continue;
      state.pending.ach[a.id] = achieve;
      changed++;
    }
    if (changed === 0) {
      toast('info', '没有需要改的', achieve ? '选中的成就都已经解锁了。' : '选中的成就都还没解锁。');
      return;
    }
    renderGame();
    renderSaveButton();
    toast('success', achieve ? '已加入解锁队列' : '已加入锁定队列',
      changed + ' 个成就待保存，记得点右上角「保存改动」。');
  }

  function achIconHtml(a, on) {
    var src = (!on && a.iconLocked) ? a.iconLocked : a.icon;
    if (src) {
      return '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" />';
    }
    return fallbackIcon(monogram(a.name));
  }

  function achTagsHtml(a, on) {
    var out = [];
    if (on && a.unlockTime) {
      out.push('<span class="tag tag--time">' + SVG_CLOCK + esc(fmtTime(a.unlockTime)) + '</span>');
    }
    if (own(state.pending.ach, a.id)) {
      out.push('<span class="tag tag--ok">待保存</span>');
    }
    // 全服解锁率：只要 Steam 给了数字就显示，不限于「稀有」。
    // 「这个成就有多少比例的玩家拿到过」本身是有用信息，只在稀有档才显示会让
    // 绝大多数行看不出难易；稀有的仍然用 tag--rare 的醒目配色区分出来。
    if (typeof a.rarity === 'number' && a.rarity >= 0) {
      if (isRare(a)) {
        out.push('<span class="tag tag--rare" title="全服解锁率 ' + fmtPct(a.rarity) + '">' +
          SVG_RARE + '稀有 ' + fmtPct(a.rarity) + '</span>');
      } else {
        out.push('<span class="tag tag--rate" title="全服解锁率 ' + fmtPct(a.rarity) + '">' +
          fmtPct(a.rarity) + ' 的玩家已解锁</span>');
      }
    }
    if (a.protect) {
      out.push('<span class="tag tag--protect">' + SVG_LOCK + '受保护</span>');
    }
    if (a.hidden) {
      out.push('<span class="tag tag--hidden">隐藏</span>');
    }
    // 不再给每个未解锁成就补一个「未解锁」标签：365 行都写同一句是纯噪音，
    // 未解锁本身由「名字降一级 + 无勾」表达。
    return out.join('');
  }

  // 一行一个成就：图标 | 名称+描述 | 标签 | 勾选 + 解锁开关。用 grid-template-areas 直接排版，
  // 不再包一层 .ach__body（包裹层会打断 grid 区域布局）。无入场动画：长列表错峰
  // 会让人等，且和首帧分块渲染叠加成两次视觉跳动。
  //
  // 交互分层：点整行 = 勾选（多选，用于批量操作）；右侧那个圆勾 = 切换解锁状态。
  // 以前点整行直接切换解锁，长列表里很容易误触；拆开之后批量操作也有了入口。
  function achCardHtml(a, index) {
    var on = desiredAch(a);
    var selected = !!state.ui.selected[a.id];
    var classes = 'ach ' + (on ? 'is-on' : 'is-locked') + (selected ? ' is-selected' : '');
    var desc = (a.hidden && !on) ? '隐藏成就：解锁前无法查看描述。' : (a.desc || '暂无描述');
    var out = [];
    out.push('<div class="' + classes + '" data-id="' + esc(a.id) + '"');
    out.push(' role="checkbox" aria-checked="' + (selected ? 'true' : 'false') + '"');
    out.push(' tabindex="0"');
    out.push(' title="点击勾选；点右侧圆点切换解锁状态">');
    out.push('<span class="ach__sel" aria-hidden="true">' + SVG_CHECK + '</span>');
    out.push('<span class="ach__icon">' + achIconHtml(a, on) + '</span>');
    out.push('<span class="ach__name" title="' + esc(a.name) + '">' + esc(a.name) + '</span>');
    out.push('<span class="ach__desc" title="' + esc(desc) + '">' + esc(desc) + '</span>');
    out.push('<span class="ach__foot">' + achTagsHtml(a, on) + '</span>');
    out.push('<button type="button" class="ach__check" data-role="toggle"');
    out.push(' aria-pressed="' + (on ? 'true' : 'false') + '"');
    out.push(' aria-label="' + (on ? '锁定这个成就' : '解锁这个成就') + '"');
    out.push(' title="' + (on ? '点击锁定' : '点击解锁') + '">' + SVG_CHECK + '</button>');
    out.push('</div>');
    return out.join('');
  }

  function statTagsHtml(s) {
    var out = [];
    if (s.protect) {
      out.push('<span class="tag tag--protect">' + SVG_LOCK + '受保护</span>');
    }
    if (s.incrementOnly) {
      out.push('<span class="tag tag--ok">只增</span>');
    }
    if (out.length === 0) {
      out.push('<span class="tag">可编辑</span>');
    }
    return out.join('');
  }

  function rangeText(s) {
    var lo = Number(s.min);
    var hi = Number(s.max);
    var loOpen = !isFinite(lo) || lo <= -2147483648;
    var hiOpen = !isFinite(hi) || hi >= 2147483647;
    if (loOpen && hiOpen) return '<span class="stat-range__any">不限</span>';
    if (hiOpen) return '≥ ' + fmtNumber(lo, s.isFloat);
    if (loOpen) return '≤ ' + fmtNumber(hi, s.isFloat);
    return fmtNumber(lo, s.isFloat) + ' – ' + fmtNumber(hi, s.isFloat);
  }

  function statRowHtml(s) {
    var value = desiredStat(s);
    var rows = state.pending.stats;
    var classes = [];
    if (own(rows, s.id)) classes.push('is-edited');
    if (s.protect) classes.push('is-protect');
    var out = [];
    out.push('<tr data-id="' + esc(s.id) + '"');
    if (classes.length) out.push(' class="' + classes.join(' ') + '"');
    out.push('>');
    out.push('<td class="stat-name" title="' + esc(s.id) + '">' + esc(s.name) +
      '<small>' + esc(s.id) + '</small></td>');
    out.push('<td class="c-val"><input class="stat-input" type="number" inputmode="decimal" data-id="' +
      esc(s.id) + '" step="' + (s.isFloat ? '0.01' : '1') +
      '" min="' + s.min + '" max="' + s.max +
      '" value="' + esc(fmtNumber(value, s.isFloat)) + '"' +
      (s.protect ? ' disabled' : '') +
      ' aria-label="' + esc(s.name) + '" /></td>');
    out.push('<td class="stat-range">' + rangeText(s) + '</td>');
    out.push('<td class="stat-flag">' + statTagsHtml(s) + '</td>');
    out.push('</tr>');
    return out.join('');
  }

  function renderSideCover() {
    var g = state.game;
    var mono = monogram(g.name || 'SAM');
    els.sideCover.setAttribute('data-mono', mono);
    var cover = coverImgHtml(g);
    els.sideCover.innerHTML = cover || fallbackCover(mono, hash32('' + g.appId) % 300);
    els.sideTitle.textContent = g.name || '未选择游戏';
    els.sideTitle.title = g.name || '';

    var meta = [];
    if (g.appId) meta.push('<span class="chip">AppID ' + esc(g.appId) + '</span>');
    meta.push('<span class="chip">' + g.achievements.length + ' 个成就</span>');
    meta.push('<span class="chip">' + g.stats.length + ' 项统计</span>');
    els.sideMeta.innerHTML = meta.join('');
  }

  function renderSideFacts() {
    var p = progressInfo();
    var ratio = p.total > 0 ? p.unlocked / p.total : 0;
    var pct = ratio * 100;
    els.progUnlocked.textContent = String(p.unlocked);
    els.progTotal.textContent = String(p.total);
    els.progPct.textContent = (pct % 1 === 0 ? String(Math.round(pct)) : pct.toFixed(1)) + '%';
    els.progRest.textContent = '剩余 ' + (p.total - p.unlocked) + ' 项';
    els.progFill.style.transform = 'scaleX(' + ratio + ')';

    // 这三项以前是「成就进度 / 统计项目 / 待保存改动」，分别和上方大数字、
    // meta 行、右上角保存按钮重复。改成左栏独有的两条：什么时候解锁的、有多少稀有成就。
    var list = state.game.achievements;
    var latest = 0;
    var rareTotal = 0;
    var rareUnlocked = 0;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (isRare(a)) rareTotal++;
      if (!desiredAch(a)) continue;
      if (isRare(a)) rareUnlocked++;
      if (a.unlockTime && a.unlockTime > latest) latest = a.unlockTime;
    }
    els.sideFacts.innerHTML = [
      '<div><dt>最近解锁</dt><dd>' + (latest > 0 ? esc(fmtAgo(latest)) : '—') + '</dd></div>',
      '<div><dt>稀有成就</dt><dd>' + (rareTotal > 0 ? rareUnlocked + ' / ' + rareTotal : '—') + '</dd></div>'
    ].join('');

    recordProgress(state.game.appId, p.total, p.unlocked);
  }

  function renderGame() {
    renderSideCover();
    renderUnlockBar();

    if (state.game.loading) {
      setHidden(els.gameLoading, false);
      setHidden(els.achGrid, true);
      setHidden(els.achEmpty, true);
      setHidden(els.statWrap, true);
      renderSideFacts();
      return;
    }
    setHidden(els.gameLoading, true);

    if (state.ui.tab === 'stats') {
      setHidden(els.achGrid, true);
      setHidden(els.achEmpty, true);
      setHidden(els.statWrap, false);
      renderStats();
      renderSideFacts();
      return;
    }

    setHidden(els.statWrap, true);
    var list = filteredAch();
    setHidden(els.achGrid, list.length === 0);
    setHidden(els.achEmpty, list.length > 0);

    if (list.length === 0) {
      els.achGrid.innerHTML = '';
      // 列表空了就没有可操作的行，多选条一起收起（但选中集合保留：
      // 切到别的筛选再切回来，勾选还在，符合预期）。
      if (els.selBar) setHidden(els.selBar, true);
      if (state.game.achievements.length === 0) {
        els.achEmptyTitle.textContent = '这个游戏没有成就';
        els.achEmptyText.textContent = 'Steam 未返回任何成就数据，可能该游戏不支持成就系统。';
      } else {
        els.achEmptyTitle.textContent = '没有匹配的成就';
        els.achEmptyText.textContent = state.ui.filter === 'rare'
          ? '这个游戏没有全服解锁率低于 ' + RARE_PCT + '% 的成就。'
          : '换个关键词，或切换「全部 / 已解锁 / 未解锁 / 稀有」。';
      }
    } else {
      renderAchGrid(list);
      renderSideFacts();
      return;
    }
    markLoadedImages();
    renderSideFacts();
  }

  /* 一次渲染整表，屏幕外的行由 .ach 上的 content-visibility 跳过布局与绘制。
     以前的 JS 分块追加要跑几十次 setTimeout，滚动时还能看到列表「越滚越长」；
     现在浏览器只排可视区那十几行，首帧开销同样低，而且没有中间态。 */
  function renderAchGrid(list) {
    els.achGrid.innerHTML = list.map(achCardHtml).join('');
    markLoadedImages();
    // 重绘后把多选条和勾选态同步回来（换排序/筛选都会重绘整表）
    paintSelection();
  }

  function renderStats() {
    var list = state.game.stats;
    els.statBody.innerHTML = list.map(statRowHtml).join('');
  }

  function markLoadedImages() {
    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (!img.classList.contains('is-loaded') && img.complete && img.naturalWidth > 0) {
        img.classList.add('is-loaded');
      }
    }
  }

  /* ---------------------------------------------------------------------------
     8. Toast
     --------------------------------------------------------------------------- */

  function toast(kind, title, text) {
    var k = (kind === 'success' || kind === 'error' || kind === 'warn') ? kind : 'info';
    var el = document.createElement('div');
    el.className = 'toast toast--' + k;
    el.innerHTML = [
      '<span class="toast__icon">' + (ICON[k] || ICON.info) + '</span>',
      '<div class="toast__text">',
      title ? '<div class="toast__title">' + esc(title) + '</div>' : '',
      text ? '<div class="toast__body">' + esc(text) + '</div>' : '',
      '</div>',
      '<button type="button" class="toast__close" aria-label="关闭提示">' + SVG_CLOSE + '</button>'
    ].join('');

    els.toasts.appendChild(el);
    while (els.toasts.children.length > 4) {
      els.toasts.removeChild(els.toasts.firstChild);
    }

    var timer = window.setTimeout(dismiss, 4600);

    function dismiss() {
      window.clearTimeout(timer);
      if (el.classList.contains('is-out')) return;
      el.classList.add('is-out');
      // 和 .toast.is-out 的 140ms 退场对齐，别提前把节点抽走（否则会看到闪一下）
      window.setTimeout(function () {
        if (el.parentElement) el.parentElement.removeChild(el);
      }, 160);
    }

    var closeBtn = el.querySelector('.toast__close');
    if (closeBtn) closeBtn.addEventListener('click', dismiss);
    el.addEventListener('mouseenter', function () { window.clearTimeout(timer); });
    el.addEventListener('mouseleave', function () {
      timer = window.setTimeout(dismiss, 1500);
    });
  }

  /* ---------------------------------------------------------------------------
     9. 模态框
     --------------------------------------------------------------------------- */

  function openModal(opts) {
    closeModal();
    cancelModalClose();
    var o = opts || {};
    var danger = o.danger !== false;
    var showCancel = o.showCancel !== false;
    var el = document.createElement('div');
    el.className = 'modal';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var parts = [];
    var body = [];
    body.push('<div class="modal__head">');
    body.push('<span class="modal__ico' + (danger ? ' modal__ico--danger' : ' modal__ico--info') + '">' +
      (danger ? ICON.warn : ICON.info) + '</span>');
    body.push('<h2 class="modal__title">' + esc(o.title || '提示') + '</h2>');
    body.push('</div>');
    if (o.text) body.push('<p class="modal__text">' + esc(o.text) + '</p>');
    if (o.checkboxLabel) {
      body.push('<label class="modal__check">' +
        '<input type="checkbox" id="samModalCheck" />' +
        '<span>' + esc(o.checkboxLabel) + '</span></label>');
    }
    parts.push('<div class="modal__body">' + body.join('') + '</div>');
    parts.push('<div class="modal__foot">');
    if (showCancel) {
      parts.push('<button type="button" class="btn btn--ghost" data-role="cancel">' +
        esc(o.cancelText || '取消') + '</button>');
    }
    parts.push('<button type="button" class="btn ' + (danger ? 'btn--danger' : 'btn--primary') +
      '" data-role="ok">' + esc(o.confirmText || '确认') + '</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    var prevFocus = focusReturnTarget();
    var okBtn = el.querySelector('[data-role="ok"]');
    var cancelBtn = el.querySelector('[data-role="cancel"]');

    function finish(confirmed) {
      var checkEl = el.querySelector('#samModalCheck');
      var checked = !!(checkEl && checkEl.checked);
      closeModal();
      if (confirmed && typeof o.onConfirm === 'function') o.onConfirm(checked);
    }

    if (okBtn) okBtn.addEventListener('click', function () { finish(true); });
    if (cancelBtn) cancelBtn.addEventListener('click', function () { finish(false); });

    els.modalRoot.innerHTML = '';
    els.modalRoot.appendChild(el);
    setHidden(els.modalRoot, false);
    modalState = { el: el, prevFocus: prevFocus };

    // 焦点给弹窗本身而不是「确认」按钮：程序化聚焦会画出焦点环，
    // 在破坏性操作的红色按钮上像一层发光描边。键盘用户 Tab 到按钮时仍有焦点环。
    focusDialog(el);
  }

  // 退场动画的收尾句柄：closeModal 里排一个 120ms 的定时器，
  // 期间又打开新弹窗时把它取消掉，否则新弹窗会被清空。
  var modalCloseTimer = 0;

  function cancelModalClose() {
    if (modalCloseTimer) {
      window.clearTimeout(modalCloseTimer);
      modalCloseTimer = 0;
    }
    els.modalRoot.classList.remove('is-closing');
  }

  function closeModal() {
    if (!modalState) {
      if (!els.modalRoot.hidden) {
        els.modalRoot.innerHTML = '';
        setHidden(els.modalRoot, true);
      }
      return;
    }
    var prev = modalState.prevFocus;
    if (modalState.tick) {
      window.clearInterval(modalState.tick);
      modalState.tick = null;
    }
    if (modalState.clock) {
      window.clearInterval(modalState.clock);
      modalState.clock = null;
    }
    modalState = null;
    // 先让节点播 120ms 退场（遮罩淡出 + 弹窗下沉），再把 DOM 清空。
    // 焦点立刻还给来源元素：它不属于弹窗，不需要等动画。
    els.modalRoot.classList.add('is-closing');
    modalCloseTimer = window.setTimeout(function () {
      modalCloseTimer = 0;
      els.modalRoot.classList.remove('is-closing');
      els.modalRoot.innerHTML = '';
      setHidden(els.modalRoot, true);
    }, 120);
    if (prev && typeof prev.focus === 'function') {
      try { prev.focus(); } catch (err) { /* 忽略 */ }
    }
  }

  /* ---------------------------------------------------------------------------
     10. 交互动作
     --------------------------------------------------------------------------- */

  function toggleAch(id) {
    var a = findAch(id);
    if (!a) return;
    var next = !desiredAch(a);
    if (next === !!a.achieved) delete state.pending.ach[a.id];
    else state.pending.ach[a.id] = next;

    if (!achMatches(a, next)) {
      renderGame();
      renderSaveButton();
      renderStatus();
      return;
    }
    updateAchCard(a, next);
    renderSideFacts();
    renderSaveButton();
    renderStatus();
  }

  function updateAchCard(a, on) {
    var cards = els.achGrid.children;
    var card = null;
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-id') === a.id) { card = cards[i]; break; }
    }
    if (!card) return;
    if (on) {
      card.classList.add('is-on');
      card.classList.remove('is-locked');
    } else {
      card.classList.remove('is-on');
      card.classList.add('is-locked');
    }
    card.setAttribute('aria-pressed', on ? 'true' : 'false');
    var icon = card.querySelector('.ach__icon');
    if (icon) icon.innerHTML = achIconHtml(a, on);
    var foot = card.querySelector('.ach__foot');
    if (foot) foot.innerHTML = achTagsHtml(a, on);
    var desc = card.querySelector('.ach__desc');
    if (desc) {
      var text = (a.hidden && !on) ? '隐藏成就：解锁前无法查看描述。' : (a.desc || '暂无描述');
      desc.textContent = text;
      desc.title = text;
    }
    window.requestAnimationFrame(markLoadedImages);
  }

  function clampStat(value, s) {
    var v = Number(value);
    if (!isFinite(v)) v = s.value;
    if (v < s.min) v = s.min;
    if (v > s.max) v = s.max;
    if (!s.isFloat) v = Math.round(v);
    else v = Math.round(v * 100) / 100;
    return v;
  }

  function commitStatInput(input, clamp) {
    if (!input || !input.classList || !input.classList.contains('stat-input')) return;
    var id = input.getAttribute('data-id');
    var s = findStat(id);
    if (!s || s.protect) return;
    var raw = input.value;
    if (raw === '' || raw === '-' || raw === '.') return;
    var v = Number(raw);
    if (!isFinite(v)) return;
    if (clamp) {
      v = clampStat(v, s);
      input.value = fmtNumber(v, s.isFloat);
    }
    if (v === s.value) delete state.pending.stats[id];
    else state.pending.stats[id] = v;
    var row = input.parentElement ? input.parentElement.parentElement : null;
    if (row && row.classList) row.classList.toggle('is-edited', own(state.pending.stats, id));
    renderSaveButton();
    renderSideFacts();
    renderStatus();
  }

  function onSave() {
    if (state.saving) return;
    var changes = collectChanges();
    var count = Object.keys(changes.achievements).length + Object.keys(changes.stats).length;
    if (count === 0) {
      toast('info', '没有需要保存的改动', '先勾选成就或修改统计数值吧。');
      return;
    }
    if (state.mock) {
      mockStore(changes);
      return;
    }
    state.saving = true;
    renderSaveButton();
    send('game/store', { achievements: changes.achievements, stats: changes.stats });
    window.clearTimeout(saveGuard);
    saveGuard = window.setTimeout(function () {
      if (!state.saving) return;
      state.saving = false;
      renderSaveButton();
      toast('warn', '主机响应超时', '保存请求已发出，但没有收到确认，请稍后点击「刷新数据」核对。');
    }, 12000);
  }

  function onBatch(kind) {
    if (state.game.loading) return;
    var list = state.game.achievements;
    var touched = 0;
    var blocked = 0;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      var base = !!a.achieved;
      var target;
      if (kind === 'unlockAll') target = true;
      else if (kind === 'lockAll') target = false;
      else target = !desiredAch(a);
      if (target === base) {
        delete state.pending.ach[a.id];
        continue;
      }
      if (a.protect) { blocked++; continue; }
      state.pending.ach[a.id] = target;
      touched++;
    }

    var done = kind === 'unlockAll' ? '已全选' : (kind === 'lockAll' ? '已全部锁定' : '已反选');
    var none = kind === 'unlockAll' ? '没有需要解锁的成就' : (kind === 'lockAll' ? '没有需要锁定的成就' : '没有可以反选的成就');
    if (touched === 0) {
      toast('info', none, blocked > 0 ? '剩余成就受 Steam 保护，无法修改。' : '所有成就已经是目标状态。');
    } else {
      toast('info', done + ' ' + touched + ' 个成就',
        '改动暂存于本地，点击「保存改动」后写入 Steam。' + (blocked > 0 ? '另有 ' + blocked + ' 个受保护成就已跳过。' : ''));
    }

    state.status.text = touched > 0
      ? '已在本地暂存 ' + dirtyCount() + ' 处改动，按 Ctrl+S 保存。'
      : '没有需要保存的改动。';
    state.status.busy = false;
    renderGame();
    renderSaveButton();
    renderStatus();
  }

  function onReset() {
    openModal({
      title: '重置所有统计？',
      text: '该操作会把本游戏的全部统计数值清零，且无法撤销。\n请确认你了解风险后再继续。',
      confirmText: '确认重置',
      cancelText: '取消',
      danger: true,
      checkboxLabel: '同时清除全部成就的解锁状态',
      onConfirm: function (checked) {
        if (state.mock) {
          mockReset(checked);
          return;
        }
        state.status.text = '已发送重置请求，等待主机处理…';
        state.status.busy = true;
        renderStatus();
        send('game/reset', { resetAchievements: !!checked });
        toast('info', '已发送重置请求', '主机处理完成后会自动刷新数据。');
      }
    });
  }

  /* ---------- 随机时间解锁 ---------- */

  // 解锁数量：全部剩余，以及剩余数的 1/4、2/4、3/4（只显示数字，不显示分数）
  function countOptions(available) {
    var out = [{ value: 0, label: '全部剩余' }];
    var fracs = [0.25, 0.5, 0.75];
    var seen = { 0: true };
    for (var i = 0; i < fracs.length; i++) {
      var n = Math.round(available * fracs[i]);
      if (n < 1) n = 1;
      if (n >= available) continue;
      if (seen[n]) continue;
      seen[n] = true;
      out.push({ value: n, label: n + ' 个' });
    }
    return out;
  }

  var RANDOM_GAPS = [
    { label: '快速 · 5–15 秒', min: 5, max: 15 },
    { label: '标准 · 15–45 秒', min: 15, max: 45 },
    { label: '缓慢 · 60–180 秒', min: 60, max: 180 },
    { label: '自定义', custom: true }
  ];

  // 自定义间隔按「天 / 小时 / 分钟 / 秒」四个输入框填写
  var GAP_PARTS = [
    { key: 'd', label: '天', unit: 86400, max: 7 },
    { key: 'h', label: '小时', unit: 3600, max: 23 },
    { key: 'm', label: '分', unit: 60, max: 59 },
    { key: 's', label: '秒', unit: 1, max: 59 }
  ];

  var GAP_MAX_SECONDS = 7 * 86400;

  // 把秒数拆成 天 / 小时 / 分 / 秒 四个输入框的初始值
  function gapPartIndex(seconds) {
    var s = Math.max(0, Math.round(seconds || 0));
    var out = [];
    for (var i = 0; i < GAP_PARTS.length; i++) {
      var p = GAP_PARTS[i];
      var v = Math.floor(s / p.unit);
      if (v > p.max) v = p.max;
      s -= v * p.unit;
      out.push(v);
    }
    return out;
  }

  function fmtGap(seconds) {
    var s = Math.max(0, Math.round(seconds || 0));
    if (s < 60) return s + ' 秒';
    if (s < 3600) {
      var m = Math.floor(s / 60);
      var rs = s % 60;
      return rs > 0 ? m + ' 分 ' + rs + ' 秒' : m + ' 分钟';
    }
    if (s < 86400) {
      var h = Math.floor(s / 3600);
      var rm = Math.floor((s % 3600) / 60);
      return rm > 0 ? h + ' 小时 ' + rm + ' 分' : h + ' 小时';
    }
    var d = Math.floor(s / 86400);
    var rh = Math.floor((s % 86400) / 3600);
    return rh > 0 ? d + ' 天 ' + rh + ' 小时' : d + ' 天';
  }

  var mockUnlockTimer = 0;

  function randomCandidates() {
    var out = [];
    var list = state.game.achievements;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.protect) continue;
      if (desiredAch(a)) continue;
      out.push(a);
    }
    return out;
  }

  function onRandomUnlock() {
    if (state.game.loading) return;
    if (state.game.unlock && state.game.unlock.active) {
      toast('info', '随机解锁正在进行', '请等待这一轮结束，或点进度条上的「停止」。');
      return;
    }
    var pool = randomCandidates();
    if (pool.length === 0) {
      toast('info', '没有可解锁的成就', '该游戏所有可修改的成就都已经解锁了。');
      return;
    }
    openUnlockModal(pool, false);
  }

  /* ---------- 「指定成就」选择区（随机解锁 / 定时解锁两个弹窗共用） ---------- */

  // 搜索框 + 全选/清空 + 可滚动勾选列表。picked 是 {id:true} 映射，由调用方持有，
  // 这样弹窗重绘（换模式、改时刻）时勾选不会丢。
  function achPickHtml(items, picked) {
    var h = [];
    h.push('<div class="sch-block">');
    h.push('<div class="sch-block__head">');
    h.push('<span class="opt-group__label">选择成就（<span data-role="achCount">0</span> / ' +
      items.length + '）</span>');
    h.push('<span class="sch-block__acts">');
    h.push('<button type="button" class="opt" data-role="achAll">全选</button>');
    h.push('<button type="button" class="opt" data-role="achNone">清空</button>');
    h.push('</span>');
    h.push('</div>');
    h.push('<label class="search sch-ach-search">');
    h.push('<svg class="search__icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" aria-hidden="true">' +
      '<circle cx="7" cy="7" r="4.4" /><path d="M10.4 10.4 14 14" /></svg>');
    h.push('<input class="search__input" type="text" data-role="achSearch" ' +
      'placeholder="搜索成就…" autocomplete="off" spellcheck="false" />');
    h.push('</label>');
    h.push('<div class="sch-achs" data-role="achs"></div>');
    h.push('</div>');
    return h.join('');
  }

  function achRowsHtml(items, picked, query) {
    var q = String(query || '').trim().toLowerCase();
    var out = [];
    var shown = 0;
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      if (!a || !a.id) continue;
      if (q) {
        var hay = (String(a.name) + ' ' + String(a.desc) + ' ' + String(a.id)).toLowerCase();
        if (hay.indexOf(q) < 0) continue;
      }
      shown++;
      out.push('<label class="sch-ach">');
      out.push('<input class="sch-ach__box" type="checkbox" data-id="' + esc(a.id) + '"' +
        (picked[a.id] ? ' checked' : '') + ' />');
      out.push('<span class="sch-ach__name" title="' + esc(a.name || a.id) + '">' +
        esc(a.name || a.id) + '</span>');
      out.push('<span class="sch-ach__meta">' + (isRare(a) ? '稀有 ' + fmtPct(a.rarity) : '') + '</span>');
      out.push('</label>');
    }
    if (shown === 0) out.push('<p class="gap-custom__hint">没有匹配的成就。</p>');
    return out.join('');
  }

  // 绑定选择区：返回 all/none/ids/count，供弹窗的 syncAll 与提交分支调用。
  // orderIds 是「手动排序」模式下用户排好的 id 数组；不传则按 items 原始顺序返回。
  function bindAchPick(el, items, picked, onChange, orderIds) {
    var box = el.querySelector('[data-role="achs"]');
    var search = el.querySelector('[data-role="achSearch"]');
    var countEl = el.querySelector('[data-role="achCount"]');
    var query = '';
    var order = orderIds || null;

    function ids() {
      var out = [];
      if (order && order.length) {
        // 手动顺序优先：先按排好的顺序输出仍然勾选着的，再补上漏排的（新勾的）。
        var seen = {};
        for (var k = 0; k < order.length; k++) {
          var oid = order[k];
          if (picked[oid] && !seen[oid]) { out.push(oid); seen[oid] = true; }
        }
        for (var i = 0; i < items.length; i++) {
          var a = items[i];
          if (a && picked[a.id] && !seen[a.id]) { out.push(a.id); seen[a.id] = true; }
        }
        return out;
      }
      for (var j = 0; j < items.length; j++) {
        if (items[j] && picked[items[j].id]) out.push(items[j].id);
      }
      return out;
    }

    function paintCount() {
      if (countEl) countEl.textContent = String(ids().length);
    }

    function paintRows() {
      if (box) box.innerHTML = achRowsHtml(items, picked, query);
    }

    function changed() {
      paintCount();
      if (onChange) onChange();
    }

    paintRows();
    paintCount();

    if (search) {
      search.addEventListener('input', function () {
        query = search.value;
        paintRows();
      });
    }

    if (box) {
      // 勾选不重绘整表：重绘会丢滚动位置，也会把焦点从 checkbox 上打掉
      box.addEventListener('change', function (e) {
        var cb = e.target;
        if (!cb || !cb.getAttribute) return;
        var id = cb.getAttribute('data-id');
        if (!id) return;
        if (cb.checked) picked[id] = true;
        else delete picked[id];
        changed();
      });
    }

    return {
      ids: ids,
      count: function () { return ids().length; },
      all: function () {
        for (var i = 0; i < items.length; i++) {
          if (items[i] && items[i].id) picked[items[i].id] = true;
        }
        paintRows();
        changed();
      },
      none: function () {
        for (var key in picked) {
          if (Object.prototype.hasOwnProperty.call(picked, key)) delete picked[key];
        }
        paintRows();
        changed();
      }
    };
  }

  /* ---------------------------------------------------------------------------
     统一的「解锁成就」弹窗

     以前这里是两个弹窗：「随机时间解锁」和「定时解锁」。两者除了开始时刻之外完全一样
     （都是按间隔逐个解锁、都能选范围/数量/顺序/间隔），维护两份几乎相同的 UI 只会让
     两边各自漂移（比如「解锁顺序」在指定成就模式下都被藏掉了，用户根本用不到）。
     现在合成一个：第一层选开始时刻（立刻 / 指定时刻），其余选项两种模式共用。
     --------------------------------------------------------------------------- */

  function openUnlockModal(pool, startScheduled, presetIds) {
    closeModal();
    var list = Array.isArray(pool) ? pool : [];
    var now = new Date();
    var preset = Array.isArray(presetIds) ? presetIds : null;
    // when: 0 = 立刻开始，1 = 指定时刻。带 presetIds 进来时直接落到「指定成就」模式。
    var sel = {
      when: startScheduled ? 1 : 0,
      count: 0, gap: 1, rare: 0, mode: preset ? 1 : 0, order: preset ? 3 : 0,
      hour: now.getHours(), minute: (now.getMinutes() + 5) % 60, second: 0
    };
    var picked = {};
    if (preset) {
      for (var pi0 = 0; pi0 < preset.length; pi0++) {
        if (preset[pi0]) picked[preset[pi0]] = true;
      }
    }
    var el = document.createElement('div');
    el.className = 'modal modal--wide';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var parts = [];
    var body = [];
    body.push('<div class="modal__head">');
    body.push('<span class="modal__ico modal__ico--info">' + ICON.info + '</span>');
    body.push('<h2 class="modal__title">自动解锁</h2>');
    body.push('</div>');
    body.push('<p class="modal__text">直接在这里逐个解锁，解锁时间会按下面的间隔分散开，' +
      '看起来像是正常玩出来的；也可以指定一个时刻让它自动开始。</p>');
    var rarityKnown = list.some(function (a) { return a && typeof a.rarity === 'number' && a.rarity >= 0; });

    // 说明只讲结果：解锁几个、大概要等多久、中途能不能停。
    // 具体数字交给 syncSummary()，按当前选择实时刷新。
    body.push('<p class="modal__text" data-role="summary"></p>');

    // 第一层：什么时候开始。以前这里是两个独立入口，其实只差这一个选择。
    body.push(optGroupHtml('when', '开始时刻',
      [{ label: '立刻开始' }, { label: '指定时刻' }], sel.when));
    body.push('<div class="sch-block" data-role="whenBox" hidden>');
    body.push(timeRowHtml(sel.hour, sel.minute, sel.second));
    body.push('<p class="gap-custom__hint" data-role="timeHint"></p>');
    body.push('</div>');

    body.push(optGroupHtml('mode', '解锁哪些成就',
      [{ label: '按数量随机' }, { label: '指定成就' }], 0));

    function groupHtml(key, label, items) {
      var h = ['<div class="opt-group" data-key="' + key + '">'];
      h.push('<span class="opt-group__label">' + esc(label) + '</span>');
      h.push('<div class="opt-row">');
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var extra = it && it.pct > 0 ? ' data-rare="' + it.pct + '"' : '';
        var dim = it && it.dim ? ' is-dim' : '';
        h.push('<button type="button" class="opt' + (i === sel[key] ? ' is-active' : '') + dim +
          '" data-value="' + i + '"' + extra + '>' + esc(it.label) + '</button>');
      }
      h.push('</div></div>');
      return h.join('');
    }

    // 稀有度档位：先选范围，再定数量，所以候选池跟着档位变化
    function poolFor(rareIdx) {
      var pct = (RARE_OPTIONS[rareIdx] || RARE_OPTIONS[0]).pct;
      if (!pct) return list;
      return list.filter(function (a) { return isRareAt(a, pct); });
    }

    // 稀有档位里一个候选都没有的，显示为不可选（0 个）
    function rareItems() {
      var out = [];
      for (var i = 0; i < RARE_OPTIONS.length; i++) {
        var o = RARE_OPTIONS[i];
        var n = poolFor(i).length;
        out.push({ label: o.label + (n > 0 ? '（' + n + '）' : '（0）'), pct: o.pct, dim: n === 0 });
      }
      return out;
    }

    // 数量档位跟着稀有范围走：换了范围，可解锁数就变了
    function activeCounts() {
      return countOptions(poolFor(sel.rare).length);
    }

    var counts = activeCounts();

    // 指定成就模式下只藏「范围 + 数量」，间隔选择两种模式都要用
    body.push('<div data-role="randomBox">');
    body.push(groupHtml('rare', '解锁范围', rareItems()));
    body.push(groupHtml('count', '解锁数量', counts));
    body.push('</div>');
    // 解锁顺序对两种模式都有效：指定成就时按所选顺序解开你勾选的那一批，
    // 所以它不能跟着 randomBox 一起藏掉（以前就是被藏了，指定成就时根本选不了顺序）。
    body.push(groupHtml('order', '解锁顺序', ORDER_OPTIONS));
    body.push(groupHtml('gap', '解锁间隔', RANDOM_GAPS));

    // 自定义间隔：最短 / 最长各填 天、小时、分、秒 四个数字
    function gapRowHtml(cap, rolePrefix, seconds) {
      var vs = gapPartIndex(seconds);
      var h = ['<div class="gap-custom__row">'];
      h.push('<span class="gap-custom__cap">' + cap + '</span>');
      for (var i = 0; i < GAP_PARTS.length; i++) {
        var p = GAP_PARTS[i];
        h.push('<label class="gap-custom__field">');
        h.push('<input class="gap-custom__num" type="number" min="0" max="' + p.max + '" step="1" value="' + vs[i] +
          '" data-role="' + rolePrefix + p.key + '" aria-label="' + cap + p.label + '" />');
        h.push('<span class="gap-custom__suffix">' + p.label + '</span>');
        h.push('</label>');
      }
      h.push('</div>');
      return h.join('');
    }

    body.push('<div class="gap-custom" data-role="customGap" hidden>');
    body.push(gapRowHtml('最短', 'gapMin', 30));
    body.push(gapRowHtml('最长', 'gapMax', 90));
    body.push('<p class="gap-custom__hint" data-role="gapHint"></p>');
    body.push('</div>');
    body.push('<div data-role="achBox" hidden>' + achPickHtml(list, picked) + '</div>');
    // 手动排序区：只有「指定成就 + 手动排序」时才出现，列出已勾选的成就并允许上下移动。
    body.push('<div class="sch-block" data-role="manualOrderBox" hidden>');
    body.push('<div class="sch-block__head">');
    body.push('<span class="opt-group__label">解锁顺序（按这里的先后依次解锁）</span>');
    body.push('</div>');
    body.push('<div class="sch-achs" data-role="manualOrderList"></div>');
    body.push('<p class="gap-custom__hint">用 ↑ ↓ 调整先后；列表为空说明还没勾选成就。</p>');
    body.push('</div>');

    parts.push('<div class="modal__body">' + body.join('') + '</div>');
    parts.push('<div class="modal__foot">');
    parts.push('<button type="button" class="btn btn--ghost" data-role="cancel">取消</button>');
    parts.push('<button type="button" class="btn btn--primary" data-role="ok">开始解锁</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    var prevFocus = focusReturnTarget();

    var customBox = el.querySelector('[data-role="customGap"]');
    var gapHint = el.querySelector('[data-role="gapHint"]');
    var summaryText = el.querySelector('[data-role="summary"]');
    var okBtn = el.querySelector('[data-role="ok"]');
    var randomBox = el.querySelector('[data-role="randomBox"]');
    var achBox = el.querySelector('[data-role="achBox"]');
    var whenBox = el.querySelector('[data-role="whenBox"]');
    var timeHint = el.querySelector('[data-role="timeHint"]');
    var hourInput = el.querySelector('[data-role="hour"]');
    var minuteInput = el.querySelector('[data-role="minute"]');
    var secondInput = el.querySelector('[data-role="second"]');
    var manualOrderBox = el.querySelector('[data-role="manualOrderBox"]');
    var manualOrderList = el.querySelector('[data-role="manualOrderList"]');
    // 手动排序用的顺序数组（存成就 id）。勾选/取消时会自动增删，↑↓ 调整先后。
    // 从多选条带进来的那一批直接沿用用户勾选的顺序。
    var orderIds = preset ? preset.slice() : [];
    var pick = bindAchPick(el, list, picked, function () { onPickChanged(); }, orderIds);
    var minInputs = [];
    var maxInputs = [];
    for (var pi = 0; pi < GAP_PARTS.length; pi++) {
      minInputs.push(el.querySelector('[data-role="gapMin' + GAP_PARTS[pi].key + '"]'));
      maxInputs.push(el.querySelector('[data-role="gapMax' + GAP_PARTS[pi].key + '"]'));
    }

    function achById(id) {
      for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
      return null;
    }

    // 勾选变化：把新勾的补进 orderIds、取消的移出，然后重画顺序列表。
    function onPickChanged() {
      var chosen = {};
      var cur = pick.ids();
      for (var i = 0; i < cur.length; i++) chosen[cur[i]] = true;
      // 去掉不再勾选的
      var next = [];
      for (var k = 0; k < orderIds.length; k++) {
        if (chosen[orderIds[k]]) next.push(orderIds[k]);
      }
      // 补上新勾的（追加到末尾，保持已有顺序不变）
      var seen = {};
      for (var m = 0; m < next.length; m++) seen[next[m]] = true;
      for (var j = 0; j < cur.length; j++) {
        if (!seen[cur[j]]) { next.push(cur[j]); seen[cur[j]] = true; }
      }
      orderIds.length = 0;
      for (var n = 0; n < next.length; n++) orderIds.push(next[n]);
      paintManualOrder();
      syncSummary();
    }

    function paintManualOrder() {
      if (!manualOrderList) return;
      var h = [];
      for (var i = 0; i < orderIds.length; i++) {
        var a = achById(orderIds[i]);
        var name = a ? (a.name || a.id) : orderIds[i];
        h.push('<div class="sch-ach sch-ach--order">');
        h.push('<span class="sch-ach__idx">' + (i + 1) + '</span>');
        h.push('<span class="sch-ach__name" title="' + esc(name) + '">' + esc(name) + '</span>');
        h.push('<span class="sch-ach__acts">');
        h.push('<button type="button" class="opt" data-role="ordUp" data-id="' + esc(orderIds[i]) + '"' +
          (i === 0 ? ' disabled' : '') + ' aria-label="上移">↑</button>');
        h.push('<button type="button" class="opt" data-role="ordDown" data-id="' + esc(orderIds[i]) + '"' +
          (i === orderIds.length - 1 ? ' disabled' : '') + ' aria-label="下移">↓</button>');
        h.push('</span>');
        h.push('</div>');
      }
      if (orderIds.length === 0) {
        h.push('<p class="gap-custom__hint">还没有勾选成就。</p>');
      }
      manualOrderList.innerHTML = h.join('');
    }

    function moveOrder(id, delta) {
      var idx = -1;
      for (var i = 0; i < orderIds.length; i++) if (orderIds[i] === id) { idx = i; break; }
      if (idx < 0) return;
      var to = idx + delta;
      if (to < 0 || to >= orderIds.length) return;
      var tmp = orderIds[idx];
      orderIds[idx] = orderIds[to];
      orderIds[to] = tmp;
      paintManualOrder();
      syncSummary();
    }

    // 带预选进来时，先把顺序列表画出来（否则用户切到手动排序会看到空列表）。
    if (preset) { onPickChanged(); }

    function readParts(inputs) {
      var total = 0;
      for (var i = 0; i < GAP_PARTS.length; i++) {
        var v = Number(inputs[i] && inputs[i].value);
        if (!isFinite(v) || v < 0) v = 0;
        v = Math.floor(Math.min(v, GAP_PARTS[i].max));
        total += v * GAP_PARTS[i].unit;
      }
      return total;
    }

    function readCustom() {
      var lo = readParts(minInputs);
      var hi = readParts(maxInputs);
      if (hi < lo) { var t = lo; lo = hi; hi = t; }
      lo = Math.max(1, Math.min(GAP_MAX_SECONDS, lo));
      hi = Math.max(lo, Math.min(GAP_MAX_SECONDS, hi));
      return { minGap: lo, maxGap: hi };
    }

    // 把当前选择换算成一次真实运行：解锁几个、间隔多少、整轮大概多久。
    // 主机的节奏是「第一个成就先等 delay 秒，之后每个间隔在 [minGap, maxGap] 里随机」，
    // 所以整轮耗时 = delay + (n - 1) × 间隔，不是 n × 间隔（旧文案按 n × 平均间隔算，多算了一档）。
    function planFor() {
      var avail = poolFor(sel.rare).length;
      var opts = activeCounts();
      var picked = opts[sel.count] || opts[0];
      var n = picked.value > 0 ? Math.min(picked.value, avail) : avail;
      var gap = RANDOM_GAPS[sel.gap] || RANDOM_GAPS[1];
      var custom = gap.custom ? readCustom() : null;
      var lo = custom ? custom.minGap : gap.min;
      var hi = custom ? custom.maxGap : gap.max;
      var delay = Math.min(5, lo);
      var totalLow = n > 0 ? delay + (n - 1) * lo : 0;
      var totalHigh = n > 0 ? delay + (n - 1) * hi : 0;
      return { avail: avail, n: n, lo: lo, hi: hi, delay: delay, totalLow: totalLow, totalHigh: totalHigh };
    }

    function durationText(plan) {
      if (plan.n <= 0) return '';
      if (plan.totalLow === plan.totalHigh) return fmtGap(plan.totalLow);
      return fmtGap(plan.totalLow) + ' – ' + fmtGap(plan.totalHigh);
    }

    // 弹窗里所有随选择变化的东西都走这里：顶部说明、自定义间隔提示、开始按钮文案。
    // 数量、范围、间隔、开始时刻任意一项改动都会重算，所以说明里的数字永远和实际执行一致。
    function targetDate() {
      var c = readClock(hourInput, minuteInput, secondInput);
      sel.hour = c.hour;
      sel.minute = c.minute;
      sel.second = c.second;
      return nextAt(c.hour, c.minute, c.second);
    }

    function syncSummary() {
      var plan = planFor();
      var gap = RANDOM_GAPS[sel.gap] || RANDOM_GAPS[1];
      var manual = sel.mode === 1;
      var scheduled = sel.when === 1;
      // 手动排序只在「指定成就 + 手动排序」时才有意义
      var manualOrder = manual && sel.order === 3;
      setHidden(customBox, !gap.custom);
      setHidden(randomBox, manual);
      setHidden(achBox, !manual);
      setHidden(whenBox, !scheduled);
      setHidden(manualOrderBox, !manualOrder);

      var target = scheduled ? targetDate() : null;
      if (timeHint && scheduled && target) {
        var near = target.getTime() - Date.now() < 60000
          ? '（时间很近，可能来不及预热 Steam，建议至少留 1 分钟）' : '';
        timeHint.textContent = dayLabel(target) + ' ' + clockShort(target) +
          ' 开始（' + countdownText(target) + '）' + near;
      }

      if (manual) {
        // 指定成就模式下候选数由勾选决定，耗时要按勾选数重算，
        // 否则会沿用「按数量随机」档位的 n，把预计耗时算成整个候选池的长度。
        plan.n = pick.count();
        plan.totalLow = plan.n > 0 ? plan.delay + (plan.n - 1) * plan.lo : 0;
        plan.totalHigh = plan.n > 0 ? plan.delay + (plan.n - 1) * plan.hi : 0;
      }

      if (gapHint && gap.custom) {
        gapHint.textContent = '每个成就之间随机等 ' + fmtGap(plan.lo) + ' – ' + fmtGap(plan.hi) + '。';
      }

      // 「指定时刻」时所有文案都要带上开始时间，否则用户看不出这是定时任务。
      var whenPrefix = scheduled && target
        ? '将在 ' + dayLabel(target) + ' ' + clockShort(target) + ' '
        : '';
      var tailNote = scheduled
        ? '到点前请保持本工具和 Steam 都开着；中途可以在标题栏的定时任务里取消，已经解锁的不会回退。'
        : '过程中可以随时点进度条上的「停止」，已经解锁的成就不会回退。';

      if (summaryText) {
        if (manual) {
          var ml = [];
          if (plan.n <= 0) {
            ml.push('在下面的列表里勾选要解锁的成就，每个成就之间仍会随机等一段时间，看起来才像正常玩出来的。');
          } else {
            ml.push(whenPrefix + '按顺序解锁你勾选的 ' + plan.n + ' 个成就' + orderText(sel.order) +
              '，每两个之间随机等 ' + fmtGap(plan.lo) +
              (plan.hi > plan.lo ? '到 ' + fmtGap(plan.hi) : '') +
              '，预计耗时 ' + durationText(plan) + '。');
          }
          ml.push(tailNote);
          summaryText.textContent = ml.join('\n');
        } else if (plan.avail <= 0) {
          summaryText.textContent = '当前范围里没有可解锁的成就。换一个更大的范围试试。';
        } else {
          var lines = [];
          lines.push(whenPrefix + '解锁 ' + plan.n + ' 个成就' + orderText(sel.order) +
            '，每两个之间随机等 ' + fmtGap(plan.lo) +
            (plan.hi > plan.lo ? '到 ' + fmtGap(plan.hi) : '') +
            '，预计耗时 ' + durationText(plan) + '。');
          if (rarityKnown) {
            var pct = (RARE_OPTIONS[sel.rare] || RARE_OPTIONS[0]).pct;
            if (pct > 0) {
              lines.push('候选里的 ' + plan.avail + ' 个成就都属于全服解锁率低于 ' + pct + '% 的稀有成就。');
            } else {
              var rareInPool = list.filter(isRare).length;
              if (rareInPool > 0) {
                lines.push('候选里有 ' + rareInPool + ' 个是全服解锁率低于 ' + RARE_PCT + '% 的稀有成就。');
              }
            }
          }
          lines.push(tailNote);
          summaryText.textContent = lines.join('\n');
        }
      }

      if (okBtn) {
        var count = plan.n > 0 ? '（' + plan.n + ' 个）' : '';
        okBtn.textContent = scheduled ? '排入定时' + count : '开始解锁' + (plan.n > 0 ? ' ' + plan.n + ' 个' : '');
        okBtn.disabled = manual && plan.n <= 0;
      }
    }

    if (customBox) {
      customBox.addEventListener('input', syncSummary);
      customBox.addEventListener('change', syncSummary);
    }
    // 时刻输入框改动要立刻刷新倒计时与「排入定时」文案
    var clockInputs = [hourInput, minuteInput, secondInput];
    for (var ci = 0; ci < clockInputs.length; ci++) {
      if (!clockInputs[ci]) continue;
      clockInputs[ci].addEventListener('input', syncSummary);
      clockInputs[ci].addEventListener('change', syncSummary);
    }

    el.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role]') : null;
      var role = hit ? hit.getAttribute('data-role') : '';
      // 成就选择区的全选/清空不是 .opt-group 里的选项，先拦掉
      if (role === 'achAll') { pick.all(); return; }
      if (role === 'achNone') { pick.none(); return; }
      if (role === 'ordUp') { moveOrder(hit.getAttribute('data-id'), -1); return; }
      if (role === 'ordDown') { moveOrder(hit.getAttribute('data-id'), 1); return; }

      var opt = e.target.closest ? e.target.closest('.opt') : null;
      if (opt) {
        var g = opt.closest('.opt-group');
        if (!g) return;
        var key = g.getAttribute('data-key');
        sel[key] = Number(opt.getAttribute('data-value')) || 0;
        var btns = g.querySelectorAll('.opt');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i] === opt) btns[i].classList.add('is-active');
          else btns[i].classList.remove('is-active');
        }
        if (key === 'rare') {
          // 换了解锁范围，数量档位要重算（原选择可能超出新的候选数）
          var box = el.querySelector('.opt-group[data-key="count"]');
          sel.count = 0;
          if (box) box.outerHTML = groupHtml('count', '解锁数量', activeCounts());
        }
        syncSummary();
        return;
      }
      if (role === 'cancel') {
        closeModal();
        return;
      }
      if (role === 'ok') {
        var scheduled = sel.when === 1;
        var ids = null;
        if (sel.mode === 1) {
          ids = pick.ids();
          if (ids.length === 0) {
            toast('info', '还没有选成就', '先在列表里勾选要解锁的成就。');
            return;
          }
        } else {
          var avail = poolFor(sel.rare).length;
          if (avail <= 0) {
            toast('info', '这个范围没有可解锁的成就',
              RARE_OPTIONS[sel.rare] && RARE_OPTIONS[sel.rare].pct > 0
                ? '换个更大的范围吧，当前范围里没有满足条件的成就。'
                : '该游戏所有可修改的成就都已经解锁了。');
            return;
          }
        }

        var g2 = RANDOM_GAPS[sel.gap] || RANDOM_GAPS[1];
        var lo2 = g2.custom ? readCustom().minGap : g2.min;
        var hi2 = g2.custom ? readCustom().maxGap : g2.max;
        var rarePct2 = (RARE_OPTIONS[sel.rare] || RARE_OPTIONS[0]).pct;
        var count2 = 0;
        if (sel.mode !== 1) {
          var opts2 = activeCounts();
          count2 = (opts2[sel.count] || opts2[0]).value;
        }

        if (scheduled) {
          // 定时：交给主机的调度器，到点由独立 worker 进程执行，本窗口可以关掉。
          var when = targetDate();
          if (when.getTime() - Date.now() < 5000) {
            toast('info', '时间太近', '请把开始时刻设在至少几秒之后，否则来不及预热 Steam。');
            return;
          }
          send('schedule/create', {
            appId: state.game.appId,
            gameName: state.game.name,
            at: Math.floor(when.getTime() / 1000),
            minGap: lo2,
            maxGap: hi2,
            count: count2,
            rareOnly: sel.mode !== 1 && rarePct2 > 0,
            rarePct: rarePct2 > 0 ? rarePct2 : RARE_PCT,
            order: sel.order,
            language: state.meta.language,
            achievements: ids || []
          });
          closeModal();
          return;
        }

        // 立刻：走原来的一键随机解锁通道
        startRandomUnlock({
          count: count2,
          minGap: lo2,
          maxGap: hi2,
          delay: Math.min(5, lo2),
          rareOnly: sel.mode !== 1 && rarePct2 > 0,
          rarePct: rarePct2 > 0 ? rarePct2 : RARE_PCT,
          order: sel.order,
          achievements: ids || []
        });
      }
    });

    els.modalRoot.innerHTML = '';
    els.modalRoot.appendChild(el);
    setHidden(els.modalRoot, false);
    modalState = { el: el, prevFocus: prevFocus };
    syncSummary();
    focusDialog(el);
  }

  function startRandomUnlock(cfg) {
    closeModal();
    if (state.mock) {
      mockRandomUnlock(cfg);
      return;
    }
    state.game.unlock = { active: true, done: 0, total: 0, next: cfg.delay, manual: !!(cfg.achievements && cfg.achievements.length) };
    state.status.text = (state.game.unlock.manual ? '指定解锁已开始' : '随机解锁已开始') + '，正在等待第一个成就…';
    state.status.busy = true;
    renderGame();
    renderStatus();
    var payload = {
      count: cfg.count,
      minGap: cfg.minGap,
      maxGap: cfg.maxGap,
      delay: cfg.delay,
      rareOnly: !!cfg.rareOnly,
      rarePct: cfg.rarePct || RARE_PCT,
      order: cfg.order || 0
    };
    if (cfg.achievements && cfg.achievements.length > 0) payload.achievements = cfg.achievements;
    send('game/unlockRandom', payload);
  }

  function onStopRandomUnlock() {
    if (!(state.game.unlock && state.game.unlock.active)) return;
    if (state.mock) {
      stopMockRandom();
      return;
    }
    send('game/unlockRandom/cancel');
  }

  function mockRandomUnlock(cfg) {
    var pool;
    if (cfg.achievements && cfg.achievements.length > 0) {
      pool = [];
      for (var mi = 0; mi < cfg.achievements.length; mi++) {
        var found = findAch(cfg.achievements[mi]);
        if (found) pool.push(found);
      }
    } else {
      pool = randomCandidates();
      if (cfg.order === 1 || cfg.order === 2) {
        // 演示模式也按稀有度排：order=1 常见先（解锁率高→低），order=2 稀有先。
        // 读不到全服解锁率的排最后，免得它们抢在最前面。
        var asc = cfg.order === 2;
        pool = pool.slice().sort(function (a, b) {
          var pa = (a && typeof a.rarity === 'number' && a.rarity >= 0) ? a.rarity : -1;
          var pb = (b && typeof b.rarity === 'number' && b.rarity >= 0) ? b.rarity : -1;
          var ka = pa >= 0;
          var kb = pb >= 0;
          if (ka !== kb) return ka ? -1 : 1;
          if (!ka) return 0;
          return asc ? pa - pb : pb - pa;
        });
      }
      if (cfg.count > 0 && cfg.count < pool.length) pool = pool.slice(0, cfg.count);
    }
    if (pool.length === 0) return;
    state.game.unlock = { active: true, done: 0, total: pool.length, next: 1 };
    var i = 0;
    state.status.text = '随机解锁已开始：共 ' + pool.length + ' 个成就（演示模式）。';
    state.status.busy = true;
    renderGame();
    renderStatus();

    function step() {
      if (!state.game.unlock || !state.game.unlock.active) return;
      if (i >= pool.length) {
        var done = i;
        state.game.unlock = { active: false, done: done, total: done, next: 0 };
        state.status.busy = false;
        state.status.text = '随机解锁完成：本次共解锁 ' + done + ' 个成就。';
        toast('success', '随机解锁完成', '演示模式下不写入 Steam；真实模式下每个成就都会带上各自的解锁时间。');
        renderGame();
        renderStatus();
        return;
      }
      var target = findAch(pool[i].id);
      if (target) {
        target.achieved = true;
        target.unlockTime = Math.floor(Date.now() / 1000);
      }
      i++;
      state.game.unlock.done = i;
      state.game.unlock.next = 1;
      state.status.text = '随机解锁进行中：' + i + ' / ' + pool.length + '（演示模式）';
      state.status.busy = true;
      renderGame();
      renderStatus();
      mockUnlockTimer = window.setTimeout(step, 700);
    }

    window.clearTimeout(mockUnlockTimer);
    mockUnlockTimer = window.setTimeout(step, 700);
  }

  function stopMockRandom() {
    window.clearTimeout(mockUnlockTimer);
    var u = state.game.unlock || { done: 0, total: 0 };
    state.game.unlock = { active: false, done: u.done, total: u.total, next: 0 };
    state.status.busy = false;
    state.status.text = '已停止随机解锁：本次共解锁 ' + u.done + ' 个成就。';
    toast('info', '已停止随机解锁', '本次共解锁 ' + u.done + ' / ' + u.total + ' 个成就（演示模式）。');
    renderGame();
    renderStatus();
  }

  function onReload() {
    if (state.mock) {
      state.picker.loading = true;
      state.picker.games = [];
      state.status.text = '正在重新扫描游戏库…';
      state.status.busy = true;
      render();
      window.setTimeout(function () {
        state.picker.games = buildMockGames();
        state.picker.total = state.picker.games.length;
        state.picker.loading = false;
        state.status.busy = false;
        state.status.text = '扫描完成，共找到 ' + state.picker.total + ' 个游戏';
        render();
        toast('success', '扫描完成', '演示模式下重新载入了 ' + state.picker.total + ' 个游戏。');
      }, 620);
      return;
    }
    state.status.text = '正在重新扫描游戏库…';
    state.status.busy = true;
    state.picker.loading = true;
    renderStatus();
    send('picker/reload');
  }

  function onRefreshGame() {
    if (state.mock) {
      if (state.game.appId) {
        var id = state.game.appId;
        toast('info', '演示模式', '正在重新生成《' + state.game.name + '》的演示数据。');
        mockOpenGame(id);
      }
      return;
    }
    state.status.text = '正在刷新成就与统计数据…';
    state.status.busy = true;
    state.game.loading = true;
    render();
    send('game/refresh');
  }

  /* ---------------------------------------------------------------------------
     10.5 定时解锁（指定某一分钟开始，到点自动执行）
     --------------------------------------------------------------------------- */

  // 解锁节奏：立刻（间隔 0，worker 连着写完）/ 按间隔（下面再选快慢）。
  // 单独一层是因为「这一秒全解锁」和「隔多久解锁一个」是两种意图，不是同一根滑杆的两端。
  var PACE_OPTIONS = [
    { label: '立刻全部解锁' },
    { label: '按间隔逐个解锁' }
  ];

  // 批量定时里每个游戏解锁多少个：游戏库阶段拿不到各游戏的候选数，只能给固定档位
  var SCHEDULE_BATCH_COUNTS = [
    { value: 0, label: '全部剩余' },
    { value: 5, label: '各 5 个' },
    { value: 10, label: '各 10 个' },
    { value: 20, label: '各 20 个' }
  ];

  function two(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function hhmm(hour, minute) {
    return two(hour) + ':' + two(minute);
  }

  function hhmmss(hour, minute, second) {
    return hhmm(hour, minute) + ':' + two(second);
  }

  // 时刻显示：秒为 0 时省略（22:22 比 22:22:00 顺眼），非 0 才带秒。
  function clockShort(date) {
    return date.getSeconds() === 0
      ? hhmm(date.getHours(), date.getMinutes())
      : hhmmss(date.getHours(), date.getMinutes(), date.getSeconds());
  }

  // 把「时 / 分 / 秒」换算成下一次出现的绝对时刻：今天已经过了（或只剩不到 3 秒）就顺延到明天。
  function nextAt(hour, minute, second) {
    var now = new Date();
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, second || 0, 0);
    if (d.getTime() <= now.getTime() + 3000) d = new Date(d.getTime() + 86400000);
    return d;
  }

  function dayLabel(date) {
    var now = new Date();
    var d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var d1 = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    var diff = Math.round((d1 - d0) / 86400000);
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    if (diff === 2) return '后天';
    return two(date.getMonth() + 1) + '-' + two(date.getDate());
  }

  function clockLabel(date) {
    return two(date.getMonth() + 1) + '-' + two(date.getDate()) + ' ' + clockShort(date);
  }

  function countdownText(date) {
    var diff = Math.floor((date.getTime() - Date.now()) / 1000);
    if (diff <= 0) return '即将开始';
    return '还有 ' + fmtGap(diff);
  }

  // 实时北京时间（毫秒）：北京没有夏令时，直接按 UTC+8 算，不依赖系统时区设置。
  function bjParts(ms) {
    var d = new Date((typeof ms === 'number' ? ms : Date.now()) + 28800000);
    return {
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
      ms: d.getUTCMilliseconds()
    };
  }

  function three(n) {
    return n < 10 ? '00' + n : (n < 100 ? '0' + n : String(n));
  }

  function bjClockMs(ms) {
    var t = bjParts(ms);
    return two(t.hour) + ':' + two(t.minute) + ':' + two(t.second) + '.' + three(t.ms);
  }

  // 任务列表的倒计时：精确到秒的 时:分:秒（「还有 15:26:03」）。毫秒交给右边的实时时钟，
  // 倒计时再带毫秒就太长了，一行放不下。
  function countdownPrecise(date) {
    var left = date.getTime() - Date.now();
    if (left <= 0) return '即将开始';
    var h = Math.floor(left / 3600000);
    var m = Math.floor((left % 3600000) / 60000);
    var s = Math.floor((left % 60000) / 1000);
    return '还有 ' + two(h) + ':' + two(m) + ':' + two(s);
  }

  // 选项组：定时解锁的几个弹窗共用（随机解锁那个弹窗有自己的闭包版本，不动它）
  function optGroupHtml(key, label, items, activeIdx) {
    var h = ['<div class="opt-group" data-key="' + key + '">'];
    h.push('<span class="opt-group__label">' + esc(label) + '</span>');
    h.push('<div class="opt-row">');
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      h.push('<button type="button" class="opt' + (i === activeIdx ? ' is-active' : '') +
        (it && it.dim ? ' is-dim' : '') + '" data-value="' + i + '">' + esc(it.label) + '</button>');
    }
    h.push('</div></div>');
    return h.join('');
  }

  function schedPool(list, rareIdx) {
    var pct = (RARE_OPTIONS[rareIdx] || RARE_OPTIONS[0]).pct;
    if (!pct) return list;
    return list.filter(function (a) { return isRareAt(a, pct); });
  }

  function schedRareItems(list) {
    var out = [];
    for (var i = 0; i < RARE_OPTIONS.length; i++) {
      var n = schedPool(list, i).length;
      out.push({ label: RARE_OPTIONS[i].label + '（' + n + '）', dim: n === 0 });
    }
    return out;
  }

  // 定时解锁的间隔档：沿用随机解锁的前三档（快速 / 标准 / 缓慢）。
  // 「立刻解锁」不在这里 —— 它跟「间隔多少秒」不是一回事，提到上面的「解锁节奏」层，
  // 选它时整个间隔组收起，少一组要读。
  function schedGaps() {
    return RANDOM_GAPS.slice(0, 3);
  }

  function isInstantGap(gap) {
    return !gap || (!gap.min && !gap.max);
  }

  // 间隔文案：立刻解锁不该说成「等 0 秒」。
  function gapText(gap) {
    if (isInstantGap(gap)) return '全部在同一秒立刻连续解锁';
    if (gap.min === gap.max) return '每隔 ' + fmtGap(gap.min) + ' 解锁一个';
    return '每两个之间随机等 ' + fmtGap(gap.min) + ' 到 ' + fmtGap(gap.max);
  }

  // 整轮耗时：0 秒的「立刻」档说「不到 1 秒」比「0 秒」自然。
  function spanText(low, high) {
    if (high <= 0) return '不到 1 秒';
    if (low === high) return fmtGap(low);
    return fmtGap(low) + ' – ' + fmtGap(high);
  }

  // 时刻快捷项：按「几分钟后」设相对时间。手算「现在几点 + 5 分钟」比直接点一下慢得多，
  // 而定时解锁最常见的意图就是「过几分钟」。按钮只带偏移量，具体钟点在点击时按当前时间算。
  var TIME_QUICKS = [
    { min: 1, label: '1 分钟后' },
    { min: 5, label: '5 分钟后' },
    { min: 30, label: '30 分钟后' },
    { min: 60, label: '1 小时后' }
  ];

  function timeQuickHtml() {
    var h = ['<div class="sch-time__quick">'];
    for (var i = 0; i < TIME_QUICKS.length; i++) {
      h.push('<button type="button" class="opt" data-role="quick" data-min="' + TIME_QUICKS[i].min + '">' +
        TIME_QUICKS[i].label + '</button>');
    }
    h.push('</div>');
    return h.join('');
  }

  // 时刻输入行：时 / 分 / 秒三个数字框（精确到某一秒）
  function timeRowHtml(hour, minute, second) {
    var h = ['<div class="sch-time">'];
    h.push('<span class="sch-time__cap">解锁时刻</span>');
    h.push('<label class="sch-time__field">');
    h.push('<input class="gap-custom__num" type="number" min="0" max="23" step="1" value="' + hour +
      '" data-role="hour" aria-label="解锁时刻的小时" />');
    h.push('<span class="gap-custom__suffix">时</span>');
    h.push('</label>');
    h.push('<label class="sch-time__field">');
    h.push('<input class="gap-custom__num" type="number" min="0" max="59" step="1" value="' + minute +
      '" data-role="minute" aria-label="解锁时刻的分钟" />');
    h.push('<span class="gap-custom__suffix">分</span>');
    h.push('</label>');
    h.push('<label class="sch-time__field">');
    h.push('<input class="gap-custom__num" type="number" min="0" max="59" step="1" value="' + (second || 0) +
      '" data-role="second" aria-label="解锁时刻的秒" />');
    h.push('<span class="gap-custom__suffix">秒</span>');
    h.push('</label>');
    h.push(timeQuickHtml());
    h.push('</div>');
    return h.join('');
  }

  // 「N 分钟后」：按当前时间加偏移，写回三个输入框。秒取整（定时按整秒触发），
  // 顺手把秒加 1 兜掉「点了按钮、等到 syncAll 时已经过了那一秒」的边界。
  function applyTimeQuick(btn, hourInput, minuteInput, secondInput) {
    var add = Number(btn.getAttribute('data-min'));
    if (!isFinite(add) || add <= 0) add = 5;
    var d = new Date(Date.now() + add * 60000 + 1000);
    if (hourInput) hourInput.value = String(d.getHours());
    if (minuteInput) minuteInput.value = String(d.getMinutes());
    if (secondInput) secondInput.value = String(d.getSeconds());
  }

  // 时刻输入的通用读数 + 收敛：输入框里允许随便打，算的时候夹到合法范围
  function readClock(hourInput, minuteInput, secondInput) {
    var h = Math.floor(Number(hourInput && hourInput.value));
    var m = Math.floor(Number(minuteInput && minuteInput.value));
    var s = Math.floor(Number(secondInput && secondInput.value));
    if (!isFinite(h)) h = 0;
    if (!isFinite(m)) m = 0;
    if (!isFinite(s)) s = 0;
    h = Math.max(0, Math.min(23, h));
    m = Math.max(0, Math.min(59, m));
    s = Math.max(0, Math.min(59, s));
    return { hour: h, minute: m, second: s };
  }

  /* ---------- 标题栏的定时任务入口 ---------- */

  function renderScheduleChip() {
    if (!els.scheduleChip) return;
    var jobs = state.schedule.jobs || [];
    if (jobs.length === 0) {
      setHidden(els.scheduleChip, true);
      return;
    }
    // 挑「下一个还没开始的任务」：正在跑的任务时刻已经过去了，拿它当标题会显示一个过期时间。
    var next = null;
    var running = 0;
    for (var i = 0; i < jobs.length; i++) {
      var job = jobs[i];
      var phase = jobPhase(job);
      if (phase === 'running' || phase === 'heating') running++;
      if (phase === 'waiting' && (next === null || (job.at || 0) < next.at)) next = job;
    }
    setHidden(els.scheduleChip, false);
    if (els.scheduleChipText) {
      if (next) {
        var d = new Date((next.at || 0) * 1000);
        els.scheduleChipText.textContent = jobs.length === 1
          ? dayLabel(d) + ' ' + clockShort(d)
          : jobs.length + ' 个定时 · ' + clockShort(d);
      } else {
        els.scheduleChipText.textContent = running > 0
          ? (jobs.length === 1 ? '解锁中' : jobs.length + ' 个定时 · 解锁中')
          : (jobs.length + ' 个定时');
      }
    }
    els.scheduleChip.title = next
      ? jobs.length + ' 个定时解锁任务，下一个 ' + clockLabel(new Date((next.at || 0) * 1000)) + ' 开始（点击查看）'
      : jobs.length + ' 个定时解锁任务（点击查看）';
  }

  function onScheduleList(ev) {
    state.schedule.jobs = Array.isArray(ev.jobs) ? ev.jobs : [];
    state.schedule.loaded = true;
    renderScheduleChip();
    renderStatus();
    if (modalState && modalState.kind === 'scheduleList') openScheduleListModal();
  }

  // started / done / missed 共用：从列表里更新或摘掉对应任务，然后刷新入口
  function onScheduleEvent(ev, kind) {
    var job = ev && ev.job ? ev.job : null;
    if (job && job.id) {
      var kept = [];
      var found = false;
      for (var i = 0; i < state.schedule.jobs.length; i++) {
        var it = state.schedule.jobs[i];
        if (it.id !== job.id) {
          kept.push(it);
          continue;
        }
        found = true;
        if (kind === 'started') kept.push(job);
      }
      if (kind === 'started' && !found) kept.push(job);
      state.schedule.jobs = kept;
    }
    renderScheduleChip();
    renderStatus();
    if (modalState && modalState.kind === 'scheduleList') openScheduleListModal();
  }

  // 批量弹窗按 appId 请求成就池，回包时交给弹窗闭包自己存（池子活在弹窗作用域里）
  function onSchedulePool(ev) {
    if (modalState && modalState.kind === 'scheduleBatch' && modalState.poolHandler) {
      modalState.poolHandler(ev);
    }
  }

  /* ---------- 任务列表弹窗 ---------- */

  // 任务当前处在哪个阶段：waiting（还没到预热时间）/ heating（已拉起解锁进程，正在连 Steam）/
  // running（已经开始写成就）/ overdue（到点了却没有进度，多半是解锁进程出了状况）。
  function jobPhase(job) {
    if (job.done || job.total) return 'running';
    var left = Math.floor(((job.at || 0) * 1000 - Date.now()) / 1000);
    if (left > 45) return 'waiting';
    if (left > 0) return 'heating';
    return 'overdue';
  }

  function jobMetaText(job) {
    var d = new Date((job.at || 0) * 1000);
    var bits = [dayLabel(d) + ' ' + clockShort(d)];
    var explicit = job.achievements && job.achievements.length ? job.achievements.length : 0;
    var phase = jobPhase(job);
    // 已经开始解锁（有进度）就不该再显示倒计时，否则会同时出现「解锁中 1 / 1 · 即将开始」。
    if (phase === 'running') {
      bits.push('解锁中 ' + (job.done || 0) + ' / ' + (job.total || 0));
    } else {
      if (explicit > 0) bits.push('指定 ' + explicit + ' 个');
      else {
        if (job.count > 0) bits.push('解锁 ' + job.count + ' 个');
        else bits.push('全部剩余');
        if (job.order === 1) bits.push('常见先');
        else if (job.order === 2) bits.push('稀有先');
      }
    }
    if (typeof job.minGap === 'number' && typeof job.maxGap === 'number') {
      bits.push((!job.minGap && !job.maxGap) ? '立刻解锁' : '间隔 ' + fmtGap(job.minGap) + '–' + fmtGap(job.maxGap));
    }
    if (phase === 'waiting') bits.push(countdownPrecise(d));
    else if (phase === 'heating') bits.push('准备中');
    // 倒计时后面接的是实时北京时间（毫秒），由 refreshScheduleClocks 每 50ms 单独刷新。
    else if (phase === 'overdue') bits.push('等待结果…');
    return bits.join(' · ');
  }

  // 已经开始的任务不能取消：worker 进程一旦拉起就会自己跑完，删掉任务文件也拦不住它解锁，
  // 反而会让结果没人收尾。所以在「准备中」阶段就把取消禁掉，并说明原因。
  function jobLocked(job) {
    var phase = jobPhase(job);
    return phase === 'running' || phase === 'heating';
  }

  // 一行任务：名字 + 实时 meta + 操作按钮。列表每秒重算一次 meta，倒计时/进度才不会僵住。
  function scheduleJobRowHtml(job) {
    var locked = jobLocked(job);
    var phase = jobPhase(job);
    var h = ['<div class="sch-job">'];
    h.push('<div class="sch-job__main">');
    h.push('<span class="sch-job__name">' + esc(job.gameName || ('App ' + job.appId)) + '</span>');
    // 第二行：任务信息 + 实时北京时间（精确到毫秒）。定时解锁是按秒触发的，
    // 有个跑毫秒的钟才好对表，所以钟就放在原来显示倒计时的位置。
    h.push('<span class="sch-job__meta">');
    h.push('<span data-meta="' + esc(job.id) + '">' + esc(jobMetaText(job)) + '</span>');
    h.push('<span class="sch-job__clock" data-clock="' + esc(job.id) +
      '" title="北京时间（UTC+8），实时">' + esc('北京时间 ' + bjClockMs()) + '</span>');
    h.push('</span>');
    h.push('</div>');
    if (phase === 'waiting') {
      h.push('<button type="button" class="btn btn--sm btn--ghost" data-role="run" data-id="' +
        esc(job.id) + '" title="不等原定时刻，现在就拉起解锁进程">立刻开始</button>');
    }
    // 已经启动/正在解锁时不给按钮，改写成一行说明。原来是用 disabled 表达，
    // 但 disabled 的按钮 Tab 根本走不到，键盘用户既点不动也读不到 title，
    // 只能看到一个「灰掉的取消」却不知道原因。
    if (locked) {
      h.push('<span class="sch-job__lock">' +
        esc(phase === 'heating' ? '已启动，无法取消' : '解锁中，无法取消') + '</span>');
    } else {
      h.push('<button type="button" class="btn btn--sm btn--ghost" data-role="drop" data-id="' +
        esc(job.id) + '">取消</button>');
    }
    h.push('</div>');
    return h.join('');
  }

  // 只刷新文本，不重建 DOM：重建会打断悬停/焦点，也会让按钮闪一下。
  // meta（倒计时 / 进度）每秒算一次就够；北京时间要显示毫秒，单独按 50ms 刷。
  function refreshScheduleListMeta() {
    if (!modalState || modalState.kind !== 'scheduleList') return;
    var nodes = modalState.el.querySelectorAll('[data-meta]');
    for (var i = 0; i < nodes.length; i++) {
      var id = nodes[i].getAttribute('data-meta');
      for (var j = 0; j < state.schedule.jobs.length; j++) {
        if (state.schedule.jobs[j].id === id) {
          var text = jobMetaText(state.schedule.jobs[j]);
          if (nodes[i].textContent !== text) nodes[i].textContent = text;
          break;
        }
      }
    }
  }

  function refreshScheduleClocks() {
    if (!modalState || modalState.kind !== 'scheduleList') return;
    var clocks = modalState.el.querySelectorAll('[data-clock]');
    if (clocks.length === 0) return;
    var text = '北京时间 ' + bjClockMs();
    for (var i = 0; i < clocks.length; i++) clocks[i].textContent = text;
  }

  function openScheduleListModal() {
    // 这个弹窗会因为任务状态变化被整个重建（started/done 事件、取消、立刻开始）。
    // 重建前记住焦点在哪个按钮上，重建后放回去，否则键盘用户每次都会掉到 body。
    var keep = null;
    if (modalState && modalState.kind === 'scheduleList' && modalState.el) {
      var act = document.activeElement;
      if (act && modalState.el.contains(act)) {
        var role = act.getAttribute('data-role');
        if (role) keep = { role: role, id: act.getAttribute('data-id') || '' };
      }
    }
    closeModal();
    var jobs = (state.schedule.jobs || []).slice();
    var el = document.createElement('div');
    el.className = 'modal modal--wide';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var parts = [];
    parts.push('<div class="modal__body">');
    parts.push('<div class="modal__head">');
    parts.push('<span class="modal__ico modal__ico--info">' + ICON.info + '</span>');
    parts.push('<h2 class="modal__title">定时解锁任务</h2>');
    parts.push('</div>');
    if (jobs.length === 0) {
      parts.push('<p class="modal__text">还没有定时任务。在游戏页点「定时解锁」，或在游戏库点「定时批量解锁」。</p>');
    } else {
      parts.push('<p class="modal__text">到点前请保持本工具和 Steam 都开着。任务在开始前 40 秒拉起解锁进程（先连好 Steam，再等到那一秒），之后可以在任务上取消。</p>');
      parts.push('<div class="sch-jobs" data-role="jobs">');
      for (var i = 0; i < jobs.length; i++) parts.push(scheduleJobRowHtml(jobs[i]));
      parts.push('</div>');
    }
    parts.push('</div>');
    parts.push('<div class="modal__foot">');
    parts.push('<button type="button" class="btn btn--primary" data-role="close">关闭</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    var prevFocus = focusReturnTarget();
    el.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role]') : null;
      var role = hit ? hit.getAttribute('data-role') : '';
      if (role === 'close') {
        closeModal();
        return;
      }
      if (role === 'run') {
        var runId = hit.getAttribute('data-id');
        if (!runId) return;
        if (state.mock) {
          for (var k = 0; k < state.schedule.jobs.length; k++) {
            if (state.schedule.jobs[k].id === runId) state.schedule.jobs[k].at = Math.floor(Date.now() / 1000);
          }
          renderScheduleChip();
          openScheduleListModal();
          toast('info', '已开始', '演示模式下不会真的解锁。');
          return;
        }
        send('schedule/run', { id: runId });
        return;
      }
      if (role === 'drop') {
        var id = hit.getAttribute('data-id');
        if (!id) return;
        if (state.mock) {
          var kept = [];
          for (var i = 0; i < state.schedule.jobs.length; i++) {
            if (state.schedule.jobs[i].id !== id) kept.push(state.schedule.jobs[i]);
          }
          state.schedule.jobs = kept;
          renderScheduleChip();
          renderStatus();
          openScheduleListModal();
          return;
        }
        send('schedule/cancel', { id: id });
      }
    });

    els.modalRoot.innerHTML = '';
    els.modalRoot.appendChild(el);
    setHidden(els.modalRoot, false);
    modalState = { el: el, prevFocus: prevFocus, kind: 'scheduleList', tick: 0, clock: 0 };
    // 250ms 刷新一次 meta：倒计时带秒，得跳得勤一点才像「实时」。
    modalState.tick = window.setInterval(refreshScheduleListMeta, 250);
    // 北京时间精确到毫秒，50ms 刷一次：再快屏幕上也是跳着走的，没必要。
    modalState.clock = window.setInterval(refreshScheduleClocks, 50);
    // 首次打开时焦点给弹窗本体（Tab 从第一行任务开始走）；被状态变化重建时
    // 把焦点还给原来那个按钮，键盘用户不会因为「任务刚好开始了」而失位。
    if (!keep) {
      focusDialog(el);
    } else {
      window.setTimeout(function () {
        var target = null;
        var sel = '[data-role="' + keep.role + '"]';
        if (keep.id) sel += '[data-id="' + keep.id.replace(/"/g, '\\"') + '"]';
        target = el.querySelector(sel);
        if (!target) target = el.querySelector('[data-role="close"]');
        if (target && target.focus) target.focus();
      }, 30);
    }
  }

  /* ---------- 提交 ---------- */

  function submitSchedule(job) {
    closeModal();
    if (state.mock) {
      job.id = 'mock-' + String(Date.now());
      state.schedule.jobs = state.schedule.jobs.concat([job]);
      renderScheduleChip();
      renderStatus();
      toast('success', '已排入定时解锁',
        '《' + job.gameName + '》将在 ' + clockLabel(new Date(job.at * 1000)) + ' 开始解锁。');
      return;
    }
    send('schedule/create', job);
  }

  /* ---------- 游戏库：批量定时 ---------- */

  // 游戏库工具栏的「定时批量解锁」：拿当前筛选出来的游戏列表去排定时。
  // 用 filteredGames() 而不是 state.picker.games，这样用户先按类型/搜索筛过之后，
  // 批量弹窗里就只出现他正在看的那些游戏。
  function onScheduleBatch() {
    var games = filteredGames();
    if (games.length === 0) {
      toast('info', '没有可定时的游戏',
        state.picker.query
          ? '当前筛选下没有游戏，换个类型或清空搜索后再试。'
          : '等游戏库扫描完成后再试。');
      return;
    }
    openScheduleBatchModal(games);
  }

  function openScheduleBatchModal(games) {
    closeModal();
    var sel = { gap: 0, count: 0, hour: 22, minute: 22, second: 0, mode: 0, order: 0, pace: 0 };
    var pickedGames = {};   // appId -> true
    var pickedAch = {};     // appId -> { achievementId: true }
    var pools = {};         // appId -> { loading: bool, cached: bool, list: [] }
    var activeId = 0;       // 指定成就模式下正在编辑哪个游戏
    var mountedFor = '';    // 已经挂载的成就列表标识，避免每次 syncAll 都重建（会丢搜索词）
    var currentPick = null; // 当前挂载的那份成就选择区（全选 / 清空要转给它）
    var el = document.createElement('div');
    el.className = 'modal modal--wide';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var body = [];
    body.push('<div class="modal__head">');
    body.push('<span class="modal__ico modal__ico--info">' + ICON.info + '</span>');
    body.push('<h2 class="modal__title">定时批量解锁</h2>');
    body.push('</div>');
    body.push('<p class="modal__text" data-role="summary"></p>');
    body.push('<div class="sch-block">');
    body.push(timeRowHtml(sel.hour, sel.minute, sel.second));
    body.push('<p class="gap-custom__hint" data-role="timeHint"></p>');
    body.push('</div>');

    body.push(optGroupHtml('pace', '解锁节奏', PACE_OPTIONS, 0));

    // 选游戏提到模式之前：批量定时第一件事就是「哪些游戏」，原来夹在模式和成就列表中间，
    // 指定成就模式下要来回滚两次才能确认自己选了什么。
    body.push('<div class="sch-block">');
    body.push('<div class="sch-block__head">');
    body.push('<span class="opt-group__label">选择游戏（<span data-role="picked">0</span> / ' + games.length + '）</span>');
    body.push('<span class="sch-block__acts">');
    body.push('<button type="button" class="opt" data-role="all">全选</button>');
    body.push('<button type="button" class="opt" data-role="none">清空</button>');
    body.push('</span>');
    body.push('</div>');
    body.push('<div class="sch-games" data-role="games">');
    for (var i = 0; i < games.length; i++) {
      var g = games[i];
      body.push('<label class="sch-game">');
      body.push('<input class="sch-game__box" type="checkbox" data-id="' + num(g.id, 0) + '" />');
      body.push('<span class="sch-game__name">' + esc(g.name || ('App ' + g.id)) + '</span>');
      body.push('<span class="sch-game__meta">' + esc(TYPE_LABEL[g.type] || '') + '</span>');
      body.push('</label>');
    }
    body.push('</div>');
    body.push('</div>');

    body.push(optGroupHtml('mode', '解锁哪些成就',
      [{ label: '按数量随机' }, { label: '指定成就' }], 0));

    body.push('<div data-role="randomBox">');
    body.push(optGroupHtml('count', '每个游戏解锁', SCHEDULE_BATCH_COUNTS, 0));
    body.push(optGroupHtml('order', '解锁顺序', ORDER_OPTIONS, 0));
    body.push('</div>');

    body.push('<div data-role="achBox" hidden>');
    body.push('<div class="sch-block">');
    body.push('<div class="sch-block__head">');
    body.push('<span class="opt-group__label">为每个游戏挑成就</span>');
    body.push('</div>');
    body.push('<div class="sch-chips" data-role="achGames"></div>');
    body.push('<div data-role="achHost"></div>');
    body.push('</div>');
    body.push('</div>');

    body.push('<div data-role="gapBox">' + optGroupHtml('gap', '解锁间隔', schedGaps(), 0) + '</div>');

    var parts = [];
    parts.push('<div class="modal__body">' + body.join('') + '</div>');
    parts.push('<div class="modal__foot">');
    parts.push('<button type="button" class="btn btn--ghost" data-role="cancel">取消</button>');
    parts.push('<button type="button" class="btn btn--primary" data-role="ok">排入定时</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    var prevFocus = focusReturnTarget();
    var summaryText = el.querySelector('[data-role="summary"]');
    var timeHint = el.querySelector('[data-role="timeHint"]');
    var hourInput = el.querySelector('[data-role="hour"]');
    var minuteInput = el.querySelector('[data-role="minute"]');
    var secondInput = el.querySelector('[data-role="second"]');
    var pickedEl = el.querySelector('[data-role="picked"]');
    var gamesBox = el.querySelector('[data-role="games"]');
    var randomBox = el.querySelector('[data-role="randomBox"]');
    var achBox = el.querySelector('[data-role="achBox"]');
    var gapBox = el.querySelector('[data-role="gapBox"]');
    var achGamesBox = el.querySelector('[data-role="achGames"]');
    var achHost = el.querySelector('[data-role="achHost"]');
    var okBtn = el.querySelector('[data-role="ok"]');

    function targetDate() {
      var c = readClock(hourInput, minuteInput, secondInput);
      sel.hour = c.hour;
      sel.minute = c.minute;
      sel.second = c.second;
      return nextAt(c.hour, c.minute, c.second);
    }

    function gameById(id) {
      for (var i = 0; i < games.length; i++) {
        if (num(games[i].id, 0) === id) return games[i];
      }
      return null;
    }

    function gameName(id) {
      var g = gameById(id);
      return (g && g.name) || ('App ' + id);
    }

    function pickedIdList() {
      var out = [];
      if (!gamesBox) return out;
      var boxes = gamesBox.querySelectorAll('.sch-game__box');
      for (var i = 0; i < boxes.length; i++) {
        if (!boxes[i].checked) continue;
        var id = Number(boxes[i].getAttribute('data-id'));
        if (isFinite(id) && id > 0) out.push(id);
      }
      return out;
    }

    function pickedAchIds(id) {
      var map = pickedAch[id];
      if (!map) return [];
      var pool = pools[id] && pools[id].list ? pools[id].list : [];
      var out = [];
      for (var i = 0; i < pool.length; i++) {
        if (map[pool[i].id]) out.push(pool[i].id);
      }
      return out;
    }

    // 游戏库窗口拿不到别的游戏的成就列表，只能让主机从本地缓存里读（不连 Steam，很快）。
    function ensurePool(id) {
      if (pools[id]) return;
      if (state.mock) {
        var payload = mockPayloadFor(id);
        var list = [];
        for (var i = 0; i < payload.achievements.length; i++) {
          var a = payload.achievements[i];
          if (a.achieved || a.protect) continue;
          list.push({ id: a.id, name: a.name, desc: a.desc || '', rarity: a.rarity });
        }
        pools[id] = { loading: false, cached: true, list: list };
        return;
      }
      pools[id] = { loading: true, cached: true, list: [] };
      send('schedule/pool', { appId: id });
    }

    // 主机回包：塞进池子，如果正停在这个游戏上就重画一次
    var poolHandler = function (ev) {
      var id = Number(ev.appId);
      if (!isFinite(id) || id <= 0) return;
      var list = [];
      var raw = ev.achievements;
      if (Array.isArray(raw)) {
        for (var i = 0; i < raw.length; i++) {
          var it = raw[i];
          if (!it || !it.id) continue;
          list.push({ id: String(it.id), name: it.name || String(it.id), desc: '', rarity: it.rarity });
        }
      }
      pools[id] = { loading: false, cached: !!ev.cached, list: list };
      mountedFor = '';
      syncAll();
    };

    function renderAchChips() {
      if (!achGamesBox) return;
      var ids = pickedIdList();
      if (ids.length === 0) {
        achGamesBox.innerHTML = '<p class="gap-custom__hint">先在上面勾选游戏，再为每个游戏挑成就。</p>';
        return;
      }
      var h = [];
      for (var i = 0; i < ids.length; i++) {
        var id = ids[i];
        var n = pickedAchIds(id).length;
        h.push('<button type="button" class="opt' + (id === activeId ? ' is-active' : '') +
          '" data-role="achGame" data-id="' + id + '">' + esc(gameName(id)) +
          (n > 0 ? '（' + n + '）' : '') + '</button>');
      }
      achGamesBox.innerHTML = h.join('');
    }

    function mountPick() {
      if (!achHost) return;
      currentPick = null;
      var id = activeId;
      var pool = pools[id];
      if (!id) {
        achHost.innerHTML = '<p class="gap-custom__hint">先在上面勾选游戏。</p>';
        return;
      }
      if (!pool || pool.loading) {
        // 读取中给个转圈：纯文字「正在读取…」和「读完了但一个都没有」长得一样，
        // 用户分不清该等还是该换游戏。
        achHost.innerHTML = '<p class="gap-custom__hint sch-loading">' +
          '<span class="spinner spinner--sm"></span>正在读取《' + esc(gameName(id)) + '》的成就…</p>';
        return;
      }
      if (!pool.cached) {
        achHost.innerHTML = '<p class="gap-custom__hint">还没有《' + esc(gameName(id)) +
          '》的本地缓存。先在游戏库里打开一次这个游戏，再回来挑成就。</p>';
        return;
      }
      if (pool.list.length === 0) {
        achHost.innerHTML = '<p class="gap-custom__hint">《' + esc(gameName(id)) +
          '》里没有可解锁的成就了。</p>';
        return;
      }
      if (!pickedAch[id]) pickedAch[id] = {};
      achHost.innerHTML = achPickHtml(pool.list, pickedAch[id]);
      currentPick = bindAchPick(achHost, pool.list, pickedAch[id], function () {
        renderAchChips();
        syncAll();
      });
    }

    function currentGap() {
      if (sel.pace === 0) return { min: 0, max: 0 };
      var gaps = schedGaps();
      return gaps[sel.gap] || gaps[0];
    }

    function syncAll() {
      var target = targetDate();
      var manual = sel.mode === 1;
      setHidden(randomBox, manual);
      setHidden(achBox, !manual);
      setHidden(gapBox, sel.pace === 0);
      var ids = pickedIdList();
      var gap = currentGap();
      var countOpt = SCHEDULE_BATCH_COUNTS[sel.count] || SCHEDULE_BATCH_COUNTS[0];
      var clock = clockShort(target);

      if (pickedEl) pickedEl.textContent = String(ids.length);
      if (timeHint) {
        var near = target.getTime() - Date.now() < 60000 ? '（时间很近，可能来不及预热 Steam，建议至少留 1 分钟）' : '';
        timeHint.textContent = dayLabel(target) + ' ' + clock + ' 开始（' + countdownText(target) + '）' + near;
      }

      if (manual) {
        // 勾上的游戏要立刻去取成就池；当前编辑的游戏被取消勾选就切到第一个
        for (var pi = 0; pi < ids.length; pi++) ensurePool(ids[pi]);
        if (ids.indexOf(activeId) < 0) activeId = ids.length > 0 ? ids[0] : 0;
        renderAchChips();
        var key = activeId + '|' + ((pools[activeId] && pools[activeId].list) ? pools[activeId].list.length : 0);
        if (key !== mountedFor) {
          mountedFor = key;
          mountPick();
        }
      }

      if (summaryText) {
        if (ids.length === 0) {
          summaryText.textContent = '先在下面选好游戏，再定一个开始时刻。到点后每个游戏都会单独拉起一个解锁进程，互不影响。';
        } else {
          var lines = [];
          var tail = isInstantGap(gap)
            ? '全部在同一秒立刻连续解锁。'
            : gapText(gap) + '。';
          if (manual) {
            var total = 0;
            for (var ai = 0; ai < ids.length; ai++) total += pickedAchIds(ids[ai]).length;
            lines.push('将在 ' + dayLabel(target) + ' ' + clock + ' 为 ' + ids.length + ' 个游戏解锁你指定的 ' +
              total + ' 个成就，' + tail);
            lines.push('每个游戏一个独立进程，各自按你勾选的顺序解锁。到点前请保持本工具和 Steam 都开着。');
          } else {
            lines.push('将在 ' + dayLabel(target) + ' ' + clock + ' 为 ' + ids.length + ' 个游戏开始解锁：每个游戏' +
              (countOpt.value > 0 ? '解锁 ' + countOpt.value + ' 个成就' : '解锁全部剩余成就') +
              orderText(sel.order) + '，' + tail);
            lines.push('到点前请保持本工具和 Steam 都开着；中途可以在标题栏的定时任务里逐个取消，已经解锁的不会回退。');
          }
          summaryText.textContent = lines.join('\n');
        }
      }
      if (okBtn) okBtn.textContent = ids.length > 0 ? '排入定时（' + ids.length + ' 个游戏）' : '排入定时';
    }

    if (hourInput) hourInput.addEventListener('input', syncAll);
    if (hourInput) hourInput.addEventListener('change', syncAll);
    if (minuteInput) minuteInput.addEventListener('input', syncAll);
    if (minuteInput) minuteInput.addEventListener('change', syncAll);
    if (secondInput) secondInput.addEventListener('input', syncAll);
    if (secondInput) secondInput.addEventListener('change', syncAll);
    if (gamesBox) gamesBox.addEventListener('change', syncAll);

    el.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role]') : null;
      var role = hit ? hit.getAttribute('data-role') : '';
      if (role === 'cancel') {
        closeModal();
        return;
      }
      if (role === 'achGame') {
        var pickId = Number(hit.getAttribute('data-id'));
        if (isFinite(pickId) && pickId > 0) {
          activeId = pickId;
          mountedFor = '';
          syncAll();
        }
        return;
      }
      if (role === 'achAll' || role === 'achNone') {
        if (currentPick) {
          if (role === 'achAll') currentPick.all();
          else currentPick.none();
        }
        return;
      }
      if (role === 'quick') {
        applyTimeQuick(hit, hourInput, minuteInput, secondInput);
        syncAll();
        return;
      }
      if (role === 'all' || role === 'none') {
        if (gamesBox) {
          var boxes = gamesBox.querySelectorAll('.sch-game__box');
          for (var i = 0; i < boxes.length; i++) boxes[i].checked = (role === 'all');
        }
        syncAll();
        return;
      }
      var opt = e.target.closest ? e.target.closest('.opt') : null;
      if (opt) {
        var g = opt.closest('.opt-group');
        if (!g) return;
        var key = g.getAttribute('data-key');
        sel[key] = Number(opt.getAttribute('data-value')) || 0;
        var btns = g.querySelectorAll('.opt');
        for (var bi = 0; bi < btns.length; bi++) {
          if (btns[bi] === opt) btns[bi].classList.add('is-active');
          else btns[bi].classList.remove('is-active');
        }
        syncAll();
        return;
      }
      if (role === 'ok') {
        var ids = pickedIdList();
        if (ids.length === 0) {
          toast('warn', '还没有选游戏', '先在列表里勾选至少一个游戏。');
          return;
        }
        var manual = sel.mode === 1;
        var target = targetDate();
        var gap = currentGap();
        var countOpt = SCHEDULE_BATCH_COUNTS[sel.count] || SCHEDULE_BATCH_COUNTS[0];
        var missing = [];
        if (manual) {
          for (var mi = 0; mi < ids.length; mi++) {
            if (pickedAchIds(ids[mi]).length === 0) missing.push(gameName(ids[mi]));
          }
          if (missing.length > 0) {
            toast('warn', '还有游戏没挑成就',
              '给「' + missing.slice(0, 3).join('」「') + '」' + (missing.length > 3 ? ' 等 ' + missing.length + ' 个游戏' : '') +
              '至少勾选一个成就，或者取消勾选它们。');
            return;
          }
        }
        var payload = {
          at: Math.floor(target.getTime() / 1000),
          minGap: gap.min,
          maxGap: gap.max,
          language: state.meta.language || 'english',
          order: manual ? 0 : sel.order,
          games: []
        };
        for (var gi = 0; gi < ids.length; gi++) {
          var gid = ids[gi];
          var one = {
            appId: gid,
            gameName: gameName(gid),
            count: 0,
            rareOnly: false,
            rarePct: RARE_PCT
          };
          if (manual) {
            one.achievements = pickedAchIds(gid);
          } else {
            one.count = countOpt.value;
          }
          payload.games.push(one);
        }
        closeModal();
        if (state.mock) {
          var at = payload.at;
          for (var si = 0; si < payload.games.length; si++) {
            var mg = payload.games[si];
            state.schedule.jobs = state.schedule.jobs.concat([{
              id: 'mock-' + String(Date.now()) + '-' + String(si),
              appId: mg.appId,
              gameName: mg.gameName,
              at: at,
              count: mg.count,
              minGap: payload.minGap,
              maxGap: payload.maxGap,
              order: payload.order,
              achievements: mg.achievements || null
            }]);
          }
          renderScheduleChip();
          renderStatus();
          toast('success', '已排入定时解锁',
            payload.games.length + ' 个游戏将在 ' + clockLabel(new Date(at * 1000)) + ' 开始解锁。');
          return;
        }
        send('schedule/createBatch', payload);
      }
    });

    els.modalRoot.innerHTML = '';
    els.modalRoot.appendChild(el);
    setHidden(els.modalRoot, false);
    modalState = { el: el, prevFocus: prevFocus, kind: 'scheduleBatch', poolHandler: poolHandler };
    syncAll();
    focusDialog(el);
  }

  /* ---------------------------------------------------------------------------
     11. Mock 数据（离线预览用）
     --------------------------------------------------------------------------- */

  var MOCK_GAMES = [
    { id: 1091500, name: '赛博朋克 2077', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1091500/header.jpg' },
    { id: 1245620, name: '艾尔登法环', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1245620/header.jpg' },
    { id: 292030, name: 'The Witcher 3: Wild Hunt', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/292030/header.jpg' },
    { id: 730, name: 'Counter-Strike 2', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg' },
    { id: 570, name: 'Dota 2', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/570/header.jpg' },
    { id: 413150, name: '星露谷物语', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/413150/header.jpg' },
    { id: 1145360, name: 'Hades', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/header.jpg' },
    { id: 367520, name: 'Hollow Knight', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/367520/header.jpg' },
    { id: 814380, name: '只狼：影逝二度', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/814380/header.jpg' },
    { id: 1174180, name: 'Red Dead Redemption 2', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1174180/header.jpg' },
    { id: 620, name: 'Portal 2', type: 'normal', capsule: null },
    { id: 892970, name: 'Valheim', type: 'normal', capsule: 'https://cdn.cloudflare.steamstatic.com/steam/apps/892970/header.jpg' },
    { id: 105600, name: 'Terraria', type: 'normal', capsule: null },
    { id: 480, name: 'Spacewar 演示客户端', type: 'demo', capsule: null },
    { id: 900001, name: 'Black Mesa: 民间重制版', type: 'mod', capsule: null },
    { id: 900002, name: 'Third Age: 全面战争模组', type: 'mod', capsule: null },
    { id: 228980, name: 'Steamworks 公共测试程序', type: 'junk', capsule: null }
  ];

  var ACH_POOL = [
    { name: '初次启程', desc: '完成新手教程并踏上旅途。' },
    { name: '初露锋芒', desc: '完成你的第一个任务。' },
    { name: '万事开头难', desc: '第一次成功击败精英敌人。' },
    { name: '老练的旅人', desc: '累计游玩满 10 小时。' },
    { name: '收集癖', desc: '收集全部稀有等级的素材。' },
    { name: '完美主义者', desc: '在单次游玩中达成全部次要目标。' },
    { name: '速通达人', desc: '在 2 小时以内完成主线剧情。' },
    { name: '无伤通关', desc: '全程不受任何伤害完成一个章节。' },
    { name: '一击必杀', desc: '用单次攻击击败一名首领。' },
    { name: '百人斩', desc: '累计击败 100 名敌人。' },
    { name: '千锤百炼', desc: '把任意装备强化至满级。' },
    { name: '富可敌国', desc: '持有金币一度超过 100 万。' },
    { name: 'Speedrunner', desc: 'Finish the campaign in under 90 minutes.' },
    { name: 'Completionist', desc: 'Unlock every other achievement in the game.' },
    { name: 'Untouchable', desc: 'Win a match without taking any damage.' },
    { name: 'First Blood', desc: 'Score the first kill of a competitive match.' },
    { name: 'Master Craftsman', desc: 'Craft every item from the artisan recipe book.' },
    { name: 'Explorer', desc: 'Discover every region on the world map.' },
    { name: '探索者', desc: '发现地图上所有未标记的隐藏区域。' },
    { name: '全图鉴完成', desc: '把图鉴中的每一种生物都记录一次。' },
    { name: '隐藏结局', desc: '在不被任何人察觉的情况下完成终章。' },
    { name: '真·结局', desc: '解锁全部剧情分支并看到真正的终幕。' },
    { name: '团队协作', desc: '与三名队友共同完成一次团队挑战。' },
    { name: '孤狼', desc: '独自一人完成四人难度的副本。' },
    { name: '和平主义者', desc: '全程不击杀任何敌人完成一个章节。' },
    { name: '以彼之道', desc: '用反弹的方式击败一名远程敌人。' },
    { name: '万事通', desc: '把全部技能树都点上至少一点。' },
    { name: '夜间行动', desc: '在夜间时段完成十个委托任务。' },
    { name: '黎明之前', desc: '在游戏内一天之内完成主线第一章。' },
    { name: '深海恐惧', desc: '下潜到 200 米以下的深渊并安全返回。' },
    { name: '高塔攀登者', desc: '登上世界最高处的瞭望塔。' },
    { name: '徽章收藏家', desc: '收集全部 24 枚活动徽章。' },
    { name: '装备全满', desc: '同时装备三件传说级物品。' },
    { name: '满级', desc: '将角色等级提升到上限。' },
    { name: '第一次死亡', desc: '嗯……每个人都会经历一次。' },
    { name: '死亡一百次', desc: '累计死亡 100 次，依然没有放弃。' },
    { name: '一命通关', desc: '在最高难度下不死亡完成主线。' },
    { name: '幸运一击', desc: '以 1% 的暴击概率完成致命一击。' },
    { name: '神之手', desc: '连续 50 次攻击不落空。' },
    { name: '传说级装备', desc: '获得任意一件传说品质的武器。' },
    { name: '商店大亨', desc: '在商店中累计消费超过 50 万金币。' },
    { name: '谈判专家', desc: '通过对话说服十名敌对 NPC。' },
    { name: '一诺千金', desc: '完成全部支线委托，一个都不要落下。' },
    { name: '声名远播', desc: '让你的名声达到最高等级。' },
    { name: 'Nemesis', desc: 'Defeat your rival in single combat.' },
    { name: 'Speed Demon', desc: 'Reach top speed on every track.' },
    { name: 'Iron Will', desc: 'Survive 30 waves without leaving the arena.' },
    { name: 'Legend of the Fall', desc: 'Complete the legendary difficulty campaign.' }
  ];

  var STAT_POOL = [
    { name: '游戏时长（小时）', isFloat: true, min: 0, max: 99999, incrementOnly: false, protect: false },
    { name: '总击杀数', isFloat: false, min: 0, max: 999999, incrementOnly: true, protect: false },
    { name: '死亡次数', isFloat: false, min: 0, max: 99999, incrementOnly: true, protect: false },
    { name: '完成任务数', isFloat: false, min: 0, max: 9999, incrementOnly: false, protect: false },
    { name: '累计收集物品', isFloat: false, min: 0, max: 99999, incrementOnly: true, protect: false },
    { name: '最高连击', isFloat: false, min: 0, max: 9999, incrementOnly: true, protect: false },
    { name: '累计造成伤害', isFloat: false, min: 0, max: 999999999, incrementOnly: true, protect: false },
    { name: '移动距离（公里）', isFloat: true, min: 0, max: 999999, incrementOnly: true, protect: false },
    { name: '建造数量', isFloat: false, min: 0, max: 999999, incrementOnly: false, protect: false },
    { name: '金币余额', isFloat: false, min: 0, max: 99999999, incrementOnly: false, protect: false },
    { name: '排名分数', isFloat: false, min: 0, max: 9999999, incrementOnly: false, protect: true },
    { name: '胜场', isFloat: false, min: 0, max: 99999, incrementOnly: true, protect: false },
    { name: '败场', isFloat: false, min: 0, max: 99999, incrementOnly: true, protect: false },
    { name: '通关次数', isFloat: false, min: 0, max: 999, incrementOnly: true, protect: false },
    { name: '技能使用次数', isFloat: false, min: 0, max: 999999, incrementOnly: true, protect: false },
    { name: '成就点数', isFloat: false, min: 0, max: 10000, incrementOnly: true, protect: true },
    { name: '已探索区域', isFloat: false, min: 0, max: 500, incrementOnly: false, protect: false },
    { name: '交易次数', isFloat: false, min: 0, max: 99999, incrementOnly: false, protect: true }
  ];

  var mockCache = {};

  function buildMockGames() {
    return MOCK_GAMES.map(function (g) {
      return { id: g.id, name: g.name, type: g.type, capsule: g.capsule };
    });
  }

  function capsuleForAppId(appId) {
    var list = state.picker.games;
    var key = Number(appId);
    for (var i = 0; i < list.length; i++) {
      if (Number(list[i].id) === key) return list[i].capsule;
    }
    return null;
  }

  function mockPayloadFor(appId) {
    var id = Number(appId);
    if (mockCache[id]) return mockCache[id];
    var rng = makeRng(hash32('sam-' + id) || 7);
    var nameMap = {};
    var i;
    for (i = 0; i < MOCK_GAMES.length; i++) nameMap[MOCK_GAMES[i].id] = MOCK_GAMES[i].name;

    var achCount = 40 + Math.floor(rng() * 9);
    var achievements = [];
    var used = {};
    for (i = 0; i < achCount; i++) {
      var pick = Math.floor(rng() * ACH_POOL.length);
      var guard = 0;
      while (used[pick] && guard < 200) { pick = (pick + 1) % ACH_POOL.length; guard++; }
      used[pick] = true;
      var src = ACH_POOL[pick];
      var achieved = rng() < 0.42;
      var base = (id * 13 + i * 977) % 100000;
      achievements.push({
        id: 'ACH_' + String(base).padStart(5, '0') + '_' + i,
        name: src.name,
        desc: src.desc,
        icon: null,
        iconLocked: null,
        achieved: achieved,
        unlockTime: achieved ? Math.floor(Date.now() / 1000) - Math.floor(rng() * 30000000) : null,
        hidden: rng() < 0.08,
        protect: rng() < 0.06,
        // 演示数据：约三分之一落到稀有区间，方便验证「稀有」筛选与「仅解锁稀有成就」
        rarity: (function () {
          var roll = rng();
          if (roll < 0.06) return Math.round(rng() * 90) / 100 + 0.05;
          if (roll < 0.18) return Math.round((1 + rng() * 4) * 10) / 10;
          if (roll < 0.34) return Math.round((5 + rng() * 5) * 10) / 10;
          return Math.round((10 + rng() * 60) * 10) / 10;
        })()
      });
    }

    var statCount = 15 + Math.floor(rng() * 4);
    var stats = [];
    var usedStat = {};
    for (i = 0; i < statCount; i++) {
      var sp = i % STAT_POOL.length;
      var g2 = 0;
      while (usedStat[sp] && g2 < 60) { sp = (sp + 1) % STAT_POOL.length; g2++; }
      usedStat[sp] = true;
      var s = STAT_POOL[sp];
      var raw = s.min + (s.max - s.min) * rng();
      var value = s.isFloat ? Math.round(raw * 100) / 100 : Math.round(raw);
      stats.push({
        id: 'STAT_' + String((id + sp * 31) % 100000).padStart(5, '0'),
        name: s.name,
        value: value,
        isFloat: s.isFloat,
        min: s.min,
        max: s.max,
        incrementOnly: s.incrementOnly,
        protect: s.protect
      });
    }

    var payload = {
      appId: id,
      name: nameMap[id] || '未知游戏',
      achievements: achievements,
      stats: stats,
      summary: {
        total: achievements.length,
        unlocked: achievements.filter(function (a) { return a.achieved; }).length
      }
    };
    mockCache[id] = payload;
    return payload;
  }

  function mockOpenGame(appId) {
    var payload = mockPayloadFor(appId);
    state.game.capsule = capsuleForAppId(appId);
    state.game.loading = false;
    onGame({
      ev: 'game',
      appId: payload.appId,
      name: payload.name,
      achievements: payload.achievements,
      stats: payload.stats,
      summary: payload.summary
    });
  }

  function mockPersist(payload) {
    mockCache[payload.appId] = payload;
  }

  function mockStore(changes) {
    var g = state.game;
    var i;
    for (i = 0; i < g.achievements.length; i++) {
      var a = g.achievements[i];
      if (own(changes.achievements, a.id)) {
        a.achieved = !!changes.achievements[a.id];
        a.unlockTime = a.achieved ? Math.floor(Date.now() / 1000) : null;
      }
    }
    for (i = 0; i < g.stats.length; i++) {
      var s = g.stats[i];
      if (own(changes.stats, s.id)) s.value = Number(changes.stats[s.id]);
    }
    state.saving = true;
    renderSaveButton();
    window.setTimeout(function () {
      var payload = mockPayloadFor(g.appId);
      payload.achievements = g.achievements.map(function (x) { return x; });
      payload.stats = g.stats.map(function (x) { return x; });
      payload.summary = {
        total: g.achievements.length,
        unlocked: g.achievements.filter(function (x) { return x.achieved; }).length
      };
      mockPersist(payload);
      onStored({
        ev: 'stored',
        achievements: Object.keys(changes.achievements).length,
        stats: Object.keys(changes.stats).length
      });
      mockOpenGame(g.appId);
    }, 520);
  }

  function mockBatch(kind) {
    var list = state.game.achievements;
    var i;
    for (i = 0; i < list.length; i++) {
      if (kind === 'unlockAll') {
        list[i].achieved = true;
        list[i].unlockTime = list[i].unlockTime || Math.floor(Date.now() / 1000);
      } else if (kind === 'lockAll') {
        list[i].achieved = false;
        list[i].unlockTime = null;
      } else {
        list[i].achieved = !list[i].achieved;
        list[i].unlockTime = list[i].achieved
          ? (list[i].unlockTime || Math.floor(Date.now() / 1000))
          : null;
      }
    }
    var label = kind === 'unlockAll' ? '已全部解锁' : (kind === 'lockAll' ? '已全部锁定' : '已反选全部成就');
    toast('success', label, '演示模式下立即生效，未写入 Steam。');
    mockOpenGame(state.game.appId);
  }

  function mockReset(clearAchievements) {
    var g = state.game;
    var i;
    for (i = 0; i < g.stats.length; i++) {
      if (!g.stats[i].protect) g.stats[i].value = g.stats[i].min;
    }
    if (clearAchievements) {
      for (i = 0; i < g.achievements.length; i++) {
        g.achievements[i].achieved = false;
        g.achievements[i].unlockTime = null;
      }
    }
    var payload = mockPayloadFor(g.appId);
    payload.achievements = g.achievements;
    payload.stats = g.stats;
    payload.summary = {
      total: g.achievements.length,
      unlocked: g.achievements.filter(function (x) { return x.achieved; }).length
    };
    mockPersist(payload);
    toast('success', '重置完成', clearAchievements ? '统计与成就状态已清零（演示）。' : '统计数值已清零（演示）。');
    mockOpenGame(g.appId);
  }

  function enterMock() {
    if (state.mock) {
      render();
      return;
    }
    state.mock = true;
    state.booted = true;
    state.mode = 'picker';
    state.meta = { appId: 0, gameName: '', steamId: '76561198000000000', userName: '演示账号', language: 'zh-CN' };
    state.picker.games = buildMockGames();
    state.picker.total = state.picker.games.length;
    state.picker.loading = false;
    state.status.text = '演示模式：未检测到主机，正在使用内置数据';
    state.status.busy = false;
    render();
    toast('info', '已进入演示模式', '未检测到 C# 主机，界面使用内置假数据渲染。');
  }

  /* ---------------------------------------------------------------------------
     12. 事件绑定
     --------------------------------------------------------------------------- */

  function cacheEls() {
    els.brandSub = document.getElementById('brandSub');
    els.brandMark = document.querySelector('.brand__mark');
    els.mockChip = document.getElementById('mockChip');
    els.userChip = document.getElementById('userChip');
    els.scheduleChip = document.getElementById('scheduleChip');
    els.btnSettings = document.getElementById('btnSettings');
    els.scheduleChipText = document.getElementById('scheduleChipText');
    els.btnMin = document.getElementById('btnMin');
    els.btnMax = document.getElementById('btnMax');
    els.btnClose = document.getElementById('btnClose');
    els.toolbar = document.querySelector('.toolbar');
    els.tbPicker = document.getElementById('tbPicker');
    els.tbGame = document.getElementById('tbGame');
    els.pickerSearch = document.getElementById('pickerSearch');
    els.pickerSearchClear = document.getElementById('pickerSearchClear');
    els.pickerTypeSeg = document.getElementById('pickerTypeSeg');
    els.btnOpenId = document.getElementById('btnOpenId');
    els.btnScheduleAll = document.getElementById('btnScheduleAll');
    els.btnReload = document.getElementById('btnReload');
    els.gameTabs = document.getElementById('gameTabs');
    els.achSearchWrap = document.getElementById('achSearchWrap');
    els.achSearch = document.getElementById('achSearch');
    els.achSearchClear = document.getElementById('achSearchClear');
    els.achFilterSeg = document.getElementById('achFilterSeg');
    els.achSortSeg = document.getElementById('achSortSeg');
    els.achActions = document.getElementById('achActions');
    els.btnSave = document.getElementById('btnSave');
    els.saveSpinner = document.getElementById('saveSpinner');
    els.saveLabel = document.getElementById('saveLabel');
    els.saveBadge = document.getElementById('saveBadge');
    els.viewPicker = document.getElementById('viewPicker');
    els.viewGame = document.getElementById('viewGame');
    els.gameGrid = document.getElementById('gameGrid');
    els.pickerSkeleton = document.getElementById('pickerSkeleton');
    els.pickerEmpty = document.getElementById('pickerEmpty');
    els.pickerEmptyTitle = document.getElementById('pickerEmptyTitle');
    els.pickerEmptyText = document.getElementById('pickerEmptyText');
    els.pickerEmptyAction = document.getElementById('pickerEmptyAction');
    els.btnBack = document.getElementById('btnBack');
    els.sideCover = document.getElementById('sideCover');
    els.sideTitle = document.getElementById('sideTitle');
    els.sideMeta = document.getElementById('sideMeta');
    els.sideFacts = document.getElementById('sideFacts');
    els.progUnlocked = document.getElementById('progUnlocked');
    els.progTotal = document.getElementById('progTotal');
    els.progPct = document.getElementById('progPct');
    els.progRest = document.getElementById('progRest');
    els.progFill = document.getElementById('progFill');
    els.btnRefresh = document.getElementById('btnRefresh');
    els.btnReset = document.getElementById('btnReset');
    els.btnRandom = document.getElementById('btnRandom');
    els.unlockBar = document.getElementById('unlockBar');
    els.unlockBarText = document.getElementById('unlockBarText');
    els.unlockBarFill = document.getElementById('unlockBarFill');
    els.btnUnlockStop = document.getElementById('btnUnlockStop');
    els.achGrid = document.getElementById('achGrid');
    els.selBar = document.getElementById('selBar');
    els.selBarCount = document.getElementById('selBarCount');
    els.achEmpty = document.getElementById('achEmpty');
    els.achEmptyTitle = document.getElementById('achEmptyTitle');
    els.achEmptyText = document.getElementById('achEmptyText');
    els.statWrap = document.getElementById('statWrap');
    els.statBody = document.getElementById('statBody');
    els.gameLoading = document.getElementById('gameLoading');
    els.statusText = document.getElementById('statusText');
    els.statusSpinner = document.getElementById('statusSpinner');
    els.statusMeta = document.getElementById('statusMeta');
    els.toasts = document.getElementById('toasts');
    els.modalRoot = document.getElementById('modalRoot');
  }

  /* 标题栏右上角的「最大化 / 还原」图标随窗口状态切换：主机最大化后会把状态推过来。 */
  var WIN_ICON_MAX = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><rect x="2.4" y="2.4" width="5.2" height="5.2" rx="1.1" /></svg>';
  var WIN_ICON_RESTORE = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><rect x="2.1" y="3.7" width="4.2" height="4.2" rx="1" /><path d="M3.9 3.7v-.6a1 1 0 0 1 1-1h2.9a1 1 0 0 1 1 1v2.9a1 1 0 0 1-1 1h-.6" /></svg>';

  function applyWindowState(maximized) {
    if (!els.btnMax) return;
    var next = maximized ? WIN_ICON_RESTORE : WIN_ICON_MAX;
    if (els.btnMax.getAttribute('data-maximized') === (maximized ? '1' : '0')) return;
    els.btnMax.setAttribute('data-maximized', maximized ? '1' : '0');
    els.btnMax.innerHTML = next;
    els.btnMax.title = maximized ? '还原' : '最大化';
    els.btnMax.setAttribute('aria-label', maximized ? '还原' : '最大化');
  }

  function bindWindowControls() {
    if (els.btnMin) els.btnMin.addEventListener('click', function () { send('win/minimize'); });
    if (els.btnMax) els.btnMax.addEventListener('click', function () { send('win/maximize'); });
    if (els.btnClose) els.btnClose.addEventListener('click', function () { send('win/close'); });
    if (els.scheduleChip) els.scheduleChip.addEventListener('click', openScheduleListModal);
    // 直接传 openSettingsModal 会把 MouseEvent 当成「回来时该聚焦哪一行」的参数，
    // 包一层，保证从标题栏进来总是落在第一行。
    if (els.btnSettings) els.btnSettings.addEventListener('click', function () { openSettingsModal(); });

    var bar = document.getElementById('titlebar');
    if (bar) {
      // 按下时不立刻进入系统拖动：一旦 ReleaseCapture + WM_NCLBUTTONDOWN，鼠标就被拖动循环独占，
      // 页面收不到第二次点击，双击标题栏最大化会失效。改成移动超过阈值才发起拖动，
      // 单击/双击都留在页面里，拖动的手感几乎没有差别。
      var dragOrigin = null;
      bar.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        if (e.target.closest && e.target.closest('.winbtns')) return;
        dragOrigin = { x: e.screenX, y: e.screenY };
      });
      window.addEventListener('mousemove', function (e) {
        if (dragOrigin === null) return;
        if (Math.abs(e.screenX - dragOrigin.x) < 3 && Math.abs(e.screenY - dragOrigin.y) < 3) return;
        dragOrigin = null;
        send('win/drag');
      });
      window.addEventListener('mouseup', function () { dragOrigin = null; });
      window.addEventListener('blur', function () { dragOrigin = null; });
      bar.addEventListener('dblclick', function (e) {
        if (e.target.closest && e.target.closest('.winbtns')) return;
        send('win/maximize');
      });
    }
    if (els.brandMark) {
      els.brandMark.addEventListener('click', function () {
        if (state.mode !== 'picker') goBackToPicker();
      });
    }
  }

  /* 返回游戏库：演示模式直接切视图，真实模式让主进程换回 picker 进程。 */
  function goBackToPicker() {
    if (bodyBusyFor('back')) return;
    if (state.mock) {
      state.mode = 'picker';
      state.game = { appId: 0, name: '', capsule: null, capsules: null, achievements: [], stats: [], summary: { total: 0, unlocked: 0 }, loading: false };
      state.ui = { tab: 'achievements', query: '', filter: 'all' };
      state.pending = { ach: {}, stats: {} };
      render();
      return;
    }
    state.status.text = '正在返回游戏库…';
    state.status.busy = true;
    renderStatus();
    send('game/back');
  }

  function bodyBusyFor(kind) {
    if (kind === 'back' && state.saving) {
      toast('warn', '正在保存', '请等保存完成后再返回游戏库。');
      return true;
    }
    return false;
  }

  /* ---------- 按 AppID 打开：扫描不到的游戏的手动兜底 ---------- */

  // 扫描靠的是 Steam 的「订阅」状态和本机痕迹。家庭共享刚被收回、免费周末结束、
  // 或者游戏刚买还没启动过，都可能让它扫不出来 —— 这种情况下让用户自己填 AppID 最直接。
  function openAppIdModal() {
    closeModal();
    var el = document.createElement('div');
    el.className = 'modal';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var parts = [];
    parts.push('<div class="modal__body">');
    parts.push('<div class="modal__head">');
    parts.push('<span class="modal__ico modal__ico--info">' + ICON.info + '</span>');
    parts.push('<h2 class="modal__title">按 AppID 打开</h2>');
    parts.push('</div>');
    parts.push('<p class="modal__text">游戏没出现在列表里时，可以直接填它的 AppID。' +
      '在 Steam 库页面右键游戏 →「属性」→「常规」里能看到 AppID。</p>');
    parts.push('<label class="appid-field">');
    parts.push('<span class="appid-field__cap">AppID</span>');
    parts.push('<input class="appid-field__input" type="text" inputmode="numeric" ' +
      'autocomplete="off" spellcheck="false" placeholder="例如 322330" data-role="appid" />');
    parts.push('</label>');
    parts.push('<p class="gap-custom__hint" data-role="hint">只能填数字。打开后如果读不到成就架构，' +
      '说明这台电脑还没运行过该游戏 —— 先在 Steam 里启动一次再回来。</p>');
    parts.push('</div>');
    parts.push('<div class="modal__foot">');
    parts.push('<button type="button" class="btn btn--ghost" data-role="cancel">取消</button>');
    parts.push('<button type="button" class="btn btn--primary" data-role="ok">打开</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    var prevFocus = focusReturnTarget();
    var input = el.querySelector('[data-role="appid"]');
    var okBtn = el.querySelector('[data-role="ok"]');
    var hint = el.querySelector('[data-role="hint"]');

    function readId() {
      var raw = String(input.value || '').replace(/[^0-9]/g, '');
      if (!raw) return 0;
      var id = Number(raw);
      return isFinite(id) && id > 0 ? id : 0;
    }

    function sync() {
      var id = readId();
      okBtn.disabled = id <= 0;
      if (input.value !== '' && String(input.value).replace(/[^0-9]/g, '') !== String(input.value)) {
        hint.textContent = '只能填数字，已忽略其它字符。';
      } else if (id > 0) {
        hint.textContent = '将打开 AppID ' + id + '。';
      } else {
        hint.textContent = '只能填数字。打开后如果读不到成就架构，说明这台电脑还没运行过该游戏 —— 先在 Steam 里启动一次再回来。';
      }
    }

    function submit() {
      var id = readId();
      if (id <= 0) return;
      closeModal();
      if (state.mock) {
        mockOpenGame(id);
        return;
      }
      send('game/open', { id: id });
      state.status.text = '正在打开 AppID ' + id + '…';
      state.status.busy = true;
      renderStatus();
    }

    el.addEventListener('input', function (e) {
      if (e.target === input) sync();
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    el.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role]') : null;
      if (!hit) return;
      var role = hit.getAttribute('data-role');
      if (role === 'cancel') closeModal();
      else if (role === 'ok') submit();
    });

    els.modalRoot.innerHTML = '';
    els.modalRoot.appendChild(el);
    setHidden(els.modalRoot, false);
    modalState = { el: el, prevFocus: prevFocus };

    sync();
    window.setTimeout(function () {
      try { input.focus({ preventScroll: true }); } catch (err) { /* 忽略 */ }
    }, 30);
  }

  /* ---------- 设置 / 关于 / 检查更新 / 赞赏作者 ---------- */

  var SVG_CHEV = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.4 2.6 8 6l-3.6 3.4"/></svg>';
  var SVG_GEAR = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.1"/><path d="M8 1.9v1.5M8 12.6v1.5M14.1 8h-1.5M3.4 8H1.9M12.3 3.7l-1.1 1.1M4.8 11.2l-1.1 1.1M12.3 12.3l-1.1-1.1M4.8 4.8 3.7 3.7"/></svg>';
  var HOME_URL = 'https://github.com/Knight003300/SAM-Modern';
  var RELEASES_URL = 'https://github.com/Knight003300/SAM-Modern/releases/latest';

  // 版本号只认主机下发的 appInfo（C# 的 AppInfo.cs）；window.SAM.version 只是没有主机时的回退值。
  function appVersion() {
    return state.app.version || window.SAM.version || '';
  }

  function appReleasesUrl() {
    return state.app.releasesUrl || RELEASES_URL;
  }

  function onAppInfo(ev) {
    state.app.version = String(ev.version || '');
    state.app.releasesUrl = String(ev.releasesUrl || '');
  }

  // 检查更新的结果由主机异步推回，可能比弹窗活得久：状态放在模块级，
  // 「设置」和「关于」都从这里取，换页、重开都还能看到上一次的结果。
  var lastUpdate = null;
  var updatePending = false;
  var autoChecked = false;

  // 把 lastUpdate 归一成一份可渲染的状态，两个弹窗共用，
  // 免得「检查中 / 失败 / 已最新 / 有新版」四个分支各写一遍。
  function updateView() {
    // 安装中/安装失败优先显示：这时「检查更新」的结论已经不重要了，用户要看的是进度。
    var it = installRowText();
    if (it) {
      var failed = installState && installState.phase === 'failed';
      var done = installState && installState.phase === 'done';
      return {
        busy: !failed && !done,
        installing: !failed && !done,
        newer: !failed,
        cls: failed ? 'about-result--warn' : 'about-result--new',
        text: it, row: it
      };
    }
    if (updatePending) {
      return { busy: true, cls: '', text: '正在检查更新…', row: '正在检查更新…' };
    }
    var ev = lastUpdate;
    if (!ev) {
      return { busy: false, cls: '', text: '当前版本 v' + appVersion() + '。', row: '当前版本 v' + appVersion() };
    }
    if (ev.demo) {
      return { busy: false, cls: 'about-result--warn', text: ev.failure, row: '演示模式下无法检查更新' };
    }
    if (ev.ok !== true) {
      return {
        busy: false, cls: 'about-result--warn',
        text: ev.failure || '检查更新失败，请稍后再试。',
        row: '检查失败 · 点一下重试'
      };
    }
    if (!ev.newer) {
      var cur = ev.current || appVersion();
      return { busy: false, cls: 'about-result--ok', text: '已经是最新版本（v' + cur + '）。', row: '已是最新版本 v' + cur };
    }
    var tag = String(ev.tag || ev.name || '');
    return {
      busy: false, newer: true, cls: 'about-result--new',
      tag: tag, name: String(ev.name || ''),
      url: String(ev.url || '') || appReleasesUrl(),
      text: '发现新版本 ' + tag,
      row: '发现新版本 ' + tag + ' · 点一下打开发布页'
    };
  }

  // 检查中不再重复发请求：主机那边只回一次，重复点只会让按钮闪。
  // 万一主机那边一直没回（断网、GitHub 卡住），15 秒后自己收尾，
  // 否则这一行会永远停在「正在检查更新…」并且一直点不动。
  var updateTimer = null;

  function clearUpdateTimer() {
    if (updateTimer) { window.clearTimeout(updateTimer); updateTimer = null; }
  }

  function requestUpdate() {
    if (updatePending) return;
    if (!hasBridge()) {
      lastUpdate = { ok: false, demo: true, failure: '演示模式下连不上更新服务器，装到本机后可以检查。' };
      refreshUpdateUi();
      return;
    }
    updatePending = true;
    refreshUpdateUi();
    clearUpdateTimer();
    updateTimer = window.setTimeout(function () {
      updateTimer = null;
      if (!updatePending) return;
      updatePending = false;
      lastUpdate = { ok: false, failure: '检查更新超时了，请检查网络后重试。' };
      refreshUpdateUi();
    }, 15000);
    send('app/checkUpdate');
  }

  function refreshUpdateUi() {
    if (modalState && typeof modalState.onUpdate === 'function') modalState.onUpdate();
  }

  function onUpdateResult(ev) {
    clearUpdateTimer();
    updatePending = false;
    lastUpdate = ev || null;
    refreshUpdateUi();
  }

  /* ---------- 自动更新：下载 → 校验 → 替换 → 重启 ---------- */

  // 安装阶段的状态。放在模块级，和 lastUpdate 一样能跨弹窗存活。
  var installState = null;   // null | { phase, pct, failure }
  var installTimer = null;

  function requestInstallUpdate(view) {
    if (!hasBridge()) {
      toast('info', '演示模式', '装到本机后才能自动更新。');
      return;
    }
    if (installState && installState.phase !== 'failed') return;
    installState = { phase: 'starting', pct: 0 };
    refreshUpdateUi();
    clearInstallTimer();
    // 下载几十 MB，给足时间；超时只提示，不谎报成功。
    installTimer = window.setTimeout(function () {
      installTimer = null;
      if (!installState || installState.phase === 'done') return;
      installState = { phase: 'failed', failure: '下载超时了，请检查网络后重试。' };
      refreshUpdateUi();
    }, 180000);
    send('app/installUpdate', { url: view.url || '', tag: view.tag || '' });
  }

  function clearInstallTimer() {
    if (installTimer) { window.clearTimeout(installTimer); installTimer = null; }
  }

  function onUpdateProgress(ev) {
    if (!installState) installState = { phase: 'downloading', pct: 0 };
    installState.phase = ev.phase || 'downloading';
    if (typeof ev.pct === 'number') installState.pct = Math.max(0, Math.min(100, ev.pct));
    if (ev.failure) { installState.phase = 'failed'; installState.failure = ev.failure; }
    refreshUpdateUi();
  }

  function onUpdateInstalled(ev) {
    clearInstallTimer();
    installState = { phase: 'done' };
    refreshUpdateUi();
    toast('success', '更新已就绪', '正在重启到新版本…');
  }

  // 安装进度覆盖在「更新」那一行的描述里，用户不用另开一个弹窗盯进度。
  function installRowText() {
    if (!installState) return null;
    var p = installState.phase;
    if (p === 'starting') return '正在准备下载…';
    if (p === 'downloading') return '正在下载更新… ' + Math.round(installState.pct || 0) + '%';
    if (p === 'extracting') return '正在解压…';
    if (p === 'replacing') return '正在替换文件…';
    if (p === 'restarting') return '正在重启…';
    if (p === 'done') return '更新完成，正在重启…';
    if (p === 'failed') return '更新失败 · ' + (installState.failure || '点一下重试');
    return null;
  }

  function openUrl(url) {
    if (!url) return;
    if (!hasBridge()) {
      toast('info', '演示模式', '这里会打开 ' + url + '；装到本机后可以直接跳转。');
      return;
    }
    send('app/openUrl', { url: url });
    // 浏览器在后台起来时窗口不会自己让位，给一句提示，免得以为点了没反应。
    toast('info', '已在浏览器打开', url.replace(/^https?:\/\//, ''));
  }

  // 「设置 → 关于 → 赞赏」是一个小层级：换页时沿用最初那次的焦点来源，
  // 一路退回来焦点仍落在标题栏的齿轮上，而不是停在已经销毁的节点上。
  function swapModal(el, kind, extra) {
    var prevFocus = modalState ? modalState.prevFocus : focusReturnTarget();
    // 用鼠标点齿轮时 WebView2 不一定会把焦点放到按钮上，activeElement 可能还是 body。
    // 这种情况下退回到齿轮本身，关闭弹窗后焦点才有个像样的落点。
    if (!modalState && (!prevFocus || prevFocus === document.body || prevFocus === document.documentElement)) {
      prevFocus = (extra && extra.fallbackFocus) || prevFocus;
    }
    if (modalState) {
      if (modalState.tick) { window.clearInterval(modalState.tick); modalState.tick = null; }
      if (modalState.clock) { window.clearInterval(modalState.clock); modalState.clock = null; }
    }
    cancelModalClose();
    els.modalRoot.innerHTML = '';
    els.modalRoot.appendChild(el);
    setHidden(els.modalRoot, false);
    var next = { el: el, prevFocus: prevFocus, kind: kind };
    if (extra) {
      for (var key in extra) {
        if (key === 'fallbackFocus') continue;
        if (Object.prototype.hasOwnProperty.call(extra, key)) next[key] = extra[key];
      }
    }
    modalState = next;
    return next;
  }

  // 弹窗打开时的焦点：给弹窗本体（tabindex="-1"），不是某个按钮。
  // 理由：一打开就把焦点放在「排入定时」上，用户按一下 Enter 就拿默认值提交了，
  // 时刻、成就这些必填项全被跳过；放在弹窗本体，Tab 会按 DOM 顺序从第一个控件开始走。
  // 30ms 后再聚焦：节点刚插进 DOM，立刻聚焦在部分 WebView2 版本上会被吞掉。
  // 关弹窗时的焦点落点：优先当前聚焦元素，退到「最后一个被聚焦过的元素」。
  // 弹窗内的元素不算——它们马上会被移除，把焦点还过去等于还给了空气。
  function focusReturnTarget() {
    var root = els.modalRoot;
    var a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement && !(root && root.contains(a))) return a;
    if (lastFocusEl && document.contains(lastFocusEl) && !(root && root.contains(lastFocusEl))) return lastFocusEl;
    return null;
  }

  function focusDialog(el) {
    if (!el) return;
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    window.setTimeout(function () {
      try { el.focus({ preventScroll: true }); } catch (err) { /* 忽略 */ }
    }, 30);
  }

  // 30ms 后再聚焦：节点刚插进 DOM，立刻聚焦在部分 WebView2 版本上会被吞掉。
  function focusIn(el, selector) {
    window.setTimeout(function () {
      try {
        var node = selector ? el.querySelector(selector) : el;
        if (!node && selector !== '.set-row') node = el.querySelector('.set-row');
        if (node) node.focus({ preventScroll: true });
      } catch (err) { /* 选择器不合法时退回第一个入口 */ }
    }, 30);
  }

  function settingsRowHtml(role, label, desc) {
    return '<button type="button" class="set-row" data-role="' + role + '">' +
      '<span class="set-row__main">' +
      '<span class="set-row__label">' + esc(label) + '</span>' +
      '<span class="set-row__desc" data-desc="' + role + '">' + esc(desc) + '</span>' +
      '</span><span class="set-row__chev">' + SVG_CHEV + '</span></button>';
  }

  // 设置是这个层级的根：更新、外链、关于都从这里进。换页统一走 swapModal，
  // 焦点来源一路沿用，最后关闭时回到标题栏的齿轮，而不是停在已经销毁的节点上。
  function openSettingsModal(focusRole) {
    var el = document.createElement('div');
    el.className = 'modal';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var parts = [];
    parts.push('<div class="modal__body">');
    parts.push('<div class="modal__head">');
    parts.push('<span class="modal__ico modal__ico--info">' + SVG_GEAR + '</span>');
    parts.push('<h2 class="modal__title">设置</h2>');
    parts.push('</div>');
    parts.push('<div class="set-list">');
    parts.push(settingsRowHtml('about', '关于', '版本 ' + appVersion() + ' · 赞赏作者'));
    parts.push(settingsRowHtml('update', '检查更新', ''));
    parts.push(settingsRowHtml('home', '项目主页', 'github.com/Knight003300/SAM-Modern'));
    parts.push('</div>');
    parts.push('</div>');
    parts.push('<div class="modal__foot">');
    parts.push('<button type="button" class="btn btn--ghost" data-role="cancel">关闭</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    var updateRow = el.querySelector('[data-role="update"]');
    var updateDesc = el.querySelector('[data-desc="update"]');
    var updateChev = updateRow ? updateRow.querySelector('.set-row__chev') : null;

    // 更新状态在设置里就能看到，不用先进「关于」：检查中、已最新、有新版、下载中、失败都只占这一行。
    // 有新版时右侧箭头换成「更新到最新版」，点一下就直接下载并替换，不用再开浏览器。
    function renderUpdate() {
      var v = updateView();
      updateDesc.textContent = v.row;
      updateRow.classList.toggle('is-new', !!v.newer);
      updateRow.classList.toggle('is-busy', !!v.busy);
      updateRow.setAttribute('aria-disabled', v.busy ? 'true' : 'false');
      if (updateChev) {
        if (v.newer && !v.busy) {
          updateChev.innerHTML = '<span class="set-row__cta">' +
            (v.installing ? '正在更新…' : '更新到最新版') + '</span>';
        } else {
          updateChev.innerHTML = SVG_CHEV;
        }
      }
    }

    el.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role]') : null;
      if (!hit) return;
      var role = hit.getAttribute('data-role');
      if (role === 'cancel') { closeModal(); return; }
      if (role === 'about') { openAboutModal(); return; }
      if (role === 'home') { openUrl(HOME_URL); return; }
      if (role !== 'update') return;
      var v = updateView();
      if (v.busy) return;
      // 有新版：直接走「下载 → 校验 → 替换 → 重启」的自动更新；
      // 没有新版（或上次失败）：重新查一次。
      if (v.newer) { requestInstallUpdate(v); return; }
      requestUpdate();
    });

    swapModal(el, 'settings', { onUpdate: renderUpdate, fallbackFocus: els.btnSettings });
    renderUpdate();
    // 第一次打开设置时顺手查一次：用户不用先点「检查更新」才知道自己是不是最新版。
    // 一次会话只自动查一次；结果只写在这一行的描述里，不弹窗打扰。
    if (!autoChecked && !lastUpdate && !updatePending && hasBridge()) {
      autoChecked = true;
      requestUpdate();
    }
    // 从「关于」退回来时，焦点落在刚才点的那一行，而不是每次都被拽回第一行。
    focusIn(el, focusRole ? '[data-role="' + focusRole + '"]' : '.set-row');
  }

  function openAboutModal() {
    var el = document.createElement('div');
    el.className = 'modal';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var parts = [];
    parts.push('<div class="modal__body">');
    parts.push('<div class="modal__head">');
    parts.push('<span class="modal__ico modal__ico--info">' + ICON.info + '</span>');
    parts.push('<h2 class="modal__title">关于</h2>');
    parts.push('</div>');
    parts.push('<div class="about-hero">');
    parts.push('<span class="about-hero__name">Steam 成就管理器 · SAM</span>');
    parts.push('<span class="about-hero__ver">v' + esc(appVersion()) + '</span>');
    parts.push('</div>');
    parts.push('<p class="modal__text">用来查看、编辑和解锁 Steam 成就与统计的小工具。' +
      '数据直接写进 Steam，改完记得保存。</p>');
    parts.push('<div class="about-acts">');
    parts.push('<button type="button" class="btn btn--primary" data-role="check">检查更新</button>');
    parts.push('<button type="button" class="btn btn--ghost" data-role="reward">赞赏作者</button>');
    parts.push('</div>');
    parts.push('<div class="about-result" data-role="updateBox"></div>');
    parts.push('</div>');
    parts.push('<div class="modal__foot">');
    parts.push('<button type="button" class="btn btn--ghost" data-role="back">返回设置</button>');
    parts.push('<button type="button" class="btn btn--ghost" data-role="cancel">关闭</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    var checkBtn = el.querySelector('[data-role="check"]');
    var box = el.querySelector('[data-role="updateBox"]');

    function renderUpdate() {
      var v = updateView();
      // 检查中只改文案与状态标记，不禁用按钮：禁用会让焦点从按钮上掉下来。
      checkBtn.classList.toggle('is-busy', !!v.busy);
      checkBtn.setAttribute('aria-disabled', v.busy ? 'true' : 'false');
      checkBtn.textContent = v.busy ? '检查中…' : '检查更新';
      box.className = 'about-result' + (v.cls ? ' ' + v.cls : '');
      if (v.newer) {
        box.innerHTML = '<span class="about-result__title">发现新版本 ' + esc(v.tag) + '</span>' +
          (v.name && v.name !== v.tag ? '<span class="about-result__sub">' + esc(v.name) + '</span>' : '') +
          '<button type="button" class="btn btn--primary btn--sm" data-role="openRelease">打开发布页</button>';
      } else {
        box.textContent = v.text;
      }
    }

    el.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role]') : null;
      if (!hit) return;
      var role = hit.getAttribute('data-role');
      if (role === 'cancel') { closeModal(); return; }
      if (role === 'back') { openSettingsModal('about'); return; }
      if (role === 'reward') { openRewardModal(); return; }
      if (role === 'openRelease') { openUrl(updateView().url); return; }
      if (role === 'check') requestUpdate();
    });

    swapModal(el, 'about', {
      onUpdate: renderUpdate,
      back: function () { openSettingsModal('about'); }
    });
    renderUpdate();
    focusIn(el, '[data-role="check"]');
  }

  function openRewardModal() {
    var el = document.createElement('div');
    el.className = 'modal modal--wide';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');

    var parts = [];
    parts.push('<div class="modal__body">');
    parts.push('<div class="modal__head">');
    parts.push('<span class="modal__ico modal__ico--info">' + ICON.success + '</span>');
    parts.push('<h2 class="modal__title">赞赏作者</h2>');
    parts.push('</div>');
    parts.push('<p class="modal__text">这个工具一直是免费的。如果它帮你省了点时间，' +
      '可以扫下面的码请作者喝杯咖啡，多少都行，心意到了就好。</p>');
    parts.push('<div class="reward-grid">');
    parts.push('<figure class="reward-item">' +
      '<img class="reward-item__img" src="reward-alipay.jpg" alt="支付宝收款码" />' +
      '<figcaption class="reward-item__cap">支付宝</figcaption></figure>');
    parts.push('<figure class="reward-item">' +
      '<img class="reward-item__img" src="reward-wechat.png" alt="微信赞赏码" />' +
      '<figcaption class="reward-item__cap">微信赞赏</figcaption></figure>');
    parts.push('</div>');
    parts.push('</div>');
    parts.push('<div class="modal__foot">');
    parts.push('<button type="button" class="btn btn--ghost" data-role="back">返回关于</button>');
    parts.push('<button type="button" class="btn btn--ghost" data-role="cancel">关闭</button>');
    parts.push('</div>');
    el.innerHTML = parts.join('');

    el.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role]') : null;
      if (!hit) return;
      var role = hit.getAttribute('data-role');
      if (role === 'cancel') closeModal();
      else if (role === 'back') openAboutModal();
    });

    swapModal(el, 'reward', { back: openAboutModal });
    focusIn(el, '[data-role="cancel"]');
  }

  function bindPicker() {
    if (els.pickerSearch) {
      var queuePickerRender = debounce(function () {
        renderPicker();
        renderStatus();
      }, 120);
      els.pickerSearch.addEventListener('input', function () {
        state.picker.query = els.pickerSearch.value;
        setHidden(els.pickerSearchClear, state.picker.query.length === 0);
        queuePickerRender();
      });
      els.pickerSearch.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          els.pickerSearch.value = '';
          state.picker.query = '';
          setHidden(els.pickerSearchClear, true);
          renderPicker();
          renderStatus();
        } else if (e.key === 'Enter') {
          queuePickerRender.cancel();
          renderPicker();
          renderStatus();
        }
      });
    }
    if (els.pickerSearchClear) {
      els.pickerSearchClear.addEventListener('click', function () {
        els.pickerSearch.value = '';
        state.picker.query = '';
        setHidden(els.pickerSearchClear, true);
        if (queuePickerRender) queuePickerRender.cancel();
        renderPicker();
        renderStatus();
        els.pickerSearch.focus();
      });
    }
    if (els.pickerEmptyAction) {
      els.pickerEmptyAction.addEventListener('click', clearPickerFilter);
    }
    if (els.pickerTypeSeg) {
      els.pickerTypeSeg.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('.seg__item') : null;
        if (!btn) return;
        var type = btn.getAttribute('data-type');
        if (!type || type === state.picker.type) return;
        if (btn.disabled) return;
        state.picker.type = type;
        savePickerType(type);
        setActive(els.pickerTypeSeg, 'data-type', type);
        renderPicker();
        renderStatus();
      });
    }
    if (els.btnOpenId) els.btnOpenId.addEventListener('click', openAppIdModal);
    if (els.btnScheduleAll) els.btnScheduleAll.addEventListener('click', onScheduleBatch);
    if (els.btnReload) els.btnReload.addEventListener('click', onReload);
    if (els.gameGrid) {
      els.gameGrid.addEventListener('click', function (e) {
        var card = e.target.closest ? e.target.closest('.game-card') : null;
        if (!card) return;
        var raw = card.getAttribute('data-id');
        var id = Number(raw);
        if (!isFinite(id)) return;
        if (state.mock) {
          mockOpenGame(id);
          return;
        }
        send('game/open', { id: id });
        state.status.text = '正在打开《' + (card.getAttribute('title') || '游戏') + '》…';
        state.status.busy = true;
        renderStatus();
      });
    }
  }

  function bindGame() {
    if (els.btnBack) {
      els.btnBack.addEventListener('click', goBackToPicker);
    }
    if (els.gameTabs) {
      els.gameTabs.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('.seg__item') : null;
        if (!btn) return;
        var tab = btn.getAttribute('data-tab');
        if (!tab || tab === state.ui.tab) return;
        state.ui.tab = tab;
        renderToolbar();
        renderGame();
      });
    }
    if (els.achSearch) {
      var queueAchRender = debounce(function () {
        renderGame();
      }, 120);
      els.achSearch.addEventListener('input', function () {
        state.ui.query = els.achSearch.value;
        setHidden(els.achSearchClear, state.ui.query.length === 0);
        queueAchRender();
      });
      els.achSearch.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          els.achSearch.value = '';
          state.ui.query = '';
          setHidden(els.achSearchClear, true);
          queueAchRender.cancel();
          renderGame();
        } else if (e.key === 'Enter') {
          queueAchRender.cancel();
          renderGame();
        }
      });
    }
    if (els.achSearchClear) {
      els.achSearchClear.addEventListener('click', function () {
        els.achSearch.value = '';
        state.ui.query = '';
        setHidden(els.achSearchClear, true);
        if (queueAchRender) queueAchRender.cancel();
        renderGame();
        els.achSearch.focus();
      });
    }
    if (els.achFilterSeg) {
      els.achFilterSeg.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('.seg__item') : null;
        if (!btn) return;
        var filter = btn.getAttribute('data-filter');
        if (!filter || filter === state.ui.filter) return;
        state.ui.filter = filter;
        setActive(els.achFilterSeg, 'data-filter', filter);
        renderGame();
      });
    }
    if (els.achSortSeg) {
      els.achSortSeg.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('.seg__item') : null;
        if (!btn) return;
        var sort = btn.getAttribute('data-sort');
        if (!sort || sort === state.ui.sort) return;
        state.ui.sort = sort;
        saveAchSort(sort);
        setActive(els.achSortSeg, 'data-sort', sort);
        renderGame();
      });
    }
    if (els.achActions) {
      els.achActions.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-act]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-act');
        if (act === 'unlockAll' || act === 'lockAll' || act === 'invertAll') onBatch(act);
      });
    }
    if (els.achGrid) {
      els.achGrid.addEventListener('click', function (e) {
        var row = e.target.closest ? e.target.closest('.ach') : null;
        if (!row) return;
        var id = row.getAttribute('data-id');
        if (!id) return;
        // 点右侧那个圆勾 = 切换解锁状态（原来的整行行为搬到这里）；
        // 点行的其它地方 = 勾选 / 取消勾选。
        var toggle = e.target.closest ? e.target.closest('[data-role="toggle"]') : null;
        if (toggle) { toggleAch(id); return; }
        toggleSelected(id);
        paintSelection();
      });
      // 键盘可达：空格/回车勾选，Delete 无意义所以不绑。
      els.achGrid.addEventListener('keydown', function (e) {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        var row = e.target.closest ? e.target.closest('.ach') : null;
        if (!row) return;
        e.preventDefault();
        var id = row.getAttribute('data-id');
        if (!id) return;
        toggleSelected(id);
        paintSelection();
      });
    }
    if (els.selBar) {
      els.selBar.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-sel]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-sel');
        if (act === 'all') { selectAllVisible(); return; }
        if (act === 'none') { clearSelection(); paintSelection(); return; }
        if (act === 'unlock') { applySelection(true); return; }
        if (act === 'lock') { applySelection(false); return; }
        if (act === 'auto') {
          // 只对勾选的这批走「按间隔逐个解锁」：直接打开自动解锁弹窗并预选它们。
          var ids = selectedIds();
          if (ids.length === 0) return;
          var pool = [];
          for (var i = 0; i < ids.length; i++) {
            var a = findAch(ids[i]);
            if (a) pool.push(a);
          }
          if (pool.length === 0) return;
          openUnlockModal(pool, false, ids.slice());
          return;
        }
      });
    }
    if (els.btnSave) els.btnSave.addEventListener('click', onSave);    if (els.btnRefresh) els.btnRefresh.addEventListener('click', onRefreshGame);
    if (els.btnReset) els.btnReset.addEventListener('click', onReset);
    if (els.btnRandom) els.btnRandom.addEventListener('click', onRandomUnlock);
    if (els.btnUnlockStop) els.btnUnlockStop.addEventListener('click', onStopRandomUnlock);

    if (els.statBody) {
      els.statBody.addEventListener('input', function (e) {
        commitStatInput(e.target, false);
      });
      els.statBody.addEventListener('change', function (e) {
        commitStatInput(e.target, true);
      });
      els.statBody.addEventListener('blur', function (e) {
        commitStatInput(e.target, true);
      }, true);
      els.statBody.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target && e.target.classList.contains('stat-input')) {
          commitStatInput(e.target, true);
        }
      });
    }
  }

  var FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

  // 弹窗是 aria-modal 的：Tab 不能跑到背后的页面上，否则焦点看不见、Enter 还会误触底层按钮。
  // 注意焦点可能在弹窗本体上（tabindex="-1"，打开时的默认落点）：这时它既不是
  // first 也不是 last，但 Tab / Shift+Tab 都必须手动送去首/末项，否则浏览器会
  // 顺着 DOM 往外跑，直接穿出弹窗。
  function trapTab(e) {
    var nodes = Array.prototype.slice.call(els.modalRoot.querySelectorAll(FOCUSABLE)).filter(function (n) {
      return n.offsetParent !== null || n === document.activeElement;
    });
    if (nodes.length === 0) return;
    var first = nodes[0];
    var last = nodes[nodes.length - 1];
    var active = document.activeElement;
    var inside = active && nodes.indexOf(active) >= 0;
    if (!inside) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus({ preventScroll: true });
      return;
    }
    if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus({ preventScroll: true });
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus({ preventScroll: true });
    }
  }

  function bindModal() {
    if (!els.modalRoot) return;
    // 点遮罩表示「我要出去」，所以不管在哪一层都直接关掉整个弹窗；
    // 想只退一级用 Esc 或底部的「返回」。
    els.modalRoot.addEventListener('mousedown', function (e) {
      if (e.target === els.modalRoot) closeModal();
    });
    els.modalRoot.addEventListener('keydown', function (e) {
      if (e.key === 'Tab' && modalState) trapTab(e);
    });
  }

  function bindImageFallback() {
    document.addEventListener('load', function (e) {
      var img = e.target;
      if (img && img.tagName === 'IMG') img.classList.add('is-loaded');
    }, true);
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      var holder = img.parentElement;
      if (!holder) return;

      /* 先按候选列表换下一个地址，全部失败才退回字母封面。 */
      var caps = img.getAttribute('data-caps');
      if (caps) {
        var list = caps.split('|');
        var idx = parseInt(img.getAttribute('data-caps-idx') || '0', 10);
        if (isNaN(idx)) idx = 0;
        for (var i = idx + 1; i < list.length; i++) {
          if (!list[i]) continue;
          img.setAttribute('data-caps-idx', String(i));
          img.classList.remove('is-loaded');
          img.src = list[i];
          return;
        }
        img.removeAttribute('data-caps');
      }

      var mono = holder.getAttribute('data-mono');
      if (!mono) {
        var card = holder.closest ? holder.closest('.ach') : null;
        var nameEl = card ? card.querySelector('.ach__name') : null;
        mono = monogram(nameEl ? nameEl.textContent : '?');
      }
      if (holder.classList.contains('ach__icon')) {
        holder.innerHTML = fallbackIcon(mono);
      } else {
        holder.innerHTML = fallbackCover(mono, hash32(mono) % 300);
      }
    }, true);
  }

  function bindKeys() {
    document.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') {
        if (modalState) {
          e.preventDefault();
          // 设置 → 关于 → 赞赏 是一层层进去的：Esc 先退回上一级，
          // 到最外层（设置或普通确认框）才真的关掉。
          if (typeof modalState.back === 'function') modalState.back();
          else closeModal();
          return;
        }
        if (state.mode === 'game' && state.game.unlock && state.game.unlock.active) {
          e.preventDefault();
          onStopRandomUnlock();
          return;
        }
        if (state.mode === 'picker' && state.picker.query) {
          state.picker.query = '';
          if (els.pickerSearch) els.pickerSearch.value = '';
          setHidden(els.pickerSearchClear, true);
          renderPicker();
          renderStatus();
        } else if (state.mode === 'picker' && state.picker.type !== 'all') {
          e.preventDefault();
          state.picker.type = 'all';
          savePickerType('all');
          setActive(els.pickerTypeSeg, 'data-type', 'all');
          renderPicker();
          renderStatus();
        } else if (state.mode === 'game' && state.ui.query) {
          state.ui.query = '';
          if (els.achSearch) els.achSearch.value = '';
          setHidden(els.achSearchClear, true);
          renderGame();
        } else if (state.mode === 'game') {
          e.preventDefault();
          goBackToPicker();
        }
        return;
      }
      if (mod && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        if (state.mode === 'game') onSave();
        return;
      }
      if (mod && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        if (state.mode === 'picker' && els.pickerSearch) els.pickerSearch.focus();
        else if (state.mode === 'game' && els.achSearch) els.achSearch.focus();
      }
    });
  }

  /* ---------------------------------------------------------------------------
     13. 启动
     --------------------------------------------------------------------------- */

  function parseMaybeJson(data) {
    if (typeof data === 'string') {
      try {
        return JSON.parse(data);
      } catch (err) {
        return null;
      }
    }
    return data;
  }

  function boot() {
    loadProgress();
    state.picker.type = loadPickerType();
    state.ui.sort = loadAchSort();
    cacheEls();
    bindWindowControls();
    bindPicker();
    bindGame();
    bindModal();
    bindImageFallback();
    bindKeys();

    // 记住最后一个被聚焦过的元素：鼠标点按钮时 WebView2 不一定会把焦点给按钮，
    // 关弹窗时 activeElement 可能还是 body。有这份记录就能把焦点还到正确的地方。
    document.addEventListener('focusin', function (e) {
      var t = e.target;
      if (t && t !== document.body && t !== document.documentElement) lastFocusEl = t;
    }, true);
    // 鼠标按下也算「用户从这里进来的」：WebView2 里用鼠标点按钮不一定会先给焦点，
    // 只靠 focusin 会漏掉「用鼠标点开弹窗、再用 Esc 关掉」这条最常见的路径。
    // 弹窗内部的按下不记：那些元素关掉就没了。
    document.addEventListener('mousedown', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (els.modalRoot && els.modalRoot.contains(t)) return;
      var hit = t.closest('button, .set-row, .ach, .game-card, .opt, .sch-job, .sch-game, .sch-ach');
      if (hit) lastFocusEl = hit;
    }, true);

    // 游戏页是另一个进程：它写进 localStorage 的进度，游戏库这边要等窗口被唤回
    // 才看得到。这里在窗口重新获得焦点时对比一次，只有真的变了才重画卡片。
    window.addEventListener('focus', function () {
      if (state.mode !== 'picker') return;
      if (loadProgress()) renderPicker();
    });

    var bridge = getBridge();
    if (bridge && typeof bridge.addEventListener === 'function') {
      bridge.addEventListener('message', function (e) {
        handleEvent(parseMaybeJson(e && e.data));
      });
    }

    if (!hasBridge()) {
      enterMock();
      return;
    }

    state.booted = true;
    state.mode = 'picker';
    state.picker.loading = true;
    state.status.text = '正在等待主机握手…';
    state.status.busy = true;
    render();
    window.setTimeout(function () {
      if (!handshakeSeen && state.picker.games.length === 0) {
        state.status.text = '已连接主机，等待数据…';
        state.status.busy = true;
        renderStatus();
      }
    }, 2500);
  }

  window.SAM = {
    version: '1.9.11',
    handleEvent: handleEvent,
    mock: enterMock,
    getState: function () {
      return {
        mode: state.mode,
        mock: state.mock,
        games: state.picker.games.length,
        achievements: state.game.achievements.length,
        stats: state.game.stats.length,
        dirty: dirtyCount()
      };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
