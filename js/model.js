/* ============================================================
   全球市场传导地球 — 情景模型层
   所有数值均为「透明、可解释的预设情景模拟」，不是实时行情。
   模型：market = 强度 × Σ(因子冲击 × 市场 β)
         sector = 0.30 × market + 0.85 × 强度 × Σ(因子冲击 × 板块 β)
         stock  = 0.22 × market + 0.58 × sector + 强度 × Σ(因子冲击 × 个股特质 β)
   ============================================================ */
(function () {
  'use strict';

  const FACTORS = ['rate', 'commodity', 'tech', 'trade'];

  const CHANNELS = {
    rate:      { id: 'rate',      name: '利率与流动性',   short: '利率', color: '#7d9fc4', desc: '贴现率、美元流动性与风险偏好' },
    commodity: { id: 'commodity', name: '大宗商品与通胀', short: '商品', color: '#9a90b8', desc: '能源与原材料价格、通胀预期' },
    tech:      { id: 'tech',      name: '科技与资本开支', short: '科技', color: '#6fb6a3', desc: '算力投资、半导体与成长股估值' },
    trade:     { id: 'trade',     name: '贸易与供应链',   short: '贸易', color: '#c9b183', desc: '关税、运价与跨境供应链成本' }
  };

  const SECTOR_TYPES = {
    tech:       { name: '科技与半导体',   beta: { rate: 0.70, commodity: -0.10, tech: 1.50, trade: -0.50 }, note: '估值对贴现率敏感，资本开支与算力需求是主要驱动。' },
    fin:        { name: '银行与金融',     beta: { rate: 1.00, commodity: 0.00,  tech: 0.25, trade: -0.25 }, note: '利差、信用周期与跨境资金流决定盈利预期。' },
    energy:     { name: '能源与油气',     beta: { rate: 0.15, commodity: 1.40,  tech: 0.05, trade: -0.35 }, note: '商品价格直接传导至上游利润，成本端受运价影响。' },
    industrial: { name: '工业与高端制造', beta: { rate: 0.40, commodity: 0.35,  tech: 0.45, trade: -0.90 }, note: '全球订单与零部件跨境流转使其对贸易成本高度敏感。' },
    consumer:   { name: '消费与食品',     beta: { rate: 0.55, commodity: -0.35, tech: 0.25, trade: -0.50 }, note: '输入性通胀与居民实际购买力是主要变量。' },
    materials:  { name: '原材料与矿业',   beta: { rate: 0.30, commodity: 1.20,  tech: 0.10, trade: -0.70 }, note: '大宗价格与海运成本共同决定盈利弹性。' },
    health:     { name: '医药与医疗',     beta: { rate: 0.45, commodity: -0.10, tech: 0.40, trade: -0.20 }, note: '防御属性较强，主要受估值与融资条件影响。' },
    realestate: { name: '地产与基建',     beta: { rate: 1.25, commodity: -0.10, tech: 0.05, trade: -0.20 }, note: '融资成本与长端利率是核心定价变量。' },
    transport:  { name: '航运与运输',     beta: { rate: 0.30, commodity: 0.70,  tech: 0.15, trade: -1.10 }, note: '燃油与航线成本、贸易量变化直接冲击运价与毛利。' },
    auto:       { name: '汽车与零部件',   beta: { rate: 0.60, commodity: 0.30,  tech: 0.70, trade: -1.00 }, note: '跨境供应链长、关税敏感，同时受智能化资本开支拉动。' }
  };

  // 个股：[中文名, 代码, 主暴露因子]
  function S(type, stocks) {
    return { type: type, stocks: stocks.map(function (s) { return { n: s[0], t: s[1], f: s[2] }; }) };
  }

  const MARKETS = [
    { id: 'nyc', name: '纽约', en: 'New York', lat: 40.71, lon: -74.01, index: '标普 500 指数', region: '北美', primary: 'rate',
      beta: { rate: 0.85, commodity: 0.05, tech: 0.75, trade: -0.35 },
      sectors: [
        S('tech',    [['苹果', 'AAPL', 'tech'], ['英伟达', 'NVDA', 'tech'], ['微软', 'MSFT', 'tech']]),
        S('fin',     [['摩根大通', 'JPM', 'rate'], ['高盛', 'GS', 'rate']]),
        S('energy',  [['埃克森美孚', 'XOM', 'commodity']])
      ] },
    { id: 'lon', name: '伦敦', en: 'London', lat: 51.51, lon: -0.13, index: '富时 100 指数', region: '欧洲', primary: 'rate',
      beta: { rate: 0.55, commodity: 0.55, tech: 0.20, trade: -0.40 },
      sectors: [
        S('fin',    [['汇丰控股', 'HSBA.L', 'rate'], ['巴克莱', 'BARC.L', 'rate']]),
        S('energy', [['壳牌', 'SHEL.L', 'commodity'], ['英国石油', 'BP.L', 'commodity']]),
        S('health', [['阿斯利康', 'AZN.L', 'tech'], ['葛兰素史克', 'GSK.L', 'tech']])
      ] },
    { id: 'fra', name: '法兰克福', en: 'Frankfurt', lat: 50.11, lon: 8.68, index: 'DAX 指数', region: '欧洲', primary: 'trade',
      beta: { rate: 0.70, commodity: 0.15, tech: 0.45, trade: -0.85 },
      sectors: [
        S('industrial', [['西门子', 'SIE.DE', 'tech']]),
        S('auto',       [['宝马', 'BMW.DE', 'trade'], ['梅赛德斯-奔驰', 'MBG.DE', 'trade']]),
        S('fin',        [['德意志银行', 'DBK.DE', 'rate'], ['安联保险', 'ALV.DE', 'rate']])
      ] },
    { id: 'tor', name: '多伦多', en: 'Toronto', lat: 43.65, lon: -79.38, index: 'S&P/TSX 综合指数', region: '北美', primary: 'commodity',
      beta: { rate: 0.70, commodity: 0.85, tech: 0.20, trade: -0.45 },
      sectors: [
        S('energy',    [['加拿大自然资源', 'CNQ.TO', 'commodity'], ['森科能源', 'SU.TO', 'commodity']]),
        S('fin',       [['加拿大皇家银行', 'RY.TO', 'rate'], ['道明银行', 'TD.TO', 'rate']]),
        S('materials', [['巴里克黄金', 'ABX.TO', 'commodity']])
      ] },
    { id: 'tky', name: '东京', en: 'Tokyo', lat: 35.68, lon: 139.69, index: '日经 225 指数', region: '亚太', primary: 'tech',
      beta: { rate: 0.55, commodity: -0.35, tech: 0.95, trade: -0.75 },
      sectors: [
        S('tech', [['东京电子', '8035.T', 'tech'], ['索尼集团', '6758.T', 'tech']]),
        S('auto', [['丰田汽车', '7203.T', 'trade'], ['本田技研', '7267.T', 'trade']]),
        S('fin',  [['三菱日联金融', '8306.T', 'rate']])
      ] },
    { id: 'hkg', name: '中国香港', en: 'Hong Kong, China', lat: 22.32, lon: 114.17, index: '恒生指数', region: '亚太', primary: 'trade',
      beta: { rate: 0.75, commodity: -0.15, tech: 0.70, trade: -0.90 },
      sectors: [
        S('tech',       [['腾讯控股', '0700.HK', 'tech'], ['阿里巴巴-SW', '9988.HK', 'tech']]),
        S('fin',        [['汇丰控股', '0005.HK', 'rate'], ['友邦保险', '1299.HK', 'rate']]),
        S('realestate', [['新鸿基地产', '0016.HK', 'rate']])
      ] },
    { id: 'sha', name: '上海', en: 'Shanghai', lat: 31.23, lon: 121.47, index: '上证综合指数', region: '亚太', primary: 'trade',
      beta: { rate: 0.60, commodity: 0.10, tech: 0.55, trade: -0.70 },
      sectors: [
        S('fin',      [['工商银行', '601398.SS', 'rate'], ['招商银行', '600036.SS', 'rate']]),
        S('energy',   [['中国石化', '600028.SS', 'commodity'], ['中国石油', '601857.SS', 'commodity']]),
        S('consumer', [['贵州茅台', '600519.SS', 'trade'], ['伊利股份', '600887.SS', 'trade']])
      ] },
    { id: 'sgp', name: '新加坡', en: 'Singapore', lat: 1.35, lon: 103.82, index: '海峡时报指数', region: '亚太', primary: 'trade',
      beta: { rate: 0.70, commodity: 0.20, tech: 0.35, trade: -1.05 },
      sectors: [
        S('fin',        [['星展集团', 'D05.SI', 'rate'], ['大华银行', 'U11.SI', 'rate']]),
        S('transport',  [['新加坡航空', 'C6L.SI', 'trade'], ['康福德高', 'C52.SI', 'trade']]),
        S('industrial', [['胜科工业', 'U96.SI', 'trade'], ['新科工程', 'S63.SI', 'tech']])
      ] },
    { id: 'bom', name: '孟买', en: 'Mumbai', lat: 19.08, lon: 72.88, index: 'BSE SENSEX 指数', region: '南亚', primary: 'tech',
      beta: { rate: 0.65, commodity: -0.45, tech: 0.55, trade: -0.55 },
      sectors: [
        S('tech',   [['塔塔咨询服务', 'TCS.NS', 'tech'], ['印孚瑟斯', 'INFY.NS', 'tech']]),
        S('fin',    [['HDFC 银行', 'HDB', 'rate'], ['ICICI 银行', 'IBN', 'rate']]),
        S('energy', [['瑞来斯实业', 'RELIANCE.NS', 'commodity']])
      ] },
    { id: 'syd', name: '悉尼', en: 'Sydney', lat: -33.87, lon: 151.21, index: 'S&P/ASX 200 指数', region: '大洋洲', primary: 'commodity',
      beta: { rate: 0.60, commodity: 0.90, tech: 0.20, trade: -0.60 },
      sectors: [
        S('materials', [['必和必拓', 'BHP.AX', 'commodity'], ['力拓', 'RIO.AX', 'commodity']]),
        S('fin',       [['澳洲联邦银行', 'CBA.AX', 'rate'], ['西太平洋银行', 'WBC.AX', 'rate']]),
        S('energy',    [['伍德赛德能源', 'WDS.AX', 'commodity']])
      ] },
    { id: 'sao', name: '圣保罗', en: 'São Paulo', lat: -23.55, lon: -46.63, index: 'Ibovespa 指数', region: '拉美', primary: 'commodity',
      beta: { rate: 0.75, commodity: 0.95, tech: 0.15, trade: -0.55 },
      sectors: [
        S('materials', [['淡水河谷', 'VALE', 'commodity']]),
        S('energy',    [['巴西国家石油', 'PBR', 'commodity']]),
        S('fin',       [['伊塔乌联合银行', 'ITUB', 'rate']])
      ] },
    { id: 'dxb', name: '迪拜', en: 'Dubai', lat: 25.20, lon: 55.27, index: 'DFM 综合指数', region: '中东', primary: 'commodity',
      beta: { rate: 0.45, commodity: 1.05, tech: 0.15, trade: -0.50 },
      sectors: [
        S('fin',        [['迪拜伊斯兰银行', 'DIB.AE', 'rate'], ['阿联酋国民银行', 'ENBD.AE', 'rate']]),
        S('realestate', [['伊玛尔地产', 'EMAAR.AE', 'rate']]),
        S('transport',  [['迪拜环球港务', 'DPW', 'trade']])
      ] },
    { id: 'sel', name: '首尔', en: 'Seoul', lat: 37.57, lon: 126.98, index: 'KOSPI 指数', region: '亚太', primary: 'tech',
      beta: { rate: 0.60, commodity: -0.20, tech: 1.05, trade: -0.95 },
      sectors: [
        S('tech', [['三星电子', '005930.KS', 'tech'], ['SK 海力士', '000660.KS', 'tech']]),
        S('auto', [['现代汽车', '005380.KS', 'trade'], ['起亚', '000270.KS', 'trade']]),
        S('fin',  [['新韩金融', '055550.KS', 'rate']])
      ] }
  ];

  const MARKET_BY_ID = {};
  MARKETS.forEach(function (m) { MARKET_BY_ID[m.id] = m; });

  /* ---------------- 预设情景 ---------------- */
  const SCENARIOS = [
    {
      id: 'ratecut', name: '主要央行降息', tag: '货币政策', lead: 'rate',
      baseLabel: '降息 50bp', reverseLabel: '加息 / 政策紧缩',
      source: { name: '美联储 · 华盛顿', short: '华盛顿', lat: 38.89, lon: -77.01 },
      headline: '政策利率下调，全球贴现率与美元流动性同步重定价',
      description: '宽松信号先经利率与流动性渠道推升风险资产估值，随后通过美元走弱、跨境资本再配置扩散到亚太与新兴市场。成长板块弹性最大，能源与资源型市场响应相对温和。',
      amp: { rate: 1.00, commodity: 0.25, tech: 0.55, trade: 0.10 },
      ref: 50, unit: 'bp', numericUnit: 'bp'
    },
    {
      id: 'oil', name: '油价变化', tag: '大宗商品', lead: 'commodity',
      baseLabel: '布伦特原油上涨 20%', reverseLabel: '油价下跌 / 供给宽松',
      source: { name: '霍尔木兹海峡 · 原油定价', short: '波斯湾', lat: 26.57, lon: 56.25 },
      headline: '原油供给冲击，能源价格沿通胀与成本链条再定价',
      description: '油价上行先抬升产油国与能源板块盈利，同时通过通胀预期推高长端利率、压缩运输与制造利润。能源出口型市场受益，能源进口型制造经济体承压；方向反转时系数整体取反。',
      amp: { rate: -0.45, commodity: 1.00, tech: -0.20, trade: -0.55 },
      ref: 20, unit: '%', numericUnit: '%'
    },
    {
      id: 'ai', name: 'AI 投资扩张', tag: '产业资本', lead: 'tech',
      baseLabel: '全球 AI 资本开支 +30%', reverseLabel: '资本开支收缩 / 投资退潮',
      source: { name: '硅谷 · 圣何塞', short: '硅谷', lat: 37.33, lon: -121.89 },
      headline: '算力与数据中心资本开支上修，科技产业链共振',
      description: '超大规模厂商上调资本开支，先拉动半导体、服务器与电力设备，再经设备贸易与铜、电力等上游需求扩散。科技权重高的市场弹性最大，同时资金需求对利率形成轻微上行压力。',
      amp: { rate: -0.15, commodity: 0.30, tech: 1.00, trade: 0.25 },
      ref: 30, unit: '%', numericUnit: '%'
    },
    {
      id: 'trade', name: '贸易成本变化', tag: '全球贸易', lead: 'trade',
      baseLabel: '关税与航运成本 +10%', reverseLabel: '关税缓和 / 成本回落',
      source: { name: '马六甲海峡 · 主干航线', short: '马六甲', lat: 2.50, lon: 101.30 },
      headline: '关税与跨境物流成本抬升，供应链密集型市场首当其冲',
      description: '贸易成本上升直接压缩出口制造、汽车与航运板块毛利，并通过通胀与政策不确定性压制估值。枢纽型与外向型经济体响应最强，内需与资源型市场相对抗跌。',
      amp: { rate: -0.20, commodity: 0.20, tech: -0.30, trade: 1.00 },
      ref: 10, unit: '%', numericUnit: '%'
    }
  ];
  const SCENARIO_BY_ID = {};
  SCENARIOS.forEach(function (s) { SCENARIO_BY_ID[s.id] = s; });

  /* ---------------- 传导拓扑（树，路径唯一） ---------------- */
  const TOPOLOGY = [
    { to: 'nyc', from: 'src', hop: 1 },
    { to: 'lon', from: 'src', hop: 1 },
    { to: 'tky', from: 'src', hop: 1 },
    { to: 'tor', from: 'nyc', hop: 2 },
    { to: 'sao', from: 'nyc', hop: 2 },
    { to: 'fra', from: 'lon', hop: 2 },
    { to: 'dxb', from: 'lon', hop: 2 },
    { to: 'bom', from: 'lon', hop: 2 },
    { to: 'sel', from: 'tky', hop: 2 },
    { to: 'hkg', from: 'tky', hop: 2 },
    { to: 'sha', from: 'hkg', hop: 3 },
    { to: 'sgp', from: 'hkg', hop: 3 },
    { to: 'syd', from: 'sgp', hop: 4 }
  ];
  const HOP_TIME = {
    1: { t0: 0.04, t1: 0.26 },
    2: { t0: 0.26, t1: 0.50 },
    3: { t0: 0.50, t1: 0.70 },
    4: { t0: 0.70, t1: 0.84 }
  };
  // 每条二阶以上连线的结构性渠道，保证四种渠道在任意情景下都有可见路径
  const LINK_CHANNEL = {
    tor: 'commodity', sao: 'commodity', fra: 'trade', dxb: 'commodity',
    bom: 'tech', sel: 'tech', hkg: 'trade', sha: 'rate', sgp: 'trade', syd: 'commodity'
  };
  const LINK_BY_TO = {};
  TOPOLOGY.forEach(function (l) { LINK_BY_TO[l.to] = l; });

  /* ---------------- 工具 ---------------- */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 100000) / 100000;
  }
  function fmtPct(v, digits) {
    const d = digits === undefined ? 2 : digits;
    if (!isFinite(v)) return '—';
    const s = Math.abs(v).toFixed(d);
    return (v > 0.0005 ? '+' : v < -0.0005 ? '−' : '') + s + '%';
  }
  function pctClass(v) { return v > 0.0005 ? 'up' : v < -0.0005 ? 'down' : 'flat'; }
  function dot(amp, beta) {
    let s = 0;
    for (let i = 0; i < FACTORS.length; i++) s += amp[FACTORS[i]] * beta[FACTORS[i]];
    return s;
  }

  // 个股特质暴露：对主因子的额外 β（固定种子，完全可复现）
  function tiltOf(stock) {
    const t = {};
    FACTORS.forEach(function (f) { t[f] = 0; });
    t[stock.f] = +(0.25 + hash(stock.t) * 0.50).toFixed(2);
    const second = FACTORS[(FACTORS.indexOf(stock.f) + 2) % FACTORS.length];
    t[second] = -0.10;
    return t;
  }
  MARKETS.forEach(function (m) {
    m.sectors.forEach(function (s) { s.stocks.forEach(function (st) { st.tilt = tiltOf(st); }); });
  });

  /* ---------------- 构建一次情景运行 ---------------- */
  function buildRun(scenarioId, sign, intensity) {
    const sc = SCENARIO_BY_ID[scenarioId] || SCENARIOS[0];
    const sgn = sign === -1 ? -1 : 1;
    const k = clamp(intensity, 0.35, 2.0);
    const amp = {};
    FACTORS.forEach(function (f) { amp[f] = sc.amp[f] * sgn; });

    const marketFinal = {};
    const marketContrib = {};
    const sectorFinal = {};
    const sectorContrib = {};
    const stockFinal = {};
    const stockContrib = {};

    MARKETS.forEach(function (m) {
      const mc = {};
      FACTORS.forEach(function (f) { mc[f] = k * amp[f] * m.beta[f]; });
      const mv = FACTORS.reduce(function (a, f) { return a + mc[f]; }, 0);
      marketFinal[m.id] = mv;
      marketContrib[m.id] = mc;
      m.sectors.forEach(function (s, si) {
        const st = SECTOR_TYPES[s.type];
        const sc2 = { market: 0.30 * mv };
        FACTORS.forEach(function (f) { sc2[f] = 0.85 * k * amp[f] * st.beta[f]; });
        const sv = 0.30 * mv + 0.85 * k * dot(amp, st.beta);
        const key = m.id + ':' + si;
        sectorFinal[key] = sv;
        sectorContrib[key] = sc2;
        s.stocks.forEach(function (stock, ki) {
          const idio = k * dot(amp, stock.tilt);
          const cc = { market: 0.22 * mv, sector: 0.58 * sv, idio: idio };
          const skey = key + ':' + ki;
          stockFinal[skey] = cc.market + cc.sector + cc.idio;
          stockContrib[skey] = cc;
        });
      });
    });

    // 连线：按 hop 决定出发/到达时间，按渠道决定颜色，按影响决定粗细
    const maxAbs = Math.max.apply(null, MARKETS.map(function (m) { return Math.abs(marketFinal[m.id]); })) || 1;
    const links = TOPOLOGY.map(function (l) {
      const ht = HOP_TIME[l.hop];
      const j = (hash(l.to + sc.id) - 0.5) * 0.055;
      const channel = l.hop === 1 || hash(l.to + 'ch') > 0.74 ? sc.lead : (LINK_CHANNEL[l.to] || MARKET_BY_ID[l.to].primary);
      const strength = clamp(Math.abs(marketFinal[l.to]) / maxAbs, 0.16, 1);
      return {
        from: l.from, to: l.to, hop: l.hop, channel: channel,
        t0: ht.t0 + j * 0.4, t1: ht.t1 + j,
        strength: strength,
        color: CHANNELS[channel].color
      };
    });
    const linkByTo = {};
    links.forEach(function (l) { linkByTo[l.to] = l; });

    return {
      scenario: sc, sign: sgn, intensity: k, amp: amp,
      marketFinal: marketFinal, marketContrib: marketContrib,
      sectorFinal: sectorFinal, sectorContrib: sectorContrib,
      stockFinal: stockFinal, stockContrib: stockContrib,
      links: links, linkByTo: linkByTo, maxAbs: maxAbs
    };
  }

  // 市场响应进度：光点抵达后才逐步显现
  function activation(run, marketId, t) {
    const l = run.linkByTo[marketId];
    if (!l) return 1;
    return smoothstep(l.t1 - 0.015, l.t1 + 0.13, t);
  }
  function marketAt(run, id, t) { return run.marketFinal[id] * activation(run, id, t); }
  function sectorAt(run, key, marketId, t) { return run.sectorFinal[key] * activation(run, marketId, t); }
  function stockAt(run, key, marketId, t) { return run.stockFinal[key] * activation(run, marketId, t); }

  // 从事件源到某市场的唯一路径（用于高亮）
  function pathTo(run, marketId) {
    const out = [];
    let cur = marketId;
    let guard = 0;
    while (cur && cur !== 'src' && guard++ < 12) {
      const l = run.linkByTo[cur];
      if (!l) break;
      out.unshift(l);
      cur = l.from;
    }
    return out;
  }

  /* ---------------- 机制文案 ---------------- */
  function factorPhrase(f, amp) {
    const positive = amp >= 0;
    switch (f) {
      case 'rate':      return positive ? '流动性宽松、贴现率下行' : '流动性收紧、贴现率上行';
      case 'commodity': return positive ? '大宗价格与通胀预期抬升' : '大宗价格与通胀预期回落';
      case 'tech':      return positive ? '科技资本开支与算力需求扩张' : '科技资本开支与算力需求收缩';
      case 'trade':     return positive ? '贸易与供应链成本上升' : '贸易与供应链成本回落';
    }
    return '';
  }
  function mechanismSentence(f, amp, contribution) {
    const ch = CHANNELS[f];
    const verb = contribution >= 0 ? '贡献' : '拖累';
    return factorPhrase(f, amp) + '，经「' + ch.desc + '」渠道' + verb + ' ' + Math.abs(contribution).toFixed(2) + ' 个百分点';
  }
  function topMechanisms(run, contributions, limit) {
    const arr = FACTORS.map(function (f) { return { f: f, v: contributions[f] || 0 }; });
    arr.sort(function (a, b) { return Math.abs(b.v) - Math.abs(a.v); });
    return arr.slice(0, limit || 2).map(function (a) {
      return mechanismSentence(a.f, run.amp[a.f], a.v);
    });
  }

  /* ---------------- 本地规则自然语言解析（有限范围） ---------------- */
  const RULES = [
    {
      id: 'ratecut', re: /降息|减息|下调利率|降低利率|降利率|宽松|降准|量化宽松|联储|美联储|fed\s*cut|rate\s*cut|政策利率/i,
      pos: /降息|减息|下调|降低|宽松|降准|cut|鸽派/i,
      neg: /加息|升息|上调利率|提高利率|紧缩|鹰派|tighten|hike/i,
      noun: '利率情景', ref: 50, unit: 'bp'
    },
    {
      id: 'oil', re: /油价|原油|石油|布伦特|wti|opec|欧佩克|产油|能源价格/i,
      pos: /上涨|攀升|走高|冲高|暴涨|飙升|大涨|供给中断|减产|冲击/i,
      neg: /下跌|回落|走低|暴跌|下滑|大跌|增产|供给宽松/i,
      noun: '原油情景', ref: 20, unit: '%'
    },
    {
      id: 'ai', re: /ai|人工智能|算力|资本开支|数据中心|gpu|芯片投资|科技投资|半导体投资|大模型/i,
      pos: /扩张|加码|增加|加大|提速|上修|热潮|激增|投入/i,
      neg: /收缩|削减|放缓|退潮|泡沫破裂|砍单|下修|缩减/i,
      noun: 'AI 投资情景', ref: 30, unit: '%'
    },
    {
      id: 'trade', re: /关税|贸易|航运|供应链|物流成本|贸易成本|运价|出口管制|贸易摩擦|脱钩/i,
      pos: /上升|提高|加征|增加|抬升|摩擦|壁垒|中断|加税|恶化/i,
      neg: /下降|降低|取消|缓和|减免|回落|改善|达成协议/i,
      noun: '贸易成本情景', ref: 10, unit: '%'
    }
  ];
  const MAGNITUDE = [
    { re: /极端|超级|史诗|历史级|翻倍/, v: 2.0, label: '极端' },
    { re: /大幅|剧烈|激进|猛烈|暴涨|暴跌|显著加码|强劲/, v: 1.5, label: '大幅' },
    { re: /小幅|温和|轻微|略|有限|边际/, v: 0.65, label: '小幅' }
  ];

  function parseScenario(text) {
    const raw = (text || '').trim();
    if (!raw) return { ok: false, hint: '请输入一句情景描述，例如「美联储大幅降息 50bp」。' };
    const lower = raw.toLowerCase();

    let rule = null, match = null;
    for (let i = 0; i < RULES.length; i++) {
      const m = lower.match(RULES[i].re);
      if (m) { rule = RULES[i]; match = m[0]; break; }
    }
    if (!rule) {
      return {
        ok: false,
        hint: '未识别到预设事件。目前支持：降息 / 加息、油价涨跌、AI 投资扩张 / 收缩、贸易成本上升 / 下降。',
        examples: ['美联储降息 50bp', '油价上涨 25%', 'AI 资本开支大幅扩张', '关税小幅上升']
      };
    }
    const sc = SCENARIO_BY_ID[rule.id];
    let sign = 1;
    const negHit = lower.match(rule.neg);
    const posHit = lower.match(rule.pos);
    if (negHit && (!posHit || negHit.index <= posHit.index)) sign = -1;

    // 数字幅度优先
    let intensity = 1.0, magnitudeText = '默认基准幅度', evidence = [match];
    const numMatch = lower.match(/(\d+(?:\.\d+)?)\s*(bp|个?基点|％|%|百分点)/);
    if (numMatch) {
      const val = parseFloat(numMatch[1]);
      const unit = /bp|基点/.test(numMatch[2]) ? 'bp' : '%';
      intensity = clamp(val / rule.ref, 0.35, 2.0);
      magnitudeText = val + unit + '（基准 ' + rule.ref + unit + '）';
      evidence.push(numMatch[0]);
    } else {
      for (let i = 0; i < MAGNITUDE.length; i++) {
        const m = lower.match(MAGNITUDE[i].re);
        if (m) {
          intensity = MAGNITUDE[i].v;
          magnitudeText = MAGNITUDE[i].label + '（关键词「' + m[0] + '」）';
          evidence.push(m[0]);
          break;
        }
      }
    }
    if (negHit) evidence.push(negHit[0]); else if (posHit) evidence.push(posHit[0]);

    const dirWord = sign === 1 ? '正向 / 基准方向' : '反向';
    const label = (sign === 1 ? sc.baseLabel : sc.reverseLabel);
    return {
      ok: true, scenarioId: rule.id, sign: sign, intensity: +intensity.toFixed(2),
      eventName: sc.name, direction: dirWord, magnitude: magnitudeText,
      label: label, evidence: evidence,
      note: '将调用「' + sc.name + '」预设传导模型' + (sign === -1 ? '，因子冲击系数整体取反' : '') + '，冲击强度 ×' + intensity.toFixed(2) + '。'
    };
  }

  window.MODEL = {
    FACTORS: FACTORS, CHANNELS: CHANNELS, SECTOR_TYPES: SECTOR_TYPES,
    MARKETS: MARKETS, MARKET_BY_ID: MARKET_BY_ID,
    SCENARIOS: SCENARIOS, SCENARIO_BY_ID: SCENARIO_BY_ID,
    TOPOLOGY: TOPOLOGY, HOP_TIME: HOP_TIME,
    buildRun: buildRun, activation: activation,
    marketAt: marketAt, sectorAt: sectorAt, stockAt: stockAt,
    pathTo: pathTo, topMechanisms: topMechanisms,
    mechanismSentence: mechanismSentence, factorPhrase: factorPhrase,
    parseScenario: parseScenario,
    fmtPct: fmtPct, pctClass: pctClass, clamp: clamp, smoothstep: smoothstep, hash: hash
  };
})();
