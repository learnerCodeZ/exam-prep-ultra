// 期末刷题宝典 Ultra — 主逻辑

// npoint 题库地址（M5 部署时填入真实 URL；为空则直接用 default.json）
const NPOINT_URL = '';

const FALLBACK_DEFAULT_BANK_ID = 'python-programming';

// 内置题库（随仓库发布的 data/ JSON）
const BUILTIN_BANKS = {
  'python-programming': { name: 'Python 程序设计', path: 'data/python-programming.json', icon: '🐍' },
  wsn: { name: '无线传感器网络', path: 'data/wsn.json', icon: '📡' },
  'iot-comm': { name: '物联网通信技术', path: 'data/iot-comm.json', icon: '📶' },
  'co-arch': { name: '计算机组成原理', path: 'data/co-arch.json', icon: '💻' },
  xigai: { name: '习近平新时代中国特色社会主义概论', path: 'data/xigai.json', icon: '📕' },
  default: { name: '大学英语4', path: 'data/default.json', icon: '📚' },
};
const builtinCounts = {};

// localStorage keys
const LS = {
  banks: 'ultra_banks',          // 用户导入的题库列表
  activeBank: 'ultra_activeBank', // 当前题库 id
  defaultBank: 'ultra_defaultBank', // 用户设置的默认题库 id
  cacheBank: (id) => 'ultra_bankCache_' + id, // npoint 题库缓存
  apiBankCache: (id) => 'ultra_apiBank_' + id, // API 题库题目缓存
  wrong: (id) => 'ultra_wrong_' + id,
  right: (id) => 'ultra_right_' + id,
  fav: (id) => 'ultra_fav_' + id,
  priority: (id) => 'ultra_priority_' + id,
  answers: (id) => 'ultra_answers_' + id,
};

// 复习优先级档位（3 档：低 / 中 / 高）
const PRIORITY_META = {
  1: { label: '低', name: '低优先级', stars: '★' },
  2: { label: '中', name: '中优先级', stars: '★★' },
  3: { label: '高', name: '高优先级', stars: '★★★' },
};

// API 题库元数据缓存（登录后从 /api/banks 拉取）
let apiBanks = [];

let state = {
  mode: 'practice',
  typeName: '',    // 当前选中的题型名称
  chapter: 'all',  // 当前选中的章节
  priorityFilter: 'all', // 优先级筛选: 'all' | '3' | '2' | '1' | '0'
  search: '',      // 关键词搜索过滤
  idx: 0,
  selected: null,
  multiSelected: [],
  answered: false,
  revealed: false,       // 是否已展开答案（查看答案）
  revealedBlanks: {},    // 自由填空单空展开状态
  ffInputMode: false,    // 自由填空是否处于填空自测模式
  ffInputs: {},          // 自由填空当前题自测输入
  ffChecked: false,      // 自由填空当前题是否已核对
  essayHintShown: false, // 大题要点提示是否展开
  list: [],
  bank: null,        // {id, name, questions}
  questions: [],
  wrong: {},
  right: {},
  fav: {},
  priority: {},
  editedAnswers: {},
  user: null,        // 当前登录用户 {id, email, nickname, role}
};

// ---------- 题库加载 ----------
async function loadBank(bankId, { silent = false } = {}) {
  let bank = null;
  if (BUILTIN_BANKS[bankId]) {
    bank = await loadBuiltinBank(bankId);
  } else {
    // 1. 先查 localStorage 本地题库
    const banks = getUserBanks();
    bank = banks.find(b => b.id === bankId);
    // 2. 再查 API 题库（数字 ID，来自服务端）
    if (!bank && state.user) {
      const apiBankMeta = apiBanks.find(b => String(b.id) === String(bankId));
      if (apiBankMeta) {
        // 尝试从缓存加载
        const cached = localStorage.getItem(LS.apiBankCache(bankId));
        if (cached) {
          try { bank = JSON.parse(cached); } catch(e) {}
        }
        // 尝试从 API 加载
        if (!bank || !bank.questions) {
          try {
            const qRes = await API.banks.getQuestions(bankId);
            bank = {
              id: String(apiBankMeta.id),
              name: apiBankMeta.name,
              questions: qRes.questions || [],
              _api: true,
              _is_public: apiBankMeta.is_public,
              _owner_id: apiBankMeta.owner_id,
            };
            localStorage.setItem(LS.apiBankCache(bankId), JSON.stringify(bank));
          } catch (e) {
            console.warn('API 题库加载失败:', e.message);
            if (!bank) {
              if (!silent) alert('题库加载失败：' + bankId);
              return false;
            }
          }
        }
      }
    }
    // 3. 可能是 npoint 缓存的题库
    if (!bank) {
      const cached = localStorage.getItem(LS.cacheBank(bankId));
      if (cached) bank = JSON.parse(cached);
    }
  }
  if (!bank) {
    if (!silent) alert('题库加载失败：' + bankId);
    return false;
  }
  state.bank = bank;
  state.questions = bank.questions;
  if (BUILTIN_BANKS[bank.id]) builtinCounts[bank.id] = bank.questions.length;
  state.wrong = JSON.parse(localStorage.getItem(LS.wrong(bank.id)) || '{}');
  state.right = JSON.parse(localStorage.getItem(LS.right(bank.id)) || '{}');
  state.fav = JSON.parse(localStorage.getItem(LS.fav(bank.id)) || '{}');
  state.priority = sanitizePriorityMap(JSON.parse(localStorage.getItem(LS.priority(bank.id)) || '{}'));
  state.editedAnswers = JSON.parse(localStorage.getItem(LS.answers(bank.id)) || '{}');

  // 选择该题库第一个可用题型，切换题库时清空搜索和自测模式
  const firstTypeName = getTypeNames()[0] || '';
  state.typeName = firstTypeName;
  state.chapter = 'all';
  state.priorityFilter = 'all';
  state.mode = 'practice';
  document.querySelectorAll('.mode-tab').forEach(el => {
    el.classList.toggle('active', el.dataset.mode === 'practice');
  });
  state.search = '';
  state.ffInputMode = false;
  const searchInp = document.getElementById('searchInput');
  if (searchInp) searchInp.value = '';
  buildList();
  renderChapters();
  renderTabs();
  renderBankSelect();
  updateHeader();
  updateStats();
  return true;
}

async function loadBuiltinBank(id) {
  const meta = BUILTIN_BANKS[id];
  // 1. 尝试 npoint（线上题库，仅默认题库）
  if (id === 'default' && NPOINT_URL) {
    try {
      const cached = localStorage.getItem(LS.cacheBank('default'));
      const res = await fetch(NPOINT_URL);
      if (res.ok) {
        const bank = await res.json();
        if (bank && bank.questions && bank.questions.length) {
          bank.id = id;
          localStorage.setItem(LS.cacheBank('default'), JSON.stringify(bank));
          return bank;
        }
      }
      throw new Error('npoint fetch failed');
    } catch (e) {
      // 降级到缓存或内置
      const cached = localStorage.getItem(LS.cacheBank('default'));
      if (cached) return JSON.parse(cached);
    }
  }
  // 2. 仓库内置 JSON
  try {
    const res = await fetch(meta.path, { cache: 'no-store' });
    if (res.ok) {
      const bank = await res.json();
      // 题库 id 统一为内置 key（历史 default.json 用的是 college-english）
      if (bank.id !== id) {
        if (id === 'default') migrateBankStorage(bank.id, id);
        bank.id = id;
      }
      const rawName = typeof bank.name === 'string'
        ? bank.name.replace(/（默认）|\(默认\)/g, '').trim()
        : '';
      bank.name = rawName || meta.name;
      return bank;
    }
  } catch (e) {
    console.warn('内置题库加载失败:', id, e.message);
  }
  // 3. 缓存兜底
  const cached = localStorage.getItem(LS.cacheBank(id));
  if (cached) {
    try { return JSON.parse(cached); } catch (e) {}
  }
  return { id, name: meta.name, questions: [] };
}

function migrateBankStorage(oldId, newId) {
  for (const k of ['wrong', 'right', 'fav', 'answers', 'priority']) {
    const oldKey = LS[k](oldId);
    const newKey = LS[k](newId);
    if (!localStorage.getItem(newKey) && localStorage.getItem(oldKey)) {
      localStorage.setItem(newKey, localStorage.getItem(oldKey));
    }
  }
}

function getUserBanks() {
  return JSON.parse(localStorage.getItem(LS.banks) || '[]');
}

function saveUserBank(bank) {
  const banks = getUserBanks();
  const idx = banks.findIndex(b => b.id === bank.id);
  if (idx >= 0) banks[idx] = bank;
  else banks.push(bank);
  localStorage.setItem(LS.banks, JSON.stringify(banks));
}

function deleteBank(bankId) {
  const banks = getUserBanks().filter(b => b.id !== bankId);
  localStorage.setItem(LS.banks, JSON.stringify(banks));
  localStorage.removeItem(LS.cacheBank(bankId));
  localStorage.removeItem(LS.wrong(bankId));
  localStorage.removeItem(LS.right(bankId));
  localStorage.removeItem(LS.fav(bankId));
  localStorage.removeItem(LS.priority(bankId));
  if (getConfiguredDefaultBankId() === String(bankId)) {
    localStorage.removeItem(LS.defaultBank);
  }
}

function hasBankById(bankId) {
  const id = String(bankId || '');
  if (!id) return false;
  if (BUILTIN_BANKS[id]) return true;
  if (getUserBanks().some(b => String(b.id) === id)) return true;
  if (state.user && (apiBanks.some(ab => String(ab.id) === id) || localStorage.getItem(LS.apiBankCache(id)))) return true;
  if (localStorage.getItem(LS.cacheBank(id))) return true;
  return false;
}

function getConfiguredDefaultBankId() {
  return localStorage.getItem(LS.defaultBank) || '';
}

function getEffectiveDefaultBankId() {
  const saved = getConfiguredDefaultBankId();
  if (saved && hasBankById(saved)) return saved;
  return FALLBACK_DEFAULT_BANK_ID;
}

function getBankDisplayName(bankId) {
  const id = String(bankId || '');
  if (BUILTIN_BANKS[id]) return BUILTIN_BANKS[id].name;
  const userBank = getUserBanks().find(b => String(b.id) === id);
  if (userBank && userBank.name) return userBank.name;
  const apiMeta = apiBanks.find(ab => String(ab.id) === id);
  if (apiMeta && apiMeta.name) return apiMeta.name;
  if (state.bank && String(state.bank.id) === id && state.bank.name) return state.bank.name;
  const cached = localStorage.getItem(LS.apiBankCache(id)) || localStorage.getItem(LS.cacheBank(id));
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.name) return parsed.name;
    } catch (e) {}
  }
  return id;
}

function setDefaultBank(bankId) {
  const id = String(bankId || '');
  if (!id || !hasBankById(id)) return;
  localStorage.setItem(LS.defaultBank, id);
  renderBankSelect();
  updateHeader();
}

function renderBankSelect() {
  const container = document.getElementById('sidebarBanks');
  const banks = getUserBanks();
  const defaultId = getEffectiveDefaultBankId();
  const activeId = state.bank ? String(state.bank.id) : defaultId;
  let html = '';
  for (const id of Object.keys(BUILTIN_BANKS)) {
    const meta = BUILTIN_BANKS[id];
    const count = activeId === id ? state.questions.length : (builtinCounts[id] ?? null);
    html += renderBankItem(id, meta.name, count, activeId === id, false, id === defaultId);
  }
  for (const b of banks) {
    html += renderBankItem(b.id, b.name, b.questions ? b.questions.length : 0, activeId === String(b.id), true, String(b.id) === defaultId);
  }
  // 合并 API 题库（服务端的，未在本地导入的）
  if (state.user && apiBanks.length > 0) {
    const localIds = new Set(banks.map(b => b.id));
    for (const ab of apiBanks) {
      if (localIds.has(String(ab.id))) continue; // 已在本地，跳过
      const cached = localStorage.getItem(LS.apiBankCache(ab.id));
      let count = 0;
      if (cached) { try { count = JSON.parse(cached).questions.length || 0; } catch(e) {} }
      html += renderBankItem(String(ab.id), ab.name, count, activeId === String(ab.id), false, String(ab.id) === defaultId);
    }
  }
  container.innerHTML = html;

  const defaultBar = document.getElementById('sidebarDefaultBar');
  if (defaultBar) {
    const defaultName = getBankDisplayName(defaultId);
    const canSetCurrent = state.bank && String(state.bank.id) !== defaultId;
    defaultBar.innerHTML = `
      <div class="sidebar-default-name">默认题库：<b>${escapeHtml(defaultName)}</b></div>
      ${canSetCurrent
        ? `<button type="button" class="sidebar-set-default-btn" onclick="setDefaultBank('${escapeHtml(String(state.bank.id))}')">将当前题库设为默认</button>`
        : '<span class="sidebar-is-default-tip">✓ 当前即为默认</span>'}`;
  }

  // 侧栏底部统计
  const stats = document.getElementById('sidebarStats');
  if (stats) {
    stats.textContent = `共 ${state.questions.length} 题`;
  }
}

// 从 API 加载题库列表（登录后调用）
async function loadApiBanks() {
  if (!state.user) { apiBanks = []; return; }
  try {
    const res = await API.banks.list();
    apiBanks = (res.banks || []).filter(b => !b.is_default);
  } catch (e) {
    console.warn('加载 API 题库列表失败:', e.message);
    apiBanks = [];
  }
}

function renderBankItem(id, name, count, isActive, deletable, isDefault = false) {
  const safeId = escapeHtml(String(id));
  const builtinMeta = BUILTIN_BANKS[id];
  const iconChar = isActive ? '📖' : ((builtinMeta && builtinMeta.icon) || (id === 'default' ? '📚' : '📘'));
  const canRename = id !== 'default' && !builtinMeta;
  const canAppend = !builtinMeta || id === 'default';
  const countText = count == null ? '内置题库' : `${count} 题`;
  const pinSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
  const defaultBtnHtml = isDefault
    ? ''
    : `<button type="button" class="bank-default-btn" onclick="event.stopPropagation();setDefaultBank('${safeId}')" title="设为默认题库" aria-label="设为默认题库">${pinSvg}</button>`;
  return `<div class="sidebar-bank-item ${isActive?'active':''}" onclick="switchBank('${safeId}')">
    <div class="bank-icon">${iconChar}</div>
    <div class="bank-info">
      <div class="bank-name"><span class="bank-name-text">${escapeHtml(name)}</span>${isDefault ? '<span class="bank-default-badge">默认</span>' : ''}</div>
      <div class="bank-count">${countText}</div>
    </div>
    ${defaultBtnHtml}
    ${canRename ? `<button class="bank-rename" onclick="event.stopPropagation();startRename('${safeId}','${escapeHtml(name)}')" title="重命名">✎</button>` : ''}
    ${canAppend ? `<button class="bank-append" onclick="event.stopPropagation();openAppend('${safeId}')" title="追加题目">+</button>` : ''}
    ${deletable ? `<button class="bank-del" onclick="event.stopPropagation();deleteBankUI('${safeId}')">✕</button>` : ''}
  </div>`;
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  sidebar.classList.toggle('open');
  overlay.classList.toggle('show');
}

// ESC 关闭侧栏
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const sidebar = document.getElementById('sidebar');
    if (sidebar.classList.contains('open')) toggleSidebar();
  }
});

async function switchBank(bankId) {
  localStorage.setItem(LS.activeBank, bankId);
  toggleSidebar(); // 关闭侧栏
  await loadBank(bankId);
}

// ---------- 渲染 ----------
function getTypeNames() {
  const seen = [];
  for (const q of state.questions) {
    const tn = q.typeName || '未分类';
    if (!seen.includes(tn)) seen.push(tn);
  }
  return seen;
}

function getChapters() {
  const seen = [];
  for (const q of state.questions) {
    if (q.chapter && !seen.includes(q.chapter)) seen.push(q.chapter);
  }
  return seen;
}

function getChapterQuestions() {
  if (state.chapter === 'all') return state.questions;
  return state.questions.filter(q => q.chapter === state.chapter);
}

function renderChapters() {
  const bar = document.getElementById('chapterBar');
  if (!bar) return;
  const chapters = getChapters();
  if (chapters.length <= 1) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    return;
  }
  bar.style.display = 'flex';
  const chips = [`<div class="chapter-chip ${state.chapter === 'all' ? 'active' : ''}" onclick="switchChapter('all')">全部<span class="count">${state.questions.length}</span></div>`];
  for (const ch of chapters) {
    const count = state.questions.filter(q => q.chapter === ch).length;
    chips.push(`<div class="chapter-chip ${state.chapter === ch ? 'active' : ''}" onclick="switchChapter('${escapeHtml(ch)}')">${escapeHtml(ch)}<span class="count">${count}</span></div>`);
  }
  bar.innerHTML = chips.join('');
}

function switchChapter(ch) {
  state.chapter = ch;
  if (ch !== 'all') {
    const names = [];
    for (const q of state.questions) {
      if (q.chapter !== ch) continue;
      const tn = q.typeName || '未分类';
      if (!names.includes(tn)) names.push(tn);
    }
    if (!names.includes(state.typeName)) state.typeName = names[0] || '';
  }
  renderChapters();
  renderTabs();
  buildList();
  updateHeader();
}

function updateHeader() {
  const total = state.questions.length;
  const bankName = state.bank ? state.bank.name : '加载中...';
  if (state.chapter !== 'all') {
    const n = getChapterQuestions().length;
    document.getElementById('hdrSub').textContent = `${bankName} · ${state.chapter} · 共 ${n} 题`;
  } else {
    document.getElementById('hdrSub').textContent = `${bankName} · 共 ${total} 题`;
  }
}

function renderTabs() {
  const tabs = document.getElementById('tabs');
  const scope = getChapterQuestions();
  let html = '';
  for (const tn of getTypeNames()) {
    const items = scope.filter(q => (q.typeName || '未分类') === tn);
    if (items.length === 0) continue;
    const prioCount = items.filter(q => getPriority(q.id) > 0).length;
    const countHtml = state.mode === 'priority'
      ? `★${prioCount} / ${items.length}题`
      : `${items.length}题${prioCount > 0 ? ` · <em class="tab-prio">★${prioCount}</em>` : ''}`;
    const emptyPrioCls = (state.mode === 'priority' && prioCount === 0) ? ' tab-empty-prio' : '';
    html += `<div class="tab ${tn === state.typeName ? 'active' : ''}${emptyPrioCls}" data-type="${escapeHtml(tn)}" onclick="switchType('${escapeHtml(tn)}')">
      ${escapeHtml(tn)}<span class="count">${countHtml}</span></div>`;
  }
  tabs.innerHTML = html;
}

// ---------- 复习优先级 ----------
function normalizePriority(val) {
  const n = Number(val);
  return (n === 1 || n === 2 || n === 3) ? n : 0;
}

function sanitizePriorityMap(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      const n = normalizePriority(v);
      if (n > 0) out[k] = n;
    }
  }
  return out;
}

function getPriority(qId) {
  return qId != null ? normalizePriority(state.priority[qId]) : 0;
}

function renderPriorityPicker(q) {
  const level = q ? getPriority(q.id) : 0;
  const meta = PRIORITY_META[level];
  const starsHtml = [1, 2, 3].map(n => {
    const filled = n <= level;
    const m = PRIORITY_META[n];
    const tip = level === n
      ? `当前：${m.name}（再次点击取消）`
      : `设为${m.name}（${m.stars}）`;
    return `<button type="button" class="prio-star${filled ? ' filled' : ''}" data-star="${n}" aria-label="${m.name}" aria-pressed="${level === n}" title="${tip}" onclick="setPriority(${n})">${filled ? '★' : '☆'}</button>`;
  }).join('');
  return `<div class="priority-picker level-${level}" id="priorityPicker" data-level="${level}" role="group" aria-label="复习优先级">
    <span class="priority-label">复习</span>
    <span class="priority-stars">${starsHtml}</span>
    <span class="priority-badge">${meta ? meta.label : '未标'}</span>
  </div>`;
}

function updatePriorityWidget(q) {
  const el = document.getElementById('priorityPicker');
  if (el) el.outerHTML = renderPriorityPicker(q);
}

function setPriority(level) {
  const q = state.list[state.idx];
  if (!q) return;
  const target = normalizePriority(level);
  const cur = getPriority(q.id);
  if (target === 0 || target === cur) delete state.priority[q.id];
  else state.priority[q.id] = target;
  saveState();
  updatePriorityWidget(q);
  updateStats();
  renderPriorityBar();
  renderTabs();
}

function cyclePriority() {
  const q = state.list[state.idx];
  if (!q) return;
  const next = (getPriority(q.id) + 1) % 4;
  setPriority(next);
}

function getPriorityBarBaseList() {
  let arr = getChapterQuestions().filter(q => (q.typeName || '未分类') === state.typeName);
  if (state.mode === 'wrong') {
    arr = arr.filter(q => state.wrong[q.id]);
  } else if (state.mode === 'fav') {
    arr = arr.filter(q => state.fav[q.id]);
  } else if (state.mode === 'priority') {
    arr = arr.filter(q => getPriority(q.id) > 0);
  }
  if (state.search) {
    arr = arr.filter(q => matchesSearch(q, state.search));
  }
  return arr;
}

function renderPriorityBar(baseArr) {
  const bar = document.getElementById('priorityBar');
  if (!bar) return;
  const arr = baseArr || getPriorityBarBaseList();
  let c3 = 0, c2 = 0, c1 = 0, c0 = 0;
  for (const q of arr) {
    const p = getPriority(q.id);
    if (p === 3) c3++;
    else if (p === 2) c2++;
    else if (p === 1) c1++;
    else c0++;
  }
  const chips = [
    { val: 'all', cls: '', label: state.mode === 'priority' ? '全部已标' : '全部', count: arr.length },
    { val: '3', cls: 'prio-3', label: '★★★ 高', count: c3 },
    { val: '2', cls: 'prio-2', label: '★★ 中', count: c2 },
    { val: '1', cls: 'prio-1', label: '★ 低', count: c1 },
  ];
  if (state.mode !== 'priority') {
    chips.push({ val: '0', cls: 'prio-0', label: '未标', count: c0 });
  }
  bar.innerHTML = `<span class="priority-bar-label">优先级</span>` + chips.map(ch =>
    `<button type="button" class="prio-chip ${ch.cls} ${state.priorityFilter === ch.val ? 'active' : ''}" onclick="setPriorityFilter('${ch.val}')">${ch.label}<span class="count">${ch.count}</span></button>`
  ).join('');
}

function setPriorityFilter(val) {
  state.priorityFilter = String(val);
  buildList();
}

function clearPriorityFilter() {
  state.priorityFilter = 'all';
  buildList();
}

function jumpToPriorityMatch() {
  const want = state.priorityFilter !== 'all' ? Number(state.priorityFilter) : null;
  const matched = state.questions.find(q => {
    const p = getPriority(q.id);
    return want != null ? p === want : p > 0;
  });
  if (!matched) return;
  state.chapter = 'all';
  state.typeName = matched.typeName || '未分类';
  renderChapters();
  renderTabs();
  buildList();
  updateHeader();
}

function resetQuestionUIState() {
  state.selected = null;
  state.multiSelected = [];
  state.answered = false;
  state.revealed = false;
  state.revealedBlanks = {};
  state.ffInputs = {};
  state.ffChecked = false;
  state.essayHintShown = false;
}

function getSearchableText(q) {
  const parts = [
    q.stem, q.passage, q.title, q.answer, q.answerNote, q.source, q.diagram,
    q.chapter, q.typeName, q.kind,
    q.number != null ? String(q.number) : '',
  ];
  if (Array.isArray(q.keyPoints)) parts.push(...q.keyPoints);
  if (Array.isArray(q.subQuestions)) parts.push(...q.subQuestions);
  if (q.blanks && typeof q.blanks === 'object') parts.push(...Object.values(q.blanks));
  if (q.accept && typeof q.accept === 'object') {
    for (const v of Object.values(q.accept)) {
      if (Array.isArray(v)) parts.push(...v);
      else if (v != null) parts.push(v);
    }
  }
  if (Array.isArray(q.options)) {
    for (const o of q.options) {
      if (o && o.text) parts.push(o.text);
      if (o && o.zh) parts.push(o.zh);
    }
  }
  return parts.filter(Boolean).join('\n').toLowerCase();
}

function matchesSearch(q, query) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const hay = getSearchableText(q);
  return terms.every(t => hay.includes(t));
}

function onSearchInput(val) {
  state.search = String(val || '').trim();
  buildList();
}

function clearSearch() {
  state.search = '';
  const inp = document.getElementById('searchInput');
  if (inp) inp.value = '';
  buildList();
}

function updateSearchUI() {
  const clearBtn = document.getElementById('searchClear');
  const meta = document.getElementById('searchMeta');
  if (clearBtn) clearBtn.style.display = state.search ? 'flex' : 'none';
  if (meta) {
    meta.textContent = state.search ? `${state.list.length} 题` : '';
  }
}

function jumpToSearchMatch() {
  if (!state.search) return;
  const matched = state.questions.find(q => matchesSearch(q, state.search));
  if (!matched) return;
  state.chapter = 'all';
  state.priorityFilter = 'all';
  state.mode = 'practice';
  state.typeName = matched.typeName || '未分类';
  document.querySelectorAll('.mode-tab').forEach(el => {
    el.classList.toggle('active', el.dataset.mode === 'practice');
  });
  renderChapters();
  renderTabs();
  buildList();
  updateHeader();
}

function buildList() {
  let arr = getPriorityBarBaseList();
  renderPriorityBar(arr);
  if (state.priorityFilter !== 'all') {
    const want = Number(state.priorityFilter);
    arr = arr.filter(q => getPriority(q.id) === want);
  }
  if (state.mode === 'random') {
    arr = [...arr].sort(() => Math.random() - 0.5);
  } else if (state.mode === 'priority') {
    arr = arr
      .map((q, i) => ({ q, i, p: getPriority(q.id) }))
      .sort((a, b) => (b.p - a.p) || (a.i - b.i))
      .map(x => x.q);
  }
  state.list = arr;
  state.idx = 0;
  resetQuestionUIState();
  updateSearchUI();
  render();
}

function setMode(m) {
  state.mode = m;
  document.querySelectorAll('.mode-tab').forEach(el => {
    el.classList.toggle('active', el.dataset.mode === m);
  });
  if (m === 'priority') {
    if (state.priorityFilter === '0') state.priorityFilter = 'all';
    const curHasPrio = getChapterQuestions().some(
      q => (q.typeName || '未分类') === state.typeName && getPriority(q.id) > 0
    );
    if (!curHasPrio) {
      const inChapter = getChapterQuestions().find(q => getPriority(q.id) > 0);
      if (inChapter) {
        state.typeName = inChapter.typeName || '未分类';
      } else {
        const anyPrio = state.questions.find(q => getPriority(q.id) > 0);
        if (anyPrio) {
          state.chapter = 'all';
          state.typeName = anyPrio.typeName || '未分类';
        }
      }
    }
  }
  renderChapters();
  renderTabs();
  buildList();
  updateHeader();
}

function switchType(tn) {
  state.typeName = tn;
  renderTabs();
  buildList();
}

function updateStats() {
  document.getElementById('stTotal').textContent = state.questions.length;
  document.getElementById('stRight').textContent = Object.keys(state.right).length;
  document.getElementById('stWrong').textContent = Object.keys(state.wrong).length;
  const stPriority = document.getElementById('stPriority');
  if (stPriority) {
    stPriority.textContent = state.questions.filter(q => getPriority(q.id) > 0).length;
  }
  document.getElementById('stFav').textContent = Object.keys(state.fav).length;
}

function render() {
  const content = document.getElementById('content');
  if (state.list.length === 0) {
    if (state.search) {
      const bankHits = state.questions.filter(q => matchesSearch(q, state.search)).length;
      content.innerHTML = `<div class="empty">
        <div>当前筛选下未找到包含“${escapeHtml(state.search)}”的题目${bankHits > 0 ? `（全题库共 ${bankHits} 题匹配）` : ''}</div>
        <div class="empty-actions">
          ${bankHits > 0 ? '<button class="empty-btn primary" onclick="jumpToSearchMatch()">在全题库中查看</button>' : ''}
          <button class="empty-btn" onclick="clearSearch()">清除搜索</button>
        </div>
      </div>`;
    } else if (state.mode === 'priority' || state.priorityFilter !== 'all') {
      const want = state.priorityFilter !== 'all' ? Number(state.priorityFilter) : null;
      const bankHits = state.questions.filter(q => {
        const p = getPriority(q.id);
        return want != null ? p === want : p > 0;
      }).length;
      if (bankHits > 0) {
        content.innerHTML = `<div class="empty">
          <div>当前筛选下暂无符合该优先级的题目（全题库共 ${bankHits} 题）</div>
          <div class="empty-actions">
            <button class="empty-btn primary" onclick="jumpToPriorityMatch()">在全题库中查看</button>
            ${state.priorityFilter !== 'all' ? '<button class="empty-btn" onclick="clearPriorityFilter()">清除筛选</button>' : ''}
          </div>
        </div>`;
      } else if (state.mode === 'priority' && state.priorityFilter === 'all') {
        content.innerHTML = `<div class="empty">
          <div>还没有标记复习优先级的题目，点击题目右上角星星即可标记（1~3 星）</div>
          <div class="empty-actions">
            <button class="empty-btn primary" onclick="setMode('practice')">返回顺序练习</button>
          </div>
        </div>`;
      } else {
        content.innerHTML = `<div class="empty">
          <div>当前暂无符合该优先级筛选的题目</div>
          <div class="empty-actions">
            <button class="empty-btn" onclick="clearPriorityFilter()">查看全部</button>
          </div>
        </div>`;
      }
    } else {
      content.innerHTML = `<div class="empty">${
        state.mode === 'wrong' ? '错题本为空，快去刷题吧！' :
        state.mode === 'fav' ? '收藏夹为空' : '暂无题目'
      }</div>`;
    }
    updateStats();
    return;
  }
  const q = state.list[state.idx];
  if (q.type === 'programming') renderProgramming(q, content);
  else if (q.type === 'freefill') renderFreeFill(q, content);
  else if (q.type === 'essay') renderEssay(q, content);
  else if (q.wordBank) renderFillBlank(q, content);
  else renderChoice(q, content);
  updateStats();
}

function normalizeChoiceAnswer(ans) {
  return String(ans || '').toUpperCase().replace(/[^A-Z]/g, '').split('').filter((v, i, a) => a.indexOf(v) === i).sort().join('');
}

function isMultiChoice(q) {
  if (!q || q.passages || q.wordBank) return false;
  const ans = normalizeChoiceAnswer(getAnswer(q));
  return q.type === 'multiChoice' || q.kind === '多选题' || q.typeName === '多选题' || ans.length > 1;
}

// ---------- 选择题（通用/多选/匹配/听力）----------
function renderChoice(q, content) {
  const isMulti = isMultiChoice(q);
  let passageHtml = '';
  if (q.passages) {
    const fullText = Object.entries(q.passages).map(([k,v]) => `<b>${k}.</b> ${escapeHtml(v)}`).join('<br><br>');
    passageHtml = `
      <div class="passage-toggle" onclick="togglePassage(this)">展开/收起原文 ▾</div>
      <div class="passage-box collapsed" id="passageBox">${fullText}</div>`;
  }

  let stemHtml = escapeHtml(q.stem || '');
  if (/^第\d+题$/.test(q.stem)) {
    stemHtml = `<b>${q.stem}</b>`;
  }
  const imagesHtml = (q.images && q.images.length)
    ? q.images.map(src => `<div class="ff-image"><img src="${escapeHtml(src)}" alt="题目配图"></div>`).join('')
    : '';

  let optionsHtml = '';
  if (q.passages) {
    const letters = q.options.map(o => o.letter);
    optionsHtml = `<div class="match-options" id="matchOpts">` +
      letters.map(l => `<div class="match-opt" data-l="${l}" onclick="selectMatch('${l}')">${l}</div>`).join('') +
      `</div>`;
  } else if (isMulti) {
    optionsHtml = `<div class="options">` +
      q.options.map(o => {
        const sel = state.multiSelected.includes(o.letter) ? ' selected' : '';
        return `
        <div class="option${sel}" data-l="${o.letter}" onclick="toggleMultiOpt('${o.letter}')">
          <div class="letter">${o.letter}</div>
          <div class="opt-text">${escapeHtml(o.text)}</div>
        </div>`;
      }).join('') + `</div>`;
  } else {
    optionsHtml = `<div class="options">` +
      q.options.map(o => `
        <div class="option" data-l="${o.letter}" onclick="selectOpt('${o.letter}')">
          <div class="letter">${o.letter}</div>
          <div class="opt-text">${escapeHtml(o.text)}</div>
        </div>`).join('') + `</div>`;
  }

  const isFav = state.fav[q.id];
  const submitBtnHtml = (isMulti && !state.answered)
    ? `<button class="btn-check" id="multiSubmitBtn" onclick="submitMultiOpt()" ${state.multiSelected.length === 0 ? 'disabled' : ''}>✓ 提交答案</button>`
    : '';
  const multiHintHtml = (isMulti && !state.answered && !state.revealed)
    ? `<div class="multi-hint">多选题：可选择多项，选完点击“提交答案”（快捷键 1–${Math.min((q.options || []).length, 6)} 勾选，Enter 提交）</div>`
    : '';
  content.innerHTML = `
    <div class="card">
      <div class="q-card-head">
        <span class="q-tag">${questionTag(q)}</span>
        <div class="q-card-head-right">${renderPriorityPicker(q)}</div>
      </div>
      ${passageHtml}
      <div class="q-stem">${stemHtml}</div>
      ${imagesHtml}
      ${multiHintHtml}
      ${optionsHtml}
      <div class="answer-box" id="answerBox"></div>
      <div class="actions">
        ${submitBtnHtml}
        <button class="btn-next" onclick="nextQ()">下一题</button>
        <button class="btn-fav" onclick="toggleFav()">${isFav?'★ 收藏中':'☆ 收藏'}</button>
        <button class="btn-reveal" onclick="toggleReveal()">${state.revealed?'隐藏答案':'查看答案'}</button>
        <button class="btn-edit" onclick="openEditAnswer()">✎ 编辑答案</button>
      </div>
      <div class="nav-bar">
        <button onclick="prevQ()" ${state.idx===0?'disabled':''}>上一题</button>
        <span class="nav-pos" onclick="openQmap()">${state.idx+1} / ${state.list.length}</span>
        <button onclick="nextQ()" ${state.idx===state.list.length-1?'disabled':''}>下一题</button>
      </div>
    </div>`;

  if (state.answered && state.selected !== null) {
    showResult(q);
  } else if (state.revealed) {
    showRevealed(q);
  }
}

function questionTag(q) {
  const parts = [];
  if (q.chapter) parts.push(q.chapter);
  if (q.typeName) parts.push(q.typeName);
  if (q.kind && q.kind !== q.typeName) parts.push(q.kind);
  if (q.number) parts.push('第' + q.number + '题');
  if (q.type !== 'freefill' && q.passage && typeof q.passage === 'string' && q.passage.length <= 20) parts.push(q.passage);
  if (isAnswerEdited(q)) parts.push('✎');
  return escapeHtml(parts.join(' · '));
}

// ---------- 选词填空 ----------
let fillState = { blanks: {}, current: {}, used: {} };

function renderFillBlank(q, content) {
  const blanks = q.blanks || {};

  // Clean passage: replace answer markers with 【NUM】 placeholders
  let cleanPassage = q.passage;
  // Format A: NUM + [_\s]* + LETTER + [).] + word  (e.g. '26C) chance', '26D.complex')
  cleanPassage = cleanPassage.replace(/(\d{2})[\s_]*([A-O])[).\s]+([A-Za-z\-]+)[\s_]*/g, '【$1】 ');
  // Format B: _+ LETTER ) word _* NUM ) (e.g. '__B) slump_ 31)', '_L) Fortunately40)')
  cleanPassage = cleanPassage.replace(/_+\s*([A-O])\s*[)\.]\s*([A-Za-z\-]+)\s*_*\s*(\d{2})\)/g, '【$3】 ');
  // Format C: LETTER ) word NUM ) (e.g. 'A) financially 39)')
  cleanPassage = cleanPassage.replace(/([A-O])\s*[)\.]\s*([A-Za-z\-]+)\s+(\d{2})\)/g, '【$3】 ');
  // Clean leftover underscores
  cleanPassage = cleanPassage.replace(/_{2,}/g, ' ');

  fillState = { blanks, current: {}, used: {} };

  const isFav = state.fav[q.id];
  content.innerHTML = `
    <div class="card">
      <div class="q-card-head">
        <span class="q-tag">${escapeHtml(q.unit || '')} · 选词填空${isAnswerEdited(q)?' ✎':''}</span>
        <div class="q-card-head-right">${renderPriorityPicker(q)}</div>
      </div>
      <div class="word-bank" id="wordBank">
        ${q.wordBank.map(w => `<div class="word-chip" data-l="${w.letter}" onclick="useWord('${w.letter}')">${w.letter}. ${escapeHtml(w.text)}</div>`).join('')}
      </div>
      <div class="fill-passage" id="fillPassage">${renderFillPassage(cleanPassage)}</div>
      <div class="answer-box" id="answerBox"></div>
      <div class="actions">
        <button class="btn-next" onclick="nextQ()">下一题</button>
        <button class="btn-fav" onclick="toggleFav()">${isFav?'★ 收藏中':'☆ 收藏'}</button>
        <button class="btn-edit" onclick="openEditAnswer()">✎ 编辑答案</button>
      </div>
      <div class="nav-bar">
        <button onclick="prevQ()" ${state.idx===0?'disabled':''}>上一题</button>
        <span class="nav-pos" onclick="openQmap()">${state.idx+1} / ${state.list.length}</span>
        <button onclick="nextQ()" ${state.idx===state.list.length-1?'disabled':''}>下一题</button>
      </div>
    </div>`;

  if (state.answered) {
    restoreFillResult(q);
  }
}

function renderFillPassage(passage) {
  return escapeHtml(passage).replace(/【(\d+)】/g, (match, num) => {
    return `<span class="blank" data-num="${num}" onclick="clearBlank('${num}')" title="点击清除">___</span>`;
  });
}

function useWord(letter) {
  if (state.answered) return;
  const blanks = document.querySelectorAll('#fillPassage .blank:not(.filled)');
  if (blanks.length === 0) return;
  const target = blanks[0];
  const num = target.dataset.num;
  fillState.current[num] = letter;
  target.textContent = letter;
  target.classList.add('filled');
  document.querySelector(`.word-chip[data-l="${letter}"]`).classList.add('used');
  const allFilled = document.querySelectorAll('#fillPassage .blank:not(.filled)').length === 0;
  if (allFilled) confirmFill();
}

function clearBlank(num) {
  if (state.answered) return;
  const el = document.querySelector(`.blank[data-num="${num}"]`);
  const letter = fillState.current[num];
  if (letter) {
    delete fillState.current[num];
    el.textContent = '___';
    el.classList.remove('filled');
    const chip = document.querySelector(`.word-chip[data-l="${letter}"]`);
    if (chip) chip.classList.remove('used');
  }
}

function confirmFill() {
  if (state.answered) return;
  const blanks = getFillBlanks(state.list[state.idx]);
  const wordByLetter = {};
  (state.list[state.idx].wordBank || []).forEach(w => wordByLetter[w.letter] = w.text);
  const total = Object.keys(blanks).length;
  state.answered = true;
  const box = document.getElementById('answerBox');
  if (total === 0) {
    box.className = 'answer-box show';
    box.innerHTML = `<span class="label">已作答</span> 正确答案：无答案`;
    saveState();
    updateStats();
    return;
  }
  let correct = 0;
  for (const num in blanks) {
    const el = document.querySelector(`.blank[data-num="${num}"]`);
    const userLetter = fillState.current[num];
    const correctLetter = blanks[num];
    const word = wordByLetter[correctLetter] || '';
    if (userLetter === correctLetter) {
      el.classList.add('filled');
      el.textContent = userLetter + '(' + word + ')';
      correct++;
    } else {
      el.classList.add('wrong');
      el.textContent = (userLetter||'空') + '→' + correctLetter + '(' + word + ')';
    }
  }
  const allRight = correct === total;
  box.className = 'answer-box show ' + (allRight ? 'correct' : 'wrong');
  box.innerHTML = `<span class="label">${allRight?'全对！':'部分正确'}</span> 答对 ${correct}/${total} 空`;

  const q = state.list[state.idx];
  if (allRight) { state.right[q.id] = true; delete state.wrong[q.id]; }
  else state.wrong[q.id] = true;
  saveState();
  updateStats();
}

function restoreFillResult(q) {
  const blanks = getFillBlanks(q);
  const wordByLetter = {};
  (q.wordBank || []).forEach(w => wordByLetter[w.letter] = w.text);
  for (const num in blanks) {
    const el = document.querySelector(`.blank[data-num="${num}"]`);
    if (!el) continue;
    const correctLetter = blanks[num];
    const word = wordByLetter[correctLetter] || '';
    el.classList.add('filled');
    el.textContent = correctLetter + '(' + word + ')';
    if (!state.right[q.id]) el.classList.add('wrong');
  }
  const allRight = !!state.right[q.id];
  const box = document.getElementById('answerBox');
  if (box) {
    box.className = 'answer-box show ' + (allRight ? 'correct' : 'wrong');
    box.innerHTML = `<span class="label">${allRight?'全对！':'部分正确'}</span> 已作答`;
  }
}

// ---------- 自由填空（点空背诵 + 可选填空自测）----------
function normalizeFreeFillBasic(s) {
  return String(s == null ? '' : s)
    .replace(/\u3000/g, ' ')
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .toLowerCase()
    .replace(/\s+/g, '');
}

function stripFreeFillPunct(s) {
  return s
    .replace(/[。、；：！？“”‘’"'《》【】;:!?·—–]/g, '')
    .replace(/\.+$/g, '');
}

function isFreeFillBlankCorrect(q, num, userVal) {
  const uBasic = normalizeFreeFillBasic(userVal);
  if (!uBasic) return false;
  const blanks = q.blanks || {};
  const candidates = [];
  if (blanks[num] != null) candidates.push(blanks[num]);
  if (q.accept && Array.isArray(q.accept[num])) candidates.push(...q.accept[num]);
  const uStripped = stripFreeFillPunct(uBasic);
  for (const cand of candidates) {
    const cBasic = normalizeFreeFillBasic(cand);
    if (!cBasic) continue;
    if (uBasic === cBasic) return true;
    const cStripped = stripFreeFillPunct(cBasic);
    if (cStripped && uStripped === cStripped) return true;
  }
  return false;
}

function toggleBlank(num) {
  const q = state.list[state.idx];
  if (!q || q.type !== 'freefill') return;
  const blankKeys = Object.keys(q.blanks || {});
  if (state.revealed) {
    state.revealed = false;
    state.revealedBlanks = {};
    for (const k of blankKeys) {
      if (k !== num) state.revealedBlanks[k] = true;
    }
  } else {
    state.revealedBlanks[num] = !state.revealedBlanks[num];
    if (blankKeys.length > 0 && blankKeys.every(k => state.revealedBlanks[k])) {
      state.revealed = true;
      state.revealedBlanks = {};
    }
  }
  render();
}

function toggleFreeFillMode() {
  state.ffInputMode = !state.ffInputMode;
  state.ffChecked = false;
  render();
  if (state.ffInputMode) {
    const first = document.querySelector('#ffPassage .ff-input');
    if (first) first.focus();
  }
}

function onFreeFillInput(num, value) {
  state.ffInputs[num] = value;
  if (state.ffChecked) {
    state.ffChecked = false;
    document.querySelectorAll('#ffPassage .ff-input').forEach(el => {
      el.classList.remove('correct', 'wrong');
    });
    const box = document.getElementById('answerBox');
    if (box) {
      box.className = 'answer-box show';
      box.innerHTML = '<span class="label">自测</span> 在上方空格输入答案，按 Enter 跳转或点击“核对答案”';
    }
  }
}

function onFreeFillKeydown(e, num) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const inputs = Array.from(document.querySelectorAll('#ffPassage .ff-input'));
  const idx = inputs.findIndex(el => el.dataset.num === String(num));
  if (idx >= 0 && idx < inputs.length - 1) {
    inputs[idx + 1].focus();
  } else {
    checkFreeFill();
  }
}

function checkFreeFill() {
  const q = state.list[state.idx];
  if (!q || q.type !== 'freefill') return;
  state.revealed = false;
  state.ffChecked = true;
  render();
}

function resetFreeFillInputs() {
  state.ffInputs = {};
  state.ffChecked = false;
  render();
  const first = document.querySelector('#ffPassage .ff-input');
  if (first) first.focus();
}

function renderFreeFill(q, content) {
  const blanks = q.blanks || {};
  const blankKeys = Object.keys(blanks).sort((a, b) => Number(a) - Number(b));
  const hasBlanks = blankKeys.length > 0;
  const multiBlank = blankKeys.length > 1;
  const isInputMode = state.ffInputMode && hasBlanks;

  let passage = escapeHtml(q.passage || '');
  passage = passage.replace(/\{\{(\d+)\}\}/g, (m, num) => {
    const ans = blanks[num] ?? '';
    const numTag = multiBlank ? `<span class="ff-blank-num">${num}</span>` : '';
    if (isInputMode) {
      const userVal = state.ffInputs[num] || '';
      let cls = 'ff-input';
      if (state.ffChecked) cls += isFreeFillBlankCorrect(q, num, userVal) ? ' correct' : ' wrong';
      return `<span class="ff-input-wrap">${numTag}<input type="text" class="${cls}" data-num="${num}" value="${escapeHtml(userVal)}" placeholder="空${num}" autocomplete="off" oninput="onFreeFillInput('${num}', this.value)" onkeydown="onFreeFillKeydown(event, '${num}')"></span>`;
    }
    const isShown = state.revealed || !!state.revealedBlanks[num];
    if (isShown) {
      return `<span class="ff-blank revealed" onclick="toggleBlank('${num}')" title="点击隐藏此空">${numTag}${escapeHtml(ans)}</span>`;
    }
    return `<span class="ff-blank" onclick="toggleBlank('${num}')" title="点击查看此空答案">${numTag}____</span>`;
  });

  const isFav = state.fav[q.id];
  const metaHtml = `${q.source ? `<div class="answer-source">📖 出处：${escapeHtml(q.source)}</div>` : ''}${q.answerNote ? `<div class="answer-note">${escapeHtml(q.answerNote)}</div>` : ''}`;

  let answerBoxCls = 'answer-box show';
  let answerBoxHtml = '';

  if (isInputMode && state.ffChecked) {
    let correctCount = 0;
    const rows = blankKeys.map(n => {
      const userVal = (state.ffInputs[n] || '').trim();
      const ok = isFreeFillBlankCorrect(q, n, userVal);
      if (ok) correctCount++;
      const prefix = multiBlank ? `<b>(${n})</b> ` : '';
      return ok
        ? `<div class="ff-check-item ok">${prefix}✓ ${escapeHtml(blanks[n])}</div>`
        : `<div class="ff-check-item bad">${prefix}✗ 你的「${escapeHtml(userVal || '未填')}」 → 参考：<b>${escapeHtml(blanks[n])}</b></div>`;
    }).join('');
    const allRight = correctCount === blankKeys.length;
    answerBoxCls = 'answer-box show ' + (allRight ? 'correct' : 'wrong');
    answerBoxHtml = `<span class="label">${allRight ? '全部正确！' : `核对结果：${correctCount}/${blankKeys.length} 空正确`}</span><div class="ff-check-list">${rows}</div>${metaHtml}`;
  } else if (state.revealed) {
    answerBoxCls = 'answer-box show correct';
    if (hasBlanks) {
      const answerBody = multiBlank
        ? `<div class="ff-answer-list">${blankKeys.map(n => `<span class="ff-answer-item"><b>(${n})</b> ${escapeHtml(blanks[n])}</span>`).join('')}</div>`
        : ` ${escapeHtml(blanks[blankKeys[0]])}`;
      answerBoxHtml = `<span class="label">答案</span>${answerBody}${metaHtml}`;
    } else {
      const fallbackAns = q.answer ? `<div class="ff-answer-text">${escapeHtml(q.answer)}</div>` : '';
      answerBoxHtml = `<span class="label">参考说明</span>${fallbackAns}${metaHtml || (!fallbackAns ? ' 暂无补充说明' : '')}`;
    }
  } else if (!hasBlanks) {
    answerBoxHtml = '<span class="label">提示</span> 本题无待填空位，点击“查看答案”查看教材说明';
  } else if (isInputMode) {
    answerBoxHtml = '<span class="label">自测</span> 在上方空格输入答案，按 Enter 跳转或点击“核对答案”';
  } else {
    const shownCount = blankKeys.filter(n => state.revealedBlanks[n]).length;
    answerBoxHtml = shownCount > 0
      ? `<span class="label">提示</span> 已查看 ${shownCount}/${blankKeys.length} 空 · 点击单个空格切换，或“查看答案”展开全部与出处`
      : '<span class="label">提示</span> 点击单个空格逐空查看，或点“查看答案”展开全部（快捷键 Space）';
  }

  content.innerHTML = `
    <div class="card">
      <div class="q-card-head">
        <span class="q-tag">${questionTag(q)}</span>
        <div class="q-card-head-right">
          ${renderPriorityPicker(q)}
          ${hasBlanks ? `<button type="button" class="btn-mode-toggle ${isInputMode ? 'active' : ''}" onclick="toggleFreeFillMode()">${isInputMode ? '👁 点空模式' : '✎ 填空自测'}</button>` : ''}
        </div>
      </div>
      ${(q.images && q.images.length) ? q.images.map(src =>
        `<div class="ff-image"><img src="${escapeHtml(src)}" alt="题目配图"></div>`).join('') : ''}
      <div class="ff-passage" id="ffPassage">${passage}</div>
      <div class="${answerBoxCls}" id="answerBox">${answerBoxHtml}</div>
      <div class="actions">
        ${isInputMode ? '<button class="btn-check" onclick="checkFreeFill()">✓ 核对答案</button><button class="btn-reset-ff" onclick="resetFreeFillInputs()">清空</button>' : ''}
        <button class="btn-next" onclick="nextQ()">下一题</button>
        <button class="btn-fav" onclick="toggleFav()">${isFav?'★ 收藏中':'☆ 收藏'}</button>
        <button class="btn-reveal" onclick="toggleReveal()">${state.revealed?'隐藏答案':'查看答案'}</button>
      </div>
      <div class="nav-bar">
        <button onclick="prevQ()" ${state.idx===0?'disabled':''}>上一题</button>
        <span class="nav-pos" onclick="openQmap()">${state.idx+1} / ${state.list.length}</span>
        <button onclick="nextQ()" ${state.idx===state.list.length-1?'disabled':''}>下一题</button>
      </div>
    </div>`;
}

// ---------- 大题（简答 / 分析 / 计算）----------
function toggleEssayHint() {
  state.essayHintShown = !state.essayHintShown;
  render();
}

function renderEssay(q, content) {
  const isFav = state.fav[q.id];
  const hasKeyPoints = Array.isArray(q.keyPoints) && q.keyPoints.length > 0;
  const showKeyPoints = hasKeyPoints && (state.essayHintShown || state.revealed);

  const titleHtml = q.title ? `<h3 class="essay-title">${escapeHtml(q.title)}</h3>` : '';
  const subQsHtml = (Array.isArray(q.subQuestions) && q.subQuestions.length)
    ? `<ol class="essay-subqs">${q.subQuestions.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ol>`
    : '';
  const diagramHtml = q.diagram ? `<pre class="essay-diagram">${escapeHtml(q.diagram)}</pre>` : '';
  const imagesHtml = (q.images && q.images.length)
    ? q.images.map(src => `<div class="ff-image"><img src="${escapeHtml(src)}" alt="题目配图"></div>`).join('')
    : '';

  const keyPointsHtml = showKeyPoints ? `
    <div class="essay-keypoints">
      <div class="essay-box-title">💡 核心要点 / 采分点</div>
      <ol class="essay-kp-list">${q.keyPoints.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ol>
    </div>` : '';

  const metaHtml = `${q.source ? `<div class="answer-source">📖 出处：${escapeHtml(q.source)}</div>` : ''}${q.answerNote ? `<div class="answer-note">${escapeHtml(q.answerNote)}</div>` : ''}`;

  let answerSectionHtml = '';
  if (state.revealed) {
    const ansBody = q.answer
      ? `<div class="essay-answer-body">${escapeHtml(q.answer)}</div>`
      : (!hasKeyPoints ? '<div class="essay-answer-body">暂无参考答案</div>' : '');
    const answerImagesHtml = (Array.isArray(q.answerImages) && q.answerImages.length)
      ? q.answerImages.map(src => `<div class="ff-image"><img src="${escapeHtml(src)}" alt="参考解答配图"></div>`).join('')
      : '';
    answerSectionHtml = `
      <div class="essay-answer">
        <div class="essay-box-title">✅ 参考答案</div>
        ${ansBody}
        ${answerImagesHtml}
        ${metaHtml}
      </div>`;
  } else if (!showKeyPoints) {
    answerSectionHtml = `
      <div class="answer-box show essay-prompt">
        <span class="label">提示</span> 先独立思考作答，${hasKeyPoints ? '可点“要点提示”回忆采分点，或' : '点击'}“查看答案”对照参考答案（快捷键 Space）
      </div>`;
  }

  content.innerHTML = `
    <div class="card essay-card">
      <div class="q-card-head">
        <span class="q-tag">${questionTag(q)}</span>
        <div class="q-card-head-right">${renderPriorityPicker(q)}</div>
      </div>
      ${titleHtml}
      <div class="essay-stem">${escapeHtml(q.stem || '')}</div>
      ${subQsHtml}
      ${diagramHtml}
      ${imagesHtml}
      ${keyPointsHtml}
      ${answerSectionHtml}
      <div class="actions">
        <button class="btn-next" onclick="nextQ()">下一题</button>
        <button class="btn-fav" onclick="toggleFav()">${isFav ? '★ 收藏中' : '☆ 收藏'}</button>
        ${hasKeyPoints && !state.revealed ? `<button class="btn-hint" onclick="toggleEssayHint()">${state.essayHintShown ? '隐藏要点' : '💡 要点提示'}</button>` : ''}
        <button class="btn-reveal" onclick="toggleReveal()">${state.revealed ? '隐藏答案' : '查看答案'}</button>
      </div>
      <div class="nav-bar">
        <button onclick="prevQ()" ${state.idx === 0 ? 'disabled' : ''}>上一题</button>
        <span class="nav-pos" onclick="openQmap()">${state.idx + 1} / ${state.list.length}</span>
        <button onclick="nextQ()" ${state.idx === state.list.length - 1 ? 'disabled' : ''}>下一题</button>
      </div>
    </div>`;
}

// ---------- 答案管理 ----------
function getAnswer(q) {
  if (q.wordBank) {
    return state.editedAnswers[q.id] || q.blanks;
  }
  return state.editedAnswers[q.id] || q.answer;
}

function isAnswerEdited(q) {
  return state.editedAnswers[q.id] != null;
}

function getFillBlanks(q) {
  // 优先用编辑过的 blanks，否则用题库原始 blanks
  return state.editedAnswers[q.id] || q.blanks || {};
}

// ---------- 答题判定 ----------
function selectOpt(letter) {
  if (state.answered) return;
  state.selected = letter;
  state.answered = true;
  showResult(state.list[state.idx]);
}

function toggleMultiOpt(letter) {
  if (state.answered) return;
  const idx = state.multiSelected.indexOf(letter);
  if (idx >= 0) state.multiSelected.splice(idx, 1);
  else state.multiSelected.push(letter);
  const optEl = document.querySelector(`.option[data-l="${letter}"]`);
  if (optEl) optEl.classList.toggle('selected', idx < 0);
  const btn = document.getElementById('multiSubmitBtn');
  if (btn) btn.disabled = state.multiSelected.length === 0;
}

function submitMultiOpt() {
  if (state.answered || state.multiSelected.length === 0) return;
  state.selected = normalizeChoiceAnswer(state.multiSelected.join(''));
  state.answered = true;
  state.revealed = false;
  render();
}

function selectMatch(letter) {
  if (state.answered) return;
  state.selected = letter;
  state.answered = true;
  showResult(state.list[state.idx]);
}

function formatChoiceMeta(q) {
  return `${q.source ? `<div class="answer-source">📖 出处：${escapeHtml(q.source)}</div>` : ''}${q.answerNote ? `<div class="answer-note">${escapeHtml(q.answerNote)}</div>` : ''}`;
}

function showResult(q) {
  const rawAnswer = getAnswer(q);
  const isMulti = isMultiChoice(q);
  const answer = isMulti ? normalizeChoiceAnswer(rawAnswer) : rawAnswer;
  const noAnswer = !answer;
  const selectedNorm = isMulti ? normalizeChoiceAnswer(state.selected) : state.selected;
  const correct = noAnswer ? false : selectedNorm === answer;
  if (q.passages) {
    document.querySelectorAll('.match-opt').forEach(el => {
      const l = el.dataset.l;
      el.classList.remove('selected');
      if (!noAnswer && l === answer) el.classList.add('correct');
      else if (l === selectedNorm) el.classList.add('wrong');
    });
  } else if (isMulti) {
    const ansSet = new Set(answer.split(''));
    const selSet = new Set(selectedNorm.split(''));
    document.querySelectorAll('.option').forEach(el => {
      const l = el.dataset.l;
      el.classList.remove('selected', 'correct', 'wrong', 'missed');
      if (noAnswer) {
        if (selSet.has(l)) el.classList.add('selected');
      } else if (ansSet.has(l) && selSet.has(l)) {
        el.classList.add('correct');
      } else if (ansSet.has(l)) {
        el.classList.add('missed');
      } else if (selSet.has(l)) {
        el.classList.add('wrong');
      }
    });
  } else {
    document.querySelectorAll('.option').forEach(el => {
      const l = el.dataset.l;
      el.classList.remove('selected');
      if (!noAnswer && l === answer) el.classList.add('correct');
      else if (l === selectedNorm) el.classList.add('wrong');
    });
  }
  const box = document.getElementById('answerBox');
  let detail = '';
  if (noAnswer) {
    detail = '无答案';
  } else if (isMulti) {
    const missed = answer.split('').filter(l => !selectedNorm.includes(l));
    const wrongPicked = selectedNorm.split('').filter(l => !answer.includes(l));
    detail = `${escapeHtml(answer)}`;
    if (!correct) {
      const parts = [`你的选择：${escapeHtml(selectedNorm)}`];
      if (missed.length) parts.push(`漏选：${missed.join('')}`);
      if (wrongPicked.length) parts.push(`误选：${wrongPicked.join('')}`);
      detail += `（${parts.join('，')}）`;
    }
  } else {
    const ansOpt = (q.options || []).find(o => o.letter === answer);
    if (ansOpt) {
      detail = `${answer}. ${escapeHtml(ansOpt.text)}`;
    } else {
      detail = escapeHtml(String(answer));
    }
  }
  const edited = isAnswerEdited(q);
  if (edited) detail += ' <span style="color:#fa8c16;font-size:11px">✎已编辑</span>';

  if (noAnswer) {
    box.className = 'answer-box show';
    box.innerHTML = `<span class="label">已作答</span> 正确答案：${detail}`;
  } else {
    box.className = 'answer-box show ' + (correct ? 'correct' : 'wrong');
    box.innerHTML = `<span class="label">${correct?'回答正确！':'回答错误'}</span> 正确答案：${detail}`;
    if (correct) { state.right[q.id] = true; delete state.wrong[q.id]; }
    else state.wrong[q.id] = true;
  }
  box.innerHTML += formatChoiceMeta(q);
  saveState();
  updateStats();
}

// 查看 / 隐藏答案（不判分、不记入错题）
function toggleReveal() {
  state.revealed = !state.revealed;
  state.revealedBlanks = {};
  state.ffChecked = false;
  if (!state.revealed) state.essayHintShown = false;
  render();
}

function showRevealed(q) {
  const rawAnswer = getAnswer(q);
  const isMulti = isMultiChoice(q);
  const answer = isMulti ? normalizeChoiceAnswer(rawAnswer) : rawAnswer;
  const ansSet = new Set(isMulti ? answer.split('') : (answer ? [answer] : []));
  document.querySelectorAll('.option, .match-opt').forEach(el => {
    el.classList.remove('correct', 'wrong', 'selected', 'missed');
    if (ansSet.has(el.dataset.l)) el.classList.add('correct');
  });
  const box = document.getElementById('answerBox');
  if (!box) return;
  const detail = answer
    ? (isMulti
        ? escapeHtml(answer)
        : (() => {
            const ansOpt = (q.options || []).find(o => o.letter === answer);
            return ansOpt ? `${answer}. ${escapeHtml(ansOpt.text)}` : escapeHtml(String(answer));
          })())
    : '无答案';
  box.className = 'answer-box show';
  box.innerHTML = `<span class="label">答案</span> ${detail}${formatChoiceMeta(q)}`;
}

// ---------- 收藏 / 导航 ----------
function toggleFav() {
  const q = state.list[state.idx];
  if (state.fav[q.id]) delete state.fav[q.id];
  else state.fav[q.id] = true;
  saveState();
  render();
}

function nextQ() {
  if (state.idx < state.list.length - 1) {
    state.idx++;
    resetQuestionUIState();
    render();
  }
}

function prevQ() {
  if (state.idx > 0) {
    state.idx--;
    resetQuestionUIState();
    render();
  }
}

function togglePassage(el) {
  const box = document.getElementById('passageBox');
  box.classList.toggle('collapsed');
}

function openQmap() {
  const overlay = document.getElementById('qmapOverlay');
  const grid = document.getElementById('qmapGrid');
  const title = document.getElementById('qmapTitle');
  const q = state.list[state.idx];
  title.textContent = `${q.typeName || '题目'} · 共 ${state.list.length} 题 · 题目导航`;

  let html = '';
  const renderQmapTile = (item, idx, fallbackLabel, extraTitle) => {
    const p = getPriority(item.id);
    const meta = PRIORITY_META[p];
    const cls = [
      'qmap-item',
      idx === state.idx ? 'current' : '',
      p > 0 ? `prio-${p}` : '',
    ].filter(Boolean).join(' ');
    const label = item.number != null ? item.number : fallbackLabel;
    const tipParts = [];
    if (extraTitle) tipParts.push(extraTitle);
    if (meta) tipParts.push(meta.name);
    const titleAttr = tipParts.length ? ` title="${escapeHtml(tipParts.join(' · '))}"` : '';
    const stars = meta ? `<span class="qmap-stars">${meta.stars}</span>` : '';
    return `<div class="${cls}"${titleAttr} onclick="jumpTo(${idx})"><span class="qmap-num">${escapeHtml(label)}</span>${stars}</div>`;
  };

  if (state.mode === 'priority') {
    const byPrio = { 3: [], 2: [], 1: [] };
    state.list.forEach((item, idx) => {
      const p = getPriority(item.id);
      if (byPrio[p]) byPrio[p].push({ item, idx });
    });
    for (const p of [3, 2, 1]) {
      const items = byPrio[p];
      if (items.length === 0) continue;
      const meta = PRIORITY_META[p];
      html += `<div class="qmap-group">
        <div class="qmap-group-title">${meta.stars} ${meta.name}<span>${items.length} 题</span></div>
        <div class="qmap-items">
          ${items.map(({ item, idx }) => renderQmapTile(item, idx, idx + 1, item.chapter || '')).join('')}
        </div>
      </div>`;
    }
  } else if (state.mode === 'random') {
    html += '<div class="qmap-items">';
    state.list.forEach((item, idx) => {
      const p = getPriority(item.id);
      const meta = PRIORITY_META[p];
      const cls = ['qmap-item', idx === state.idx ? 'current' : '', p > 0 ? `prio-${p}` : ''].filter(Boolean).join(' ');
      const titleAttr = meta ? ` title="${escapeHtml(meta.name)}"` : '';
      const stars = meta ? `<span class="qmap-stars">${meta.stars}</span>` : '';
      html += `<div class="${cls}"${titleAttr} onclick="jumpTo(${idx})"><span class="qmap-num">${idx + 1}</span>${stars}</div>`;
    });
    html += '</div>';
  } else {
    const groups = [];
    state.list.forEach((item, idx) => {
      const chapter = item.chapter || '未分类';
      let group = groups[groups.length - 1];
      if (!group || group.chapter !== chapter) {
        group = { chapter, items: [] };
        groups.push(group);
      }
      group.items.push({ item, idx });
    });

    for (const group of groups) {
      html += '<div class="qmap-group">';
      if (groups.length > 1) {
        html += `<div class="qmap-group-title">${escapeHtml(group.chapter)}<span>${group.items.length} 题</span></div>`;
      }
      html += '<div class="qmap-items">';
      for (const { item, idx } of group.items) {
        html += renderQmapTile(item, idx, idx + 1);
      }
      html += '</div></div>';
    }
  }
  grid.innerHTML = html;
  overlay.classList.add('show');
}

function closeQmap(e) {
  if (e && e.target !== document.getElementById('qmapOverlay')) return;
  document.getElementById('qmapOverlay').classList.remove('show');
}

function jumpTo(idx) {
  state.idx = idx;
  resetQuestionUIState();
  document.getElementById('qmapOverlay').classList.remove('show');
  render();
}

// ---------- 导入功能 ----------
let pendingBank = null;

function openImport() {
  resetImportForm();
  populateImportTarget();
  document.getElementById('importOverlay').classList.add('show');
  document.getElementById('importFile').addEventListener('change', onFileSelect, { once: true });
}

function openAppend(bankId) {
  resetImportForm();
  populateImportTarget();
  document.getElementById('importTarget').value = bankId;
  document.getElementById('importOverlay').classList.add('show');
  document.getElementById('importFile').addEventListener('change', onFileSelect, { once: true });
}

function populateImportTarget() {
  const sel = document.getElementById('importTarget');
  const banks = getUserBanks();
  let html = '<option value="__new__">新建题库</option>';
  html += '<option value="default">大学英语4</option>';
  for (const b of banks) {
    html += `<option value="${b.id}">${escapeHtml(b.name)}</option>`;
  }
  sel.innerHTML = html;
}

function resetImportForm() {
  document.getElementById('importFile').value = '';
  document.getElementById('importText').value = '';
  document.getElementById('importName').value = '';
  const setDefEl = document.getElementById('importSetDefault');
  if (setDefEl) setDefEl.checked = false;
  document.getElementById('importPreview').style.display = 'none';
  document.getElementById('importPreview').innerHTML = '';
  document.getElementById('importActions').style.display = 'none';
  document.getElementById('importStatus').style.display = 'none';
  pendingBank = null;
}

function parseImportedText() {
  const text = document.getElementById('importText').value.trim();
  if (!text) { alert('请先粘贴题目内容'); return; }
  const name = document.getElementById('importName').value.trim() || '粘贴题库';
  pendingBank = parseMarkdownBank(text, name);
  if (pendingBank.questions.length === 0) {
    alert('未能解析出题目，请检查内容格式');
    return;
  }
  showImportPreview(pendingBank);
}

function onFileSelect(e) {
  const file = e.target.files[0];
  if (!file) return;
  const name = document.getElementById('importName').value || file.name.replace(/\.(md|docx|pdf)$/i, '');
  const ext = file.name.split('.').pop().toLowerCase();
  const status = document.getElementById('importStatus');

  if (ext === 'md') {
    const reader = new FileReader();
    reader.onload = (ev) => {
      pendingBank = parseMarkdownBank(ev.target.result, name);
      if (pendingBank.questions.length === 0) {
        alert('未能解析出题目，请检查文件格式');
        return;
      }
      showImportPreview(pendingBank);
    };
    reader.readAsText(file, 'utf-8');
  } else if (ext === 'docx') {
    status.textContent = '正在解析 Word 文件...';
    status.style.display = 'block';
    const reader = new FileReader();
    reader.onload = (ev) => {
      parseDocxBank(ev.target.result, name)
        .then(bank => {
          pendingBank = bank;
          status.style.display = 'none';
          if (bank.questions.length === 0) {
            alert('未能解析出题目，请检查文件格式');
            return;
          }
          showImportPreview(bank);
        })
        .catch(err => {
          status.textContent = 'Word 解析失败：' + err.message;
          status.style.color = '#f5222d';
        });
    };
    reader.readAsArrayBuffer(file);
  } else if (ext === 'pdf') {
    status.textContent = '正在解析 PDF 文件...';
    status.style.display = 'block';
    const reader = new FileReader();
    reader.onload = (ev) => {
      parsePdfBank(ev.target.result, name)
        .then(bank => {
          pendingBank = bank;
          status.style.display = 'none';
          if (bank.questions.length === 0) {
            alert('未能解析出题目，请检查文件格式');
            return;
          }
          showImportPreview(bank);
        })
        .catch(err => {
          status.textContent = 'PDF 解析失败：' + err.message;
          status.style.color = '#f5222d';
        });
    };
    reader.readAsArrayBuffer(file);
  } else {
    alert('不支持的文件格式，请选择 .md / .docx / .pdf 文件');
  }
}

function showImportPreview(bank) {
  const types = {};
  bank.questions.forEach(q => { types[q.typeName] = (types[q.typeName]||0)+1; });
  const summary = Object.entries(types).map(([t, c]) => t + ':' + c).join(' / ') || '无题目';
  const preview = document.getElementById('importPreview');
  preview.style.display = 'block';
  let html = `<div style="padding:10px;background:#f9f9f7;border-radius:6px;font-size:13px">
    <div style="font-weight:600;margin-bottom:4px">题库名：${escapeHtml(bank.name)}</div>
    <div style="color:#666">题目数：${bank.questions.length}（${summary}）</div>`;
  if (bank.questions.length === 0) {
    html += `<div style="color:#f5222d;margin-top:6px">未解析到题目，请检查格式</div>`;
  }
  // Sample question
  if (bank.questions[0]) {
    const q = bank.questions[0];
    html += `<div style="margin-top:8px;padding:8px;background:#fff;border-radius:4px;font-size:12px">
      <div style="color:#999">示例题：${escapeHtml(q.typeName)} ${q.number||''}</div>
      <div>${escapeHtml((q.stem||q.passage||'').slice(0, 80))}</div>
    </div>`;
  }
  html += `</div>`;
  preview.innerHTML = html;
  // 根据目标更新按钮文案
  const targetId = document.getElementById('importTarget').value;
  const btn = document.querySelector('#importActions button');
  if (targetId === '__new__') btn.textContent = '确认导入';
  else btn.textContent = '追加题目';
  document.getElementById('importActions').style.display = 'block';
}

function confirmImport() {
  if (!pendingBank || pendingBank.questions.length === 0) {
    alert('没有可导入的题目');
    return;
  }
  const setAsDefault = !!(document.getElementById('importSetDefault') && document.getElementById('importSetDefault').checked);
  const targetId = document.getElementById('importTarget').value;
  if (targetId === '__new__') {
    saveUserBank(pendingBank);
    if (setAsDefault) localStorage.setItem(LS.defaultBank, String(pendingBank.id));
    localStorage.setItem(LS.activeBank, pendingBank.id);
    closeImport();
    loadBank(pendingBank.id);
  } else {
    if (setAsDefault) localStorage.setItem(LS.defaultBank, String(targetId));
    appendToBank(targetId, pendingBank.questions);
  }
}

function appendToBank(bankId, newQuestions) {
  if (bankId === 'default') {
    // 追加到默认题库：更新 state 并保存到 npoint 缓存
    state.questions = state.questions.concat(newQuestions);
    state.bank.questions = state.questions;
    const cached = JSON.stringify(state.bank);
    localStorage.setItem(LS.cacheBank('default'), cached);
    // 刷新 UI
    buildList();
    renderTabs();
    renderBankSelect();
    updateHeader();
    updateStats();
    closeImport();
  } else {
    const banks = getUserBanks();
    const bank = banks.find(b => b.id === bankId);
    if (!bank) { alert('目标题库不存在'); return; }
    bank.questions = (bank.questions || []).concat(newQuestions);
    localStorage.setItem(LS.banks, JSON.stringify(banks));
    // 如果当前正在看这个题库，刷新
    if (state.bank && state.bank.id === bankId) {
      closeImport();
      loadBank(bankId);
    } else {
      localStorage.setItem(LS.activeBank, bankId);
      closeImport();
      loadBank(bankId);
    }
  }
}

function cancelImport() {
  resetImportForm();
}

function closeImport(e) {
  if (e && e.target !== document.getElementById('importOverlay')) return;
  document.getElementById('importOverlay').classList.remove('show');
}

// ---------- 题库管理 ----------
function deleteBankUI(bankId) {
  if (!confirm('删除此题库？相关答题记录也会清除。')) return;
  deleteBank(bankId);
  if (state.bank && String(state.bank.id) === String(bankId)) {
    const nextId = getEffectiveDefaultBankId();
    localStorage.setItem(LS.activeBank, nextId);
    loadBank(nextId);
  } else {
    renderBankSelect();
  }
}

function startRename(bankId, currentName) {
  const newName = prompt('修改题库名称：', currentName);
  if (newName === null) return;
  const trimmed = newName.trim();
  if (!trimmed) { alert('题库名称不能为空'); return; }
  const banks = getUserBanks();
  const bank = banks.find(b => b.id === bankId);
  if (!bank) { alert('题库不存在'); return; }
  bank.name = trimmed;
  localStorage.setItem(LS.banks, JSON.stringify(banks));
  // 同步当前已加载的题库状态
  if (state.bank && state.bank.id === bankId) {
    state.bank.name = trimmed;
    updateHeader();
  }
  renderBankSelect();
}

// ---------- 答案编辑弹窗 ----------
function openEditAnswer() {
  const q = state.list[state.idx];
  const overlay = document.getElementById('editAnswerOverlay');
  const body = document.getElementById('editAnswerBody');

  if (q.wordBank) {
    const blanks = getFillBlanks(q);
    let html = '<p style="font-size:13px;color:#666;margin-bottom:8px">修改每个空格对应的字母：</p>';
    for (const num of Object.keys(blanks).sort((a,b) => a-b)) {
      html += `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <span style="min-width:40px;font-size:13px">空${num}:</span>
        <input type="text" id="editBlank_${num}" value="${blanks[num]}" maxlength="1"
          style="width:40px;padding:4px 8px;border:1px solid #d0d0d0;border-radius:4px;text-align:center;font-size:14px;text-transform:uppercase">
      </div>`;
    }
    body.innerHTML = html;
  } else {
    // 选择题（支持单选 / 多选）
    const isMulti = isMultiChoice(q);
    const currentAnswer = normalizeChoiceAnswer(getAnswer(q));
    editSelectedLetter = isMulti ? currentAnswer.split('') : (currentAnswer || null);
    const letters = q.options ? q.options.map(o => o.letter) : [];
    let html = `<p style="font-size:13px;color:#666;margin-bottom:8px">${isMulti ? '选择正确答案（可多选）：' : '选择正确答案：'}</p><div style="display:flex;gap:8px;flex-wrap:wrap">`;
    for (const l of letters) {
      const isActive = isMulti ? editSelectedLetter.includes(l) : (l === editSelectedLetter);
      html += `<div class="edit-answer-opt ${isActive?'active':''}" data-l="${l}" onclick="selectEditAnswer('${l}', ${isMulti})"
        style="width:36px;height:36px;display:flex;align-items:center;justify-content:center;
        border:2px solid ${isActive?'#4a90d9':'#d0d0d0'};border-radius:50%;cursor:pointer;font-weight:600;
        background:${isActive?'#ebf3fc':'#fff'};color:${isActive?'#4a90d9':'#333'};font-size:14px">${l}</div>`;
    }
    html += '</div>';
    body.innerHTML = html;
  }
  overlay.classList.add('show');
}

let editSelectedLetter = null;

function selectEditAnswer(letter, isMulti) {
  if (isMulti) {
    if (!Array.isArray(editSelectedLetter)) editSelectedLetter = [];
    const idx = editSelectedLetter.indexOf(letter);
    if (idx >= 0) editSelectedLetter.splice(idx, 1);
    else editSelectedLetter.push(letter);
  } else {
    editSelectedLetter = letter;
  }
  document.querySelectorAll('.edit-answer-opt').forEach(el => {
    const isActive = isMulti
      ? editSelectedLetter.includes(el.dataset.l)
      : el.dataset.l === letter;
    el.style.borderColor = isActive ? '#4a90d9' : '#d0d0d0';
    el.style.background = isActive ? '#ebf3fc' : '#fff';
    el.style.color = isActive ? '#4a90d9' : '#333';
  });
}

function confirmEditAnswer() {
  const q = state.list[state.idx];
  if (q.wordBank) {
    const blanks = {};
    const inputs = document.querySelectorAll('[id^="editBlank_"]');
    inputs.forEach(inp => {
      const num = inp.id.replace('editBlank_', '');
      const val = inp.value.trim().toUpperCase();
      if (val && /[A-O]/.test(val)) blanks[num] = val;
    });
    if (Object.keys(blanks).length > 0) {
      state.editedAnswers[q.id] = blanks;
    }
  } else if (isMultiChoice(q)) {
    const ans = Array.isArray(editSelectedLetter) ? normalizeChoiceAnswer(editSelectedLetter.join('')) : '';
    if (!ans) { alert('请至少选择一个答案'); return; }
    state.editedAnswers[q.id] = ans;
  } else {
    const letter = Array.isArray(editSelectedLetter) ? editSelectedLetter[0] : editSelectedLetter;
    if (!letter) { alert('请选择一个答案'); return; }
    state.editedAnswers[q.id] = letter;
  }
  editSelectedLetter = null;
  saveState();
  document.getElementById('editAnswerOverlay').classList.remove('show');
  // 重新渲染当前题
  state.selected = null;
  state.multiSelected = [];
  state.answered = false;
  render();
}

function resetEditAnswer() {
  const q = state.list[state.idx];
  if (state.editedAnswers[q.id] != null) {
    delete state.editedAnswers[q.id];
    saveState();
  }
  document.getElementById('editAnswerOverlay').classList.remove('show');
  state.selected = null;
  state.multiSelected = [];
  state.answered = false;
  render();
}

function closeEditAnswer(e) {
  if (e && e.target !== document.getElementById('editAnswerOverlay')) return;
  document.getElementById('editAnswerOverlay').classList.remove('show');
}

// ---------- 帮助弹窗 ----------
function openHelp() {
  document.getElementById('helpOverlay').classList.add('show');
}

function closeHelp(e) {
  if (e && e.target !== document.getElementById('helpOverlay')) return;
  document.getElementById('helpOverlay').classList.remove('show');
}

// ---------- 持久化 ----------
function saveState() {
  if (!state.bank) return;
  localStorage.setItem(LS.wrong(state.bank.id), JSON.stringify(state.wrong));
  localStorage.setItem(LS.right(state.bank.id), JSON.stringify(state.right));
  localStorage.setItem(LS.fav(state.bank.id), JSON.stringify(state.fav));
  localStorage.setItem(LS.priority(state.bank.id), JSON.stringify(state.priority));
  localStorage.setItem(LS.answers(state.bank.id), JSON.stringify(state.editedAnswers));

  // API 同步（fire-and-forget）：仅对 API 题库同步题目内容
  if (state.user && state.bank._api) {
    API.banks.putQuestions(state.bank.id, state.questions).catch(e => {
      console.warn('API 题库同步失败（不影响本地使用）:', e.message);
    });
  }
}

// ---------- 工具 ----------
function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

// ---------- 键盘快捷键 ----------
document.addEventListener('keydown', (e) => {
  // 弹窗打开时不响应
  const overlays = ['qmapOverlay', 'importOverlay', 'editAnswerOverlay', 'helpOverlay', 'authOverlay', 'changePwdOverlay', 'friendsOverlay', 'adminOverlay'];
  if (overlays.some(id => document.getElementById(id).classList.contains('show'))) return;
  if (state.list.length === 0) return;
  const q = state.list[state.idx];
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  // Alt+0..3 设置复习优先级（所有题型通用，包括编程题）
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[0-3]$/.test(e.code)) {
    setPriority(Number(e.code.slice(-1)));
    e.preventDefault();
    return;
  }
  if (q.type === 'programming') return;

  // A-O 字母键选词（选词填空）
  if (/^[A-O]$/i.test(e.key) && !state.answered && q.wordBank) {
    useWord(e.key.toUpperCase());
    e.preventDefault();
    return;
  }
  // Space 展开 / 隐藏答案（填空 / 大题）
  if ((e.code === 'Space' || e.key === ' ') && (q.type === 'freefill' || q.type === 'essay')) {
    if (!['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(e.target.tagName)) {
      toggleReveal();
      e.preventDefault();
    }
    return;
  }
  // Enter 提交多选题
  if (e.key === 'Enter' && !state.answered && isMultiChoice(q) && state.multiSelected.length > 0) {
    if (!['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(e.target.tagName)) {
      submitMultiOpt();
      e.preventDefault();
    }
    return;
  }
  // 数字键 1-6 选择选项（单选 1-4，多选 1-6）
  if (/^[1-6]$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && !state.answered && !q.wordBank && q.type !== 'freefill' && q.type !== 'essay') {
    const letters = q.options ? q.options.map(o => o.letter) : [];
    const idx = parseInt(e.key) - 1;
    if (idx < letters.length) {
      if (q.passages) selectMatch(letters[idx]);
      else if (isMultiChoice(q)) toggleMultiOpt(letters[idx]);
      else if (idx < 4) selectOpt(letters[idx]);
      e.preventDefault();
    }
    return;
  }
  // 左右箭头翻页
  if (e.key === 'ArrowLeft') { prevQ(); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { nextQ(); e.preventDefault(); }
  // F 收藏
  else if (e.key === 'f' || e.key === 'F') { toggleFav(); e.preventDefault(); }
  // P 循环切换复习优先级
  else if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'p' || e.key === 'P')) { cyclePriority(); e.preventDefault(); }
});

// ---------- 用户状态 UI ----------
function updateUserUI() {
  const area = document.getElementById('userArea');
  if (!area) return;
  if (state.user) {
    const isAdmin = state.user.role === 'admin';
    area.innerHTML = `
      <span class="user-name">${escapeHtml(state.user.nickname || state.user.email)}</span>
      <button class="btn-friends" onclick="FriendsUI.open()" title="好友">👥</button>
      ${isAdmin ? '<button class="btn-admin" onclick="AdminUI.open()" title="管理">⚙</button>' : ''}
      <button class="btn-changepwd" onclick="AuthUI.openChangePwd()" title="修改密码">🔑</button>
      <button class="btn-logout" onclick="AuthUI.handleLogout()">退出</button>`;
  } else {
    area.innerHTML = `<button class="btn-login" onclick="AuthUI.open()">登录</button>`;
  }
}

// ---------- 认证事件 ----------
window.addEventListener('auth:login', async (e) => {
  state.user = e.detail;
  updateUserUI();
  await loadApiBanks();
  renderBankSelect();
});

window.addEventListener('auth:logout', () => {
  state.user = null;
  apiBanks = [];
  updateUserUI();
  renderBankSelect();
});

// ---------- 启动 ----------
(async function init() {
  // 尝试恢复登录状态
  try {
    const res = await API.auth.me();
    if (res.user) {
      state.user = res.user;
      await loadApiBanks();
    }
  } catch (e) {
    // 未登录或离线，正常继续
  }
  // 无论是否登录都要渲染用户 UI（登录按钮 / 用户信息）
  updateUserUI();

  const configuredDefault = getConfiguredDefaultBankId();
  let targetId = '';
  if (configuredDefault && hasBankById(configuredDefault)) {
    targetId = configuredDefault;
    localStorage.setItem(LS.activeBank, targetId);
  } else {
    targetId = localStorage.getItem(LS.activeBank) || '';
    if (!localStorage.getItem('ultra_pythonDefaultSet')) {
      if (!targetId || targetId === 'default') targetId = FALLBACK_DEFAULT_BANK_ID;
      localStorage.setItem(LS.activeBank, targetId);
      localStorage.setItem('ultra_pythonDefaultSet', '1');
    }
    if (!targetId || !hasBankById(targetId)) {
      targetId = FALLBACK_DEFAULT_BANK_ID;
    }
  }
  const ok = await loadBank(targetId, { silent: true });
  if (!ok && targetId !== FALLBACK_DEFAULT_BANK_ID) {
    localStorage.setItem(LS.activeBank, FALLBACK_DEFAULT_BANK_ID);
    await loadBank(FALLBACK_DEFAULT_BANK_ID);
  }
})();
