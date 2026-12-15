/* ============================================================
   应用编排：情景选择、层级下钻、自然语言识别、播放/回放/手动探索
   ============================================================ */
(function () {
  'use strict';
  const M = window.MODEL;
  const $ = function (s) { return document.querySelector(s); };
  const DURATION = 14; // 秒，完整一次传导
  const clamp = M.clamp;

  const state = {
    scenarioId: 'ratecut', sign: 1, intensity: 1,
    run: null, t: 0, playing: true, speed: 1,
    level: 0, path: { m: null, s: null, k: null },
    hovered: null, pending: null
  };

  let globe, liveEls = [], barEls = [], prevPlaying = null;
  const drill = $('#drillContent');

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function live(code, cls) { return '<span class="' + (cls || '') + '" data-live="' + code + '">—</span>'; }
  function miniBar(code) { return '<span class="mini-bar"><i data-bar="' + code + '"></i></span>'; }
  function phaseOf(t) {
    if (t < 0.045) return '事件触发';
    if (t < 0.28) return '一阶传导 · 核心市场';
    if (t < 0.53) return '二阶扩散 · 区域枢纽';
    if (t < 0.78) return '跨市场再定价';
    if (t < 0.985) return '响应收敛';
    return '情景完成';
  }

  /* ---------------- 左侧面板 ---------------- */
  function renderScenarioList() {
    $('#scenarioList').innerHTML = M.SCENARIOS.map(function (sc) {
      const c = M.CHANNELS[sc.lead].color;
      return '<button class="sc-card' + (sc.id === state.scenarioId ? ' active' : '') + '" data-sc="' + sc.id + '" title="' + esc(sc.headline) + '">' +
        '<span class="sc-icon" style="color:' + c + '"></span>' +
        '<span><span class="sc-name">' + sc.name + '<span class="sc-tag">' + sc.tag + '</span></span>' +
        '<span class="sc-desc">' + sc.headline + '</span></span></button>';
    }).join('');
  }

  function renderScenarioDetail() {
    const run = state.run, sc = run.scenario;
    const dirLabel = run.sign === 1 ? sc.baseLabel : sc.reverseLabel;
    const bars = M.FACTORS.map(function (f) {
      const ch = M.CHANNELS[f];
      const v = run.amp[f] * run.intensity;
      const w = Math.min(49, Math.abs(v) / 2.2 * 50);
      const side = v >= 0 ? 'left:50%' : 'right:50%';
      return '<div class="amp-row">' +
        '<span class="amp-name">' + ch.short + '</span>' +
        '<span class="amp-track"><i class="amp-fill" style="' + side + ';width:' + w.toFixed(1) + '%;background:' + ch.color + '"></i></span>' +
        '<span class="amp-val">' + (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + '</span></div>';
    }).join('');
    $('#scenarioDetail').innerHTML =
      '<div class="sd-head">' + dirLabel + '</div>' +
      '<div class="sd-source"><b>事件源</b>' + sc.source.name + ' · ' + sc.source.lat.toFixed(1) + '°, ' + sc.source.lon.toFixed(1) + '°</div>' +
      '<div class="sd-desc">' + sc.description + '</div>' + bars +
      '<div class="sd-foot">四条为有效因子冲击（已含方向与强度 ×' + run.intensity.toFixed(2) + '）。中线为零，向左为负向冲击。</div>';
  }

  function renderLegend() {
    $('#channelLegend').innerHTML = M.FACTORS.map(function (f) {
      const c = M.CHANNELS[f];
      return '<div class="cl-row"><span class="cl-line" style="background:' + c.color + '"></span>' +
        '<span><span class="cl-name">' + c.name + '</span><span class="cl-desc">' + c.desc + '</span></span></div>';
    }).join('');
  }

  /* ---------------- 右侧下钻 ---------------- */
  function pathLine(run, m) {
    const p = M.pathTo(run, m.id);
    return '<div class="path-note">传导路径：事件源（' + run.scenario.source.short + '） → ' +
      p.map(function (l) { return M.MARKET_BY_ID[l.to].name; }).join(' → ') +
      '<br />渠道：' + p.map(function (l) {
        return '<span class="rc-key" style="color:' + M.CHANNELS[l.channel].color + ';border-color:' + M.CHANNELS[l.channel].color + '44">' +
          M.CHANNELS[l.channel].short + '</span>';
      }).join('') + '</div>';
  }

  function contribRow(name, color, beta, code) {
    return '<div class="ct-row">' +
      '<span class="ct-dot" style="background:' + color + '"></span>' +
      '<span class="ct-name">' + name + '</span>' +
      '<span class="ct-beta">' + beta + '</span>' +
      '<span class="ct-val" ' + 'data-live="' + code + '">—</span>' +
      '<span class="ct-bar"><i data-bar="' + code + '"></i></span></div>';
  }

  function crumb(items) {
    return '<div class="crumb">' + items.map(function (it, i) {
      if (it.level === undefined) return '<span class="cur">' + it.label + '</span>';
      return '<button data-back="' + it.level + '">' + it.label + '</button>';
    }).join('<span>/</span>') + '</div>';
  }

  function entityHead(title, en, sub, code, caption) {
    return '<div class="entity-head"><div class="eh-title">' + title +
      (en ? '<span>' + en + '</span>' : '') + '</div>' +
      '<div class="eh-sub">' + sub + '</div>' +
      '<div class="eh-big" data-live="' + code + '">—</div>' +
      '<div class="eh-caption">' + caption + '</div></div>';
  }

  function renderMarketList(run) {
    const list = M.MARKETS.slice().sort(function (a, b) {
      return Math.abs(run.marketFinal[b.id]) - Math.abs(run.marketFinal[a.id]);
    });
    return '<div class="rp-head"><h3>市场响应</h3><span>' + list.length + ' 个金融中心 · 按冲击绝对值排序</span></div>' +
      '<div class="market-list">' + list.map(function (m) {
        return '<button class="market-row" data-market="' + m.id + '">' +
          '<span><span class="mr-name">' + m.name + '</span><span class="mr-index">' + m.index + ' · ' + m.region + '</span></span>' +
          miniBar('market:' + m.id) +
          '<span class="mr-val" data-live="market:' + m.id + '">—</span></button>';
      }).join('') + '</div>' +
      '<div class="path-note">点击市场查看当地板块与代表个股；悬停地球上的节点可快速预览指数与因子拆分。</div>';
  }

  function renderMarketDetail(run, m) {
    const mech = M.topMechanisms(run, run.marketContrib[m.id], 2);
    const rows = M.FACTORS.map(function (f) {
      return contribRow(M.CHANNELS[f].name, M.CHANNELS[f].color, 'β ' + (m.beta[f] >= 0 ? '+' : '') + m.beta[f].toFixed(2), 'mc:' + m.id + ':' + f);
    }).join('');
    const sectors = m.sectors.map(function (s, i) {
      const st = M.SECTOR_TYPES[s.type];
      const key = m.id + ':' + i;
      return '<button class="list-row" data-sector="' + i + '">' +
        '<span><span class="lr-name">' + st.name + '</span><span class="lr-meta">' + s.stocks.length + ' 只代表个股 · 板块 β 预设</span></span>' +
        '<span class="lr-val" data-live="sector:' + key + '">—</span></button>';
    }).join('');
    return crumb([{ label: '全部市场', level: 0 }, { label: m.name }]) +
      entityHead(m.name, m.en, m.index + ' · ' + m.region, 'market:' + m.id, '情景完成时的模拟变化；播放中按抵达进度逐步显现') +
      '<div class="block"><h4>影响机制 <span>贡献之和 = 模拟变化（显示值已四舍五入）</span></h4>' +
      '<p class="mech">' + mech.map(function (s) { return esc(s) + '。'; }).join('<br />') + '</p>' +
      '<div class="contrib">' + rows + '</div></div>' +
      '<div class="block"><h4>当地板块 <span>' + m.sectors.length + ' 个</span></h4><div class="list-rows">' + sectors + '</div></div>' +
      '<button class="path-btn" data-path="' + m.id + '">◈ 在地球上高亮这条传导路径</button>' +
      pathLine(run, m);
  }

  function renderSectorDetail(run, m, si) {
    const s = m.sectors[si], st = M.SECTOR_TYPES[s.type], key = m.id + ':' + si;
    const mech = M.topMechanisms(run, run.sectorContrib[key], 2);
    const rows = contribRow('市场联动', '#8ba9bd', '× 0.30', 'sc:' + key + ':market') +
      M.FACTORS.map(function (f) {
        return contribRow(M.CHANNELS[f].name, M.CHANNELS[f].color, 'β ' + (st.beta[f] >= 0 ? '+' : '') + st.beta[f].toFixed(2), 'sc:' + key + ':' + f);
      }).join('');
    const stocks = s.stocks.map(function (stock, ki) {
      return '<button class="list-row" data-stock="' + ki + '">' +
        '<span><span class="lr-name">' + stock.n + '</span><span class="lr-meta">' + stock.t + ' · 主暴露 ' + M.CHANNELS[stock.f].short + '</span></span>' +
        '<span class="lr-val" data-live="stock:' + key + ':' + ki + '">—</span></button>';
    }).join('');
    return crumb([{ label: '全部市场', level: 0 }, { label: m.name, level: 1 }, { label: st.name }]) +
      entityHead(st.name, m.name, m.index + ' 成分板块', 'sector:' + key, '0.30 × 市场变化 + 0.85 × 板块直接暴露') +
      '<div class="block"><h4>影响机制 <span>贡献拆分</span></h4>' +
      '<p class="mech"><b>板块特征：</b>' + st.note + '<br />' + mech.map(function (x) { return esc(x) + '。'; }).join('<br />') + '</p>' +
      '<div class="contrib">' + rows + '</div></div>' +
      '<div class="block"><h4>代表性个股 <span>' + s.stocks.length + ' 只 · 真实名称</span></h4><div class="list-rows">' + stocks + '</div></div>' +
      '<button class="path-btn" data-path="' + m.id + '">◈ 在地球上高亮这条传导路径</button>' +
      pathLine(run, m);
  }

  function renderStockDetail(run, m, si, ki) {
    const s = m.sectors[si], st = M.SECTOR_TYPES[s.type], stock = s.stocks[ki];
    const key = m.id + ':' + si, skey = key + ':' + ki;
    const idio = run.stockContrib[skey].idio;
    const mech = M.mechanismSentence(stock.f, run.amp[stock.f], idio);
    const secondF = M.FACTORS[(M.FACTORS.indexOf(stock.f) + 2) % M.FACTORS.length];
    const parts = [
      { name: '市场联动', code: 'kc:' + skey + ':market', w: '× 0.22', color: '#8ba9bd' },
      { name: '板块传导', code: 'kc:' + skey + ':sector', w: '× 0.58', color: M.CHANNELS[stock.f].color },
      { name: '个股特质', code: 'kc:' + skey + ':idio', w: 'β ' + stock.tilt[stock.f].toFixed(2), color: '#c9b183' }
    ];
    const kv = '<div class="kv-split">' + parts.map(function (p) {
      return '<div class="kv-cell"><span>' + p.name + '</span><strong data-live="' + p.code + '">—</strong></div>';
    }).join('') + '</div>';
    const rows = '<div class="contrib" style="margin-top:12px">' + parts.map(function (p) {
      return contribRow(p.name + ' ' + p.w, p.color, p.w, p.code);
    }).join('') + '</div>';
    return crumb([{ label: '全部市场', level: 0 }, { label: m.name, level: 1 }, { label: st.name, level: 2 }, { label: stock.n }]) +
      entityHead(stock.n, stock.t, m.name + ' · ' + st.name, 'stock:' + skey, '0.22 × 市场 + 0.58 × 板块 + 个股特质暴露') +
      '<div class="block"><h4>影响机制 <span>贡献拆分</span></h4>' +
      '<p class="mech">' + esc(mech) + '。<br />个股特质项 = 强度 × Σ(因子冲击 × 特质 β)：对「' + M.CHANNELS[stock.f].name +
      '」额外暴露 ' + stock.tilt[stock.f].toFixed(2) + '，并对「' + M.CHANNELS[secondF].name + '」设置 ' +
      stock.tilt[secondF].toFixed(2) + ' 的对冲项，合计 ' + M.fmtPct(idio) +
      ' 个百分点。该项用于区分同板块内公司差异，不含随机噪声。</p>' +
      kv + rows + '</div>' +
      '<button class="path-btn" data-path="' + m.id + '">◈ 在地球上高亮这条传导路径</button>' +
      pathLine(run, m);
  }

  function renderDrill() {
    const run = state.run, m = state.path.m ? M.MARKET_BY_ID[state.path.m] : null;
    let html;
    if (state.level === 0 || !m) html = renderMarketList(run);
    else if (state.level === 1) html = renderMarketDetail(run, m);
    else if (state.level === 2) html = renderSectorDetail(run, m, state.path.s);
    else html = renderStockDetail(run, m, state.path.s, state.path.k);
    drill.innerHTML = html;
    drill.scrollTop = 0;
    liveEls = Array.prototype.slice.call(drill.querySelectorAll('[data-live]'));
    barEls = Array.prototype.slice.call(drill.querySelectorAll('[data-bar]'));
    updateLive();
  }

  /* ---------------- 数值随进度更新 ---------------- */
  function liveValue(code) {
    const p = code.split(':'), run = state.run, kind = p[0], mid = p[1];
    const act = M.activation(run, mid, state.t);
    if (kind === 'market') return run.marketFinal[mid] * act;
    if (kind === 'sector') return run.sectorFinal[mid + ':' + p[2]] * act;
    if (kind === 'stock') return run.stockFinal[mid + ':' + p[2] + ':' + p[3]] * act;
    if (kind === 'mc') return run.marketContrib[mid][p[2]] * act;
    if (kind === 'sc') return run.sectorContrib[mid + ':' + p[2]][p[3]] * act;
    if (kind === 'kc') return run.stockContrib[mid + ':' + p[2] + ':' + p[3]][p[4]] * act;
    return 0;
  }

  function updateLive() {
    const scale = Math.max(state.run.maxAbs * 1.55, 0.55);
    for (let i = 0; i < liveEls.length; i++) {
      const el = liveEls[i], v = liveValue(el.dataset.live);
      el.textContent = M.fmtPct(v);
      el.classList.remove('up', 'down', 'flat');
      el.classList.add(M.pctClass(v));
    }
    for (let i = 0; i < barEls.length; i++) {
      const el = barEls[i], v = liveValue(el.dataset.bar);
      const pct = clamp(Math.abs(v) / scale * 100, 0, 100);
      const centered = el.parentElement.classList.contains('mini-bar');
      el.style.width = (centered ? pct / 2 : pct).toFixed(1) + '%';
      el.style.background = v >= 0 ? 'var(--up)' : 'var(--down)';
      if (centered) { el.classList.toggle('up', v >= 0); el.classList.toggle('down', v < 0); }
    }
  }

  /* ---------------- 情景与选择 ---------------- */
  function syncSelection() {
    globe.setSelection(state.level > 0 && state.path.m ? state.path.m : null);
  }

  function applyScenario(id, sign, intensity, opts) {
    const o = opts || {};
    state.scenarioId = id;
    state.sign = sign === -1 ? -1 : 1;
    state.intensity = clamp(intensity, 0.35, 2.0);
    state.run = M.buildRun(id, state.sign, state.intensity);
    state.t = 0;
    state.playing = o.pause ? false : true;
    state.level = 0;
    state.path = { m: null, s: null, k: null };
    globe.setRun(state.run);
    syncSelection();
    globe.resetView();
    $('#intensity').value = Math.round(state.intensity * 100);
    $('#intensityVal').textContent = '×' + state.intensity.toFixed(2);
    $('#hudScenario').textContent = state.run.scenario.name + ' · ' + (state.sign === 1 ? state.run.scenario.baseLabel : state.run.scenario.reverseLabel);
    renderScenarioList();
    renderScenarioDetail();
    renderDrill();
    updateTransportUI();
    if (o.toast) toast(o.toast);
  }

  function selectMarket(id) {
    const changed = state.path.m !== id;
    state.path = { m: id, s: null, k: null };
    state.level = 1;
    renderDrill(); syncSelection();
    if (changed) globe.focusOn(id);
  }
  function selectSector(i) {
    state.path.s = i; state.path.k = null; state.level = 2;
    renderDrill(); syncSelection();
  }
  function selectStock(i) {
    state.path.k = i; state.level = 3;
    renderDrill(); syncSelection();
  }
  function goLevel(l) {
    state.level = l;
    if (l === 0) { state.path = { m: null, s: null, k: null }; syncSelection(); globe.resetView(); }
    else if (l === 1) { state.path.s = null; state.path.k = null; }
    else if (l === 2) { state.path.k = null; }
    renderDrill();
  }

  /* ---------------- 自然语言识别 ---------------- */
  function parseAndShow() {
    const text = $('#scenarioInput').value.trim();
    if (!text) { $('#scenarioInput').focus(); return; }
    const res = M.parseScenario(text);
    state.pending = res.ok ? res : null;
    const box = $('#recognition');
    box.hidden = false;
    if (!res.ok) {
      box.innerHTML = '<div class="rc-title"><i></i>未能识别情景</div>' +
        '<div class="rc-evidence">' + esc(res.hint) + '</div>' +
        '<div class="rc-actions">' + (res.examples || []).map(function (e) {
          return '<button class="chip" data-text="' + esc(e) + '">' + esc(e) + '</button>';
        }).join('') + '<span class="rc-note">仅支持预设范围内的本地规则解析</span></div>';
      return;
    }
    box.innerHTML = '<div class="rc-title"><i></i>识别结果 · 请确认后运行</div>' +
      '<div class="rc-grid">' +
      '<div class="rc-cell"><span>事件</span><strong>' + esc(res.eventName) + '</strong></div>' +
      '<div class="rc-cell"><span>方向</span><strong>' + esc(res.direction) + '</strong></div>' +
      '<div class="rc-cell"><span>幅度</span><strong class="accent">×' + res.intensity.toFixed(2) + '</strong></div></div>' +
      '<div class="rc-evidence"><em>预设情景</em> ' + esc(res.label) + '　<em>幅度依据</em> ' + esc(res.magnitude) +
      '<br /><em>匹配依据</em> ' + res.evidence.map(function (e) { return '<span class="rc-key">' + esc(e) + '</span>'; }).join('') +
      '<br />' + esc(res.note) + '</div>' +
      '<div class="rc-actions"><button class="rc-run" data-run="1">▶ 运行该情景</button>' +
      '<button class="rc-cancel" data-cancel="1">取消</button>' +
      '<span class="rc-note">本地规则 · 无联网请求</span></div>';
  }

  function runPending() {
    const r = state.pending;
    if (!r) return;
    $('#recognition').hidden = true;
    applyScenario(r.scenarioId, r.sign, r.intensity, { toast: '已运行：' + r.label + '（强度 ×' + r.intensity.toFixed(2) + '）' });
    state.pending = null;
  }

  /* ---------------- 播放控制 ---------------- */
  function updateTransportUI() {
    const t = state.t;
    $('#timeNow').textContent = 'T+' + (t * DURATION).toFixed(1).padStart(4, '0') + 's';
    $('#progressPct').textContent = Math.round(t * 100) + '%';
    $('#progress').value = Math.round(t * 1000);
    $('#progress').style.setProperty('--pct', (t * 100).toFixed(1) + '%');
    const ph = phaseOf(t);
    $('#phaseLabel').textContent = ph;
    $('#hudPhase').textContent = ph;
    const btn = $('#playBtn');
    if (prevPlaying !== state.playing) {
      btn.innerHTML = state.playing ? '<span class="ico-pause"></span>' : '<span class="ico-play"></span>';
      btn.title = state.playing ? '暂停' : '播放';
      prevPlaying = state.playing;
    }
  }

  function toast(msg) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast'; el.className = 'toast';
      $('#stage').appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    $('#scenarioList').addEventListener('click', function (e) {
      const b = e.target.closest('[data-sc]');
      if (b) applyScenario(b.dataset.sc, 1, state.intensity, { toast: '已切换情景：' + M.SCENARIO_BY_ID[b.dataset.sc].name });
    });

    $('#parseBtn').addEventListener('click', parseAndShow);
    $('#scenarioInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); if (!$('#recognition').hidden && state.pending) runPending(); else parseAndShow(); }
      if (e.key === 'Escape') $('#recognition').hidden = true;
    });
    $('#examples').addEventListener('click', function (e) {
      const b = e.target.closest('[data-text]');
      if (b) { $('#scenarioInput').value = b.dataset.text; parseAndShow(); }
    });
    $('#recognition').addEventListener('click', function (e) {
      if (e.target.closest('[data-run]')) runPending();
      else if (e.target.closest('[data-cancel]')) { $('#recognition').hidden = true; state.pending = null; }
      else if (e.target.closest('[data-text]')) {
        $('#scenarioInput').value = e.target.closest('[data-text]').dataset.text;
        parseAndShow();
      }
    });

    drill.addEventListener('click', function (e) {
      const t = e.target;
      const mk = t.closest('[data-market]');
      if (mk) { selectMarket(mk.dataset.market); return; }
      const se = t.closest('[data-sector]');
      if (se) { selectSector(parseInt(se.dataset.sector, 10)); return; }
      const st = t.closest('[data-stock]');
      if (st) { selectStock(parseInt(st.dataset.stock, 10)); return; }
      const bk = t.closest('[data-back]');
      if (bk) { goLevel(parseInt(bk.dataset.back, 10)); return; }
      const pa = t.closest('[data-path]');
      if (pa) {
        globe.focusOn(pa.dataset.path);
        syncSelection();
        toast('已高亮：事件源 → ' + M.MARKET_BY_ID[pa.dataset.path].name + ' 的传导路径');
      }
    });

    $('#playBtn').addEventListener('click', function () {
      if (state.t >= 1) state.t = 0;
      state.playing = !state.playing;
      updateTransportUI();
    });
    $('#replayBtn').addEventListener('click', function () {
      state.t = 0; state.playing = true; updateTransportUI();
    });
    $('#progress').addEventListener('input', function (e) {
      state.t = clamp(parseInt(e.target.value, 10) / 1000, 0, 1);
      state.playing = false;
      updateTransportUI(); updateLive();
    });
    $('#intensity').addEventListener('input', function (e) {
      state.intensity = clamp(parseInt(e.target.value, 10) / 100, 0.35, 2.0);
      $('#intensityVal').textContent = '×' + state.intensity.toFixed(2);
      state.run = M.buildRun(state.scenarioId, state.sign, state.intensity);
      globe.setRun(state.run);
      renderScenarioDetail(); renderDrill();
    });
    $('#speedSeg').addEventListener('click', function (e) {
      const b = e.target.closest('[data-speed]');
      if (!b) return;
      state.speed = parseFloat(b.dataset.speed);
      Array.prototype.forEach.call(this.querySelectorAll('button'), function (x) { x.classList.toggle('active', x === b); });
    });

    $('#zoomIn').addEventListener('click', function () { globe.targetZoom = clamp(globe.targetZoom - 0.4, 1.85, 4.8); });
    $('#zoomOut').addEventListener('click', function () { globe.targetZoom = clamp(globe.targetZoom + 0.4, 1.85, 4.8); });
    $('#resetView').addEventListener('click', function () { goLevel(0); toast('已重置视角与选择'); });

    const modal = $('#modelModal');
    $('#modelBtn').addEventListener('click', function () { modal.hidden = false; });
    modal.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) modal.hidden = true; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') modal.hidden = true; });
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    globe = new window.GlobeView($('#stage'), $('#labels'), {
      onSelect: function (id) { selectMarket(id); },
      onHover: function (id) { state.hovered = id; }
    });
    renderLegend();
    bind();
    applyScenario('ratecut', 1, 1);
    let last = performance.now();
    function frame(now) {
      const dt = Math.min((now - last) / 1000, 0.06);
      last = now;
      if (state.playing) {
        state.t += dt / DURATION * state.speed;
        if (state.t >= 1) { state.t = 1; state.playing = false; }
      }
      globe.setHover(state.hovered);
      globe.update(state.t, dt, state);
      updateLive();
      updateTransportUI();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
