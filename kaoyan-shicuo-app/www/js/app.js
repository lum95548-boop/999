import { icons } from './icons.js';
import { db } from './db.js';
import {
  buildReviewQueue,
  calculateNextSchedule,
  calculateStreak,
  endOfToday,
  formatRelativeDue,
  getDateKey,
  getDaysUntilExam,
  getDueCount,
  getLast7DaysStats
} from './algorithm.js';
import { compressImageFile, ImageEditorController } from './imageEditor.js';
import { ScratchpadController } from './scratchpad.js';
import { createSampleMistakes, createSampleReviews } from './sampleData.js';
import { openPrintablePaperModal } from './paperExport.js';
import {
  isNativeApp,
  nativeShareTextFile,
  registerAndroidBackHandler,
  syncDailyReminder,
  syncNativeStatusBar,
  triggerHaptic
} from './nativeBridge.js';
import { AI_PRESETS, generateMistakeExplanation } from './aiVision.js';
import { createSampleFlashcards } from './flashcardData.js';
import { renderFlashcardsHomeSection } from './flashcardUI.js';

const PUSH_MODES = [
  { id: 'smart', label: '智能推荐', icon: 'sparkles', desc: '按遗忘曲线与真题权重智能排序' },
  { id: 'realExam', label: '历年真题', icon: 'award', desc: '专刷历年考研真题错题' },
  { id: 'weak', label: '顽固攻坚', icon: 'target', desc: '专攻反复出错的薄弱题' },
  { id: 'timed', label: '限时抽考', icon: 'timer', desc: '每题 3 分钟考场倒计时实战' },
  { id: 'starred', label: '压轴收藏', icon: 'star', desc: '只刷手动标星的重点题' },
  { id: 'random', label: '随机抽查', icon: 'shuffle', desc: '打乱顺序检验真实掌握度' }
];

const state = {
  tab: 'today',
  homeSubTab: 'mistakes', // 'mistakes' | 'flashcards'
  mistakes: [],
  flashcards: [],
  reviews: [],
  settings: null,
  pushMode: 'smart',
  fcDeck: 'all',
  fcMode: 'due',
  fcSession: null,
  libSearch: '',
  libSubject: 'all',
  libStatus: 'all',
  selectedMistakeId: null,
  lastSubject: '',
  lastSource: '',
  splitPadOpen: true,
  padPaper: 'paper-dot',
  pencilOnly: false,
  splitPadCtrl: null,
  session: null,
  reviewTimerId: null
};

function isWideScreen() {
  return window.innerWidth >= 960;
}

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 2200);
}

function hydrateStaticIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    if (icons[name]) el.innerHTML = icons[name];
  });
}

function applyTheme(dark) {
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const iconEl = document.getElementById('sidebarThemeIcon');
  const labelEl = document.getElementById('sidebarThemeLabel');
  if (iconEl) iconEl.innerHTML = dark ? icons.sun : icons.moon;
  if (labelEl) labelEl.textContent = dark ? '浅色模式' : '深色模式';
  syncNativeStatusBar(dark);
}

function updateNavBadges() {
  const dueCount = getDueCount(state.mistakes);
  const badge = document.getElementById('sidebarDueBadge');
  if (badge) {
    badge.textContent = dueCount;
    badge.hidden = dueCount === 0;
  }
}

async function reloadData() {
  state.mistakes = await db.getAllMistakes();
  state.flashcards = await db.getAllFlashcards();
  state.reviews = await db.getAllReviews();
  state.settings = await db.getSettings();
  applyTheme(state.settings.darkMode);
  updateNavBadges();
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.nav-item, .bottom-nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderCurrentView() {
  const container = document.getElementById('viewContainer');
  container.classList.toggle('wide-mode', state.tab === 'library');
  if (state.tab === 'today') renderTodayView(container);
  else if (state.tab === 'library') renderLibraryView(container);
  else if (state.tab === 'stats') renderStatsView(container);
  else if (state.tab === 'settings') renderSettingsView(container);
  hydrateStaticIcons(container);
}

/* ==================== 1. 极简清爽首页 ==================== */
function renderTodayView(container) {
  const todayKey = getDateKey();
  const todayReviewed = state.reviews.filter((r) => r.dateKey === todayKey).length;
  const dailyGoal = state.settings.dailyLimit || 15;
  const streak = calculateStreak(state.reviews);
  const daysLeft = getDaysUntilExam(state.settings.examDate);

  const queue = buildReviewQueue(state.mistakes, {
    mode: state.pushMode,
    subject: 'all',
    limit: dailyGoal
  });
  const fcDueCount = getDueCount(state.flashcards || []);
  const mistakeDueCount = getDueCount(state.mistakes || []);

  const currentModeObj = PUSH_MODES.find((m) => m.id === state.pushMode) || PUSH_MODES[0];
  const progressPct = Math.min(100, Math.round((todayReviewed / Math.max(1, dailyGoal)) * 100));
  const ringCircumference = 2 * Math.PI * 30;
  const ringOffset = ringCircumference * (1 - progressPct / 100);

  container.innerHTML = `
    <!-- 顶部极简栏 -->
    <div class="home-topbar">
      <div class="home-brand-row">
        <img src="./icons/icon-192.png" alt="奶蛙考研" class="home-mini-logo" />
        <div>
          <div class="home-title">奶蛙考研</div>
          <div class="home-countdown-sub" id="goTargetSettings">
            距考研 <strong>${daysLeft}</strong> 天 · ${esc(state.settings.studyStage || '强化期')}
          </div>
        </div>
      </div>
      <div class="home-top-actions">
        <button class="pill-btn" id="openPomodoroBtn" title="番茄专注钟">
          <span class="icon-slot" data-icon="timer" style="width:14px;height:14px;"></span>
          <span>专注</span>
        </button>
        <div class="pill-btn amber" title="连续打卡天数">
          <span class="icon-slot" data-icon="flame" style="width:14px;height:14px;"></span>
          <span>${streak}天</span>
        </div>
      </div>
    </div>

    <!-- 错题重刷 / 记忆闪卡 清爽分段切换 -->
    <div class="home-segment" id="homeSegment">
      <button class="home-seg-btn ${state.homeSubTab === 'mistakes' ? 'active' : ''}" data-subtab="mistakes">
        <span>📝 错题重刷</span>
        ${mistakeDueCount > 0 ? `<span class="seg-count">${mistakeDueCount}</span>` : ''}
      </button>
      <button class="home-seg-btn ${state.homeSubTab === 'flashcards' ? 'active' : ''}" data-subtab="flashcards">
        <span>⚡ 记忆闪卡</span>
        ${fcDueCount > 0 ? `<span class="seg-count">${fcDueCount}</span>` : ''}
      </button>
    </div>

    <div id="homeSubMount"></div>
  `;

  container.querySelector('#goTargetSettings')?.addEventListener('click', () => switchTab('settings'));
  container.querySelector('#openPomodoroBtn')?.addEventListener('click', () => openPomodoroModal());
  container.querySelectorAll('#homeSegment .home-seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.homeSubTab = btn.dataset.subtab;
      renderCurrentView();
    });
  });

  const subMount = container.querySelector('#homeSubMount');

  if (state.homeSubTab === 'flashcards') {
    renderFlashcardsHomeSection(subMount, {
      state,
      showToast,
      hydrateStaticIcons,
      reloadData,
      renderCurrentView
    });
    return;
  }

  subMount.innerHTML = `
    <!-- 核心行动主卡 -->
    <section class="hero-card">
      <div class="hero-top">
        <div>
          <div class="hero-kicker">
            <span class="icon-slot" data-icon="${currentModeObj.icon}"></span>
            <span>${currentModeObj.label}</span>
          </div>
          <h2 class="hero-title">
            ${queue.length > 0 ? `今日待重刷 ${queue.length} 题` : '今日任务已全部清空 🎉'}
          </h2>
          <p class="hero-desc">${currentModeObj.desc}</p>
        </div>
        <div class="progress-ring-wrap">
          <svg viewBox="0 0 76 76">
            <circle cx="38" cy="38" r="30" fill="none" stroke="rgba(245,158,11,0.16)" stroke-width="6.5"/>
            <circle cx="38" cy="38" r="30" fill="none" stroke="#EA8C00" stroke-width="6.5"
              stroke-linecap="round"
              stroke-dasharray="${ringCircumference.toFixed(1)}"
              stroke-dashoffset="${ringOffset.toFixed(1)}"/>
          </svg>
          <div class="progress-ring-text">
            <span>${todayReviewed}/${dailyGoal}</span>
            <small>今日进度</small>
          </div>
        </div>
      </div>

      <div class="hero-actions">
        <button class="btn-hero-primary" id="startReviewBtn" ${queue.length === 0 ? 'disabled' : ''}>
          <span class="icon-slot" data-icon="play"></span>
          <span>${state.pushMode === 'timed' ? '开始限时抽考' : '开始今日重刷'}</span>
        </button>
        ${
          queue.length > 0
            ? `<button class="btn-hero-ghost" id="heroPrintBtn" title="导出空白A4错题卷">
                <span class="icon-slot" data-icon="printer" style="width:16px;height:16px;"></span>
                <span>A4卷</span>
              </button>`
            : ''
        }
      </div>
    </section>

    <!-- 情境切换 -->
    <div class="mode-pills" id="modePills">
      ${PUSH_MODES.map(
        (m) => `
        <button class="mode-pill ${state.pushMode === m.id ? 'active' : ''}" data-mode="${m.id}">
          <span class="icon-slot" data-icon="${m.icon}"></span>
          <span>${m.label}</span>
        </button>
      `
      ).join('')}
    </div>

    <!-- 清爽单列待刷列表 -->
    <div class="section-header">
      <h3 class="section-title">待刷清单</h3>
      <span class="section-hint">点击任意题查看详情</span>
    </div>

    ${
      queue.length === 0
        ? `
      <div class="empty-state">
        <div class="empty-emoji">🐸</div>
        <div class="empty-title">奶蛙为你点赞，当前情境已刷完！</div>
        <div class="empty-desc">可以切换其他刷题模式，或点击底部拍照按钮收录新错题。</div>
        <button class="btn btn-primary" id="emptyCaptureBtn">拍照录新题</button>
      </div>
    `
        : `
      <div class="mistake-list">
        ${queue.map((m) => renderMistakeRowHtml(m)).join('')}
      </div>
    `
    }
  `;

  subMount.querySelector('#startReviewBtn')?.addEventListener('click', () => {
    if (queue.length > 0) startReviewSession(queue, { timed: state.pushMode === 'timed' });
  });
  subMount.querySelector('#heroPrintBtn')?.addEventListener('click', () => {
    openPrintablePaperModal(queue, `奶蛙考研 · ${currentModeObj.label}专项卷`);
  });
  subMount.querySelector('#emptyCaptureBtn')?.addEventListener('click', () => openCaptureModal());

  subMount.querySelectorAll('#modePills .mode-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pushMode = btn.dataset.mode;
      renderCurrentView();
    });
  });

  bindMistakeRowEvents(subMount);
}

/* ==================== 2. 极简错题本视图 ==================== */
function renderLibraryView(container) {
  const todayEnd = endOfToday();
  const subjects = ['all', ...new Set([...state.settings.subjects, ...state.mistakes.map((m) => m.subject)])];

  const q = state.libSearch.trim().toLowerCase();
  const filtered = state.mistakes.filter((m) => {
    if (state.libSubject !== 'all' && m.subject !== state.libSubject) return false;
    if (state.libStatus === 'due' && (m.nextReviewAt || 0) > todayEnd) return false;
    if (state.libStatus === 'learning' && m.status === 'mastered') return false;
    if (state.libStatus === 'mastered' && m.status !== 'mastered') return false;
    if (state.libStatus === 'starred' && !m.starred) return false;
    if (state.libStatus === 'realExam' && !(m.source || '').includes('真题')) return false;
    if (q) {
      const hay = `${m.title || ''} ${m.chapter || ''} ${m.source || ''} ${m.questionText || ''} ${m.hint || ''} ${m.answerText || ''} ${m.subject || ''} ${(m.errorTags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">错题本</h1>
        <p class="page-subtitle">共 ${state.mistakes.length} 题 · 当前显示 ${filtered.length} 题</p>
      </div>
      <button class="btn btn-secondary" id="libExportPaperBtn" ${filtered.length === 0 ? 'disabled' : ''} style="padding:8px 13px;font-size:13px;">
        <span class="icon-slot" data-icon="printer" style="width:16px;height:16px;"></span>
        <span>导出A4卷</span>
      </button>
    </div>

    <div class="filter-bar">
      <div class="search-row">
        <div class="search-box">
          <span class="icon-slot" data-icon="search"></span>
          <input class="search-input" id="libSearchInput" type="search" placeholder="搜索题目、考点、真题或笔记..." value="${esc(state.libSearch)}" />
        </div>
        <select class="form-select" id="libStatusSelect" style="width:108px;padding:10px 8px;font-size:13px;">
          <option value="all" ${state.libStatus === 'all' ? 'selected' : ''}>全部状态</option>
          <option value="due" ${state.libStatus === 'due' ? 'selected' : ''}>今日到期</option>
          <option value="realExam" ${state.libStatus === 'realExam' ? 'selected' : ''}>仅看真题</option>
          <option value="learning" ${state.libStatus === 'learning' ? 'selected' : ''}>未斩题</option>
          <option value="mastered" ${state.libStatus === 'mastered' ? 'selected' : ''}>已斩题</option>
          <option value="starred" ${state.libStatus === 'starred' ? 'selected' : ''}>压轴收藏</option>
        </select>
      </div>
      <div class="chip-scroll" id="libSubjectChips">
        ${subjects.map((sub) => `<button class="filter-chip ${state.libSubject === sub ? 'active' : ''}" data-subject="${esc(sub)}">${sub === 'all' ? '全部科目' : esc(sub)}</button>`).join('')}
      </div>
    </div>

    ${
      filtered.length === 0
        ? `
      <div class="empty-state">
        <div class="empty-emoji">📚</div>
        <div class="empty-title">暂无符合条件的错题</div>
        <div class="empty-desc">换个筛选条件试试，或点击拍照录入新错题。</div>
      </div>
    `
        : (() => {
            const activeItem =
              filtered.find((x) => x.id === state.selectedMistakeId) || filtered[0];
            state.selectedMistakeId = activeItem?.id || null;
            return `
            <div class="library-split-wrap">
              <div class="library-list-pane">
                <div class="mistake-list">${filtered.map((m) => renderMistakeRowHtml(m, m.id === state.selectedMistakeId)).join('')}</div>
              </div>
              <aside class="library-detail-pane" id="libDetailPane">
                ${activeItem ? renderInlineDetailHtml(activeItem) : ''}
              </aside>
            </div>
          `;
          })()
    }
  `;

  container.querySelector('#libExportPaperBtn')?.addEventListener('click', () => {
    if (filtered.length > 0) openPrintablePaperModal(filtered, '奶蛙考研 · 错题本重刷卷');
  });

  container.querySelector('#libSearchInput')?.addEventListener('input', (e) => {
    state.libSearch = e.target.value;
    renderCurrentView();
    const nextInput = document.getElementById('libSearchInput');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
    }
  });

  container.querySelector('#libStatusSelect')?.addEventListener('change', (e) => {
    state.libStatus = e.target.value;
    renderCurrentView();
  });

  container.querySelectorAll('#libSubjectChips .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libSubject = btn.dataset.subject;
      renderCurrentView();
    });
  });

  bindMistakeRowEvents(container, { splitMode: isWideScreen() });
  const detailPane = container.querySelector('#libDetailPane');
  const currentSelected = filtered.find((x) => x.id === state.selectedMistakeId);
  if (detailPane && currentSelected) {
    bindInlineDetailEvents(detailPane, currentSelected);
  }
}

function renderInlineDetailHtml(item) {
  const dueText = formatRelativeDue(item.nextReviewAt || Date.now(), item.status);
  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
      <div style="display:flex;align-items:center;gap:8px;min-width:0;">
        <span class="tag tag-primary">${esc(item.subject)}</span>
        <h2 style="font-size:17px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.title || '错题详情')}</h2>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button class="btn btn-secondary" data-inline-edit style="padding:7px 12px;font-size:12px;">编辑</button>
        <button class="btn btn-primary" data-inline-review style="padding:7px 12px;font-size:12px;">重刷</button>
      </div>
    </div>
    <div class="tag-row" style="margin-bottom:12px;">
      ${item.source ? `<span class="tag">${esc(item.source)}</span>` : ''}
      <span class="tag">${dueText}</span>
      <span class="tag tag-danger">错 ${item.wrongCount || 0} 次</span>
      ${(item.errorTags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
    </div>
    ${
      item.questionImage
        ? `<div class="review-img-frame" data-inline-qimg style="margin-bottom:12px;">
            <img src="${item.questionImage}" alt="题目图" />
            <span class="zoom-hint"><span class="icon-slot" data-icon="zoom"></span>放大</span>
          </div>`
        : ''
    }
    ${item.questionText ? `<div class="review-text-block" style="margin-bottom:12px;">${esc(item.questionText)}</div>` : ''}
    ${
      item.hint
        ? `<div class="hint-card" style="margin-bottom:12px;">
            <div class="hint-title"><span class="icon-slot" data-icon="bulb" style="width:15px;height:15px;"></span>思路提示</div>
            <div style="font-size:14px;">${esc(item.hint)}</div>
          </div>`
        : ''
    }
    <div class="answer-card" style="box-shadow:none;">
      <div class="answer-header" style="justify-content:space-between;">
        <span style="display:inline-flex;align-items:center;gap:6px;"><span class="icon-slot" data-icon="check"></span><span>完整解析</span></span>
        ${item.questionImage ? `<button class="tool-btn tool-btn-ai" data-inline-ai style="padding:4px 10px;font-size:11px;">✨ ${item.answerText ? 'AI 重生解析' : 'AI 补全解析'}</button>` : ''}
      </div>
      ${item.answerImage ? `<img src="${item.answerImage}" data-inline-aimg style="border-radius:10px;margin-bottom:10px;cursor:zoom-in;" />` : ''}
      <div class="review-text-block" style="margin-top:0;">${esc(item.answerText || '暂未录入文字解析，可点击右上角「✨ AI 补全解析」一键生成。')}</div>
    </div>
    <div style="margin-top:14px;display:flex;justify-content:flex-end;">
      <button class="btn btn-danger" data-inline-del style="padding:7px 12px;font-size:12px;">删除此题</button>
    </div>
  `;
}

function bindInlineDetailEvents(pane, item) {
  pane.querySelector('[data-inline-qimg]')?.addEventListener('click', () => openLightbox(item.questionImage));
  pane.querySelector('[data-inline-aimg]')?.addEventListener('click', () => openLightbox(item.answerImage));
  pane.querySelector('[data-inline-edit]')?.addEventListener('click', () => openCaptureModal(item));
  pane.querySelector('[data-inline-review]')?.addEventListener('click', () => startReviewSession([item], { timed: false }));
  pane.querySelector('[data-inline-ai]')?.addEventListener('click', async (e) => {
    await runQuickAiExplain(item, e.currentTarget, async () => {
      await reloadData();
      renderCurrentView();
    });
  });
  pane.querySelector('[data-inline-del]')?.addEventListener('click', async () => {
    if (!confirm('确定要删除这道错题吗？')) return;
    await db.deleteMistake(item.id);
    await reloadData();
    showToast('已删除');
    renderCurrentView();
  });
}

async function runQuickAiExplain(item, btnEl, onUpdated) {
  if (!state.settings.aiApiKey) {
    showToast('请先在「我的 → AI 解析设置」中填入 API Key');
    return;
  }
  if (!item.questionImage) {
    showToast('该题没有题目照片，无法识图生成解析');
    return;
  }
  const origText = btnEl.textContent;
  btnEl.disabled = true;
  btnEl.textContent = '生成中...';
  try {
    const explanation = await generateMistakeExplanation({
      imageDataUrl: item.questionImage,
      baseUrl: state.settings.aiBaseUrl,
      apiKey: state.settings.aiApiKey,
      model: state.settings.aiModel
    });
    const latest = (await db.getMistake(item.id)) || item;
    latest.answerText = explanation;
    item.answerText = explanation;
    await db.saveMistake(latest);
    triggerHaptic('success');
    showToast('✨ AI 解析已生成并保存！');
    if (onUpdated) await onUpdated(latest);
  } catch (err) {
    showToast(err.message || 'AI 生成解析失败');
  } finally {
    btnEl.disabled = false;
    btnEl.textContent = origText;
  }
}

function renderMistakeRowHtml(m, isSelected = false) {
  const dueText = formatRelativeDue(m.nextReviewAt || Date.now(), m.status);
  const isOverdue = (m.nextReviewAt || 0) <= endOfToday() && m.status !== 'mastered';
  const isMastered = m.status === 'mastered';

  return `
    <article class="mistake-row-card ${isSelected ? 'selected' : ''}" data-id="${esc(m.id)}">
      <div class="row-thumb">
        ${m.questionImage ? `<img src="${m.questionImage}" alt="${esc(m.title)}" loading="lazy" />` : esc(m.subject)}
      </div>
      <div class="row-main">
        <div class="row-title">${esc(m.title || m.questionText || '未命名错题')}</div>
        <div class="row-meta">
          <span class="tag tag-primary">${esc(m.subject)}</span>
          ${m.source ? `<span class="tag">${esc(m.source)}</span>` : ''}
          ${(m.wrongCount || 0) >= 2 ? `<span class="tag tag-danger">错${m.wrongCount}次</span>` : ''}
        </div>
      </div>
      <div class="row-right">
        <button class="star-mini-btn ${m.starred ? 'starred' : ''}" data-star-id="${esc(m.id)}" title="收藏">
          <span class="icon-slot" style="width:17px;height:17px;" data-icon="${m.starred ? 'starFilled' : 'star'}"></span>
        </button>
        <span class="due-chip ${isOverdue ? 'overdue' : isMastered ? 'mastered' : ''}">${dueText}</span>
      </div>
    </article>
  `;
}

function bindMistakeRowEvents(root, { splitMode = false } = {}) {
  root.querySelectorAll('[data-star-id]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const item = state.mistakes.find((x) => x.id === btn.dataset.starId);
      if (!item) return;
      item.starred = !item.starred;
      await db.saveMistake(item);
      showToast(item.starred ? '已加入压轴收藏' : '已取消收藏');
      renderCurrentView();
    });
  });

  root.querySelectorAll('.mistake-row-card').forEach((card) => {
    card.addEventListener('click', () => {
      const item = state.mistakes.find((x) => x.id === card.dataset.id);
      if (!item) return;
      if (splitMode && state.tab === 'library') {
        state.selectedMistakeId = item.id;
        renderCurrentView();
      } else {
        openDetailModal(item);
      }
    });
  });
}

/* ==================== 3. 备考学情视图 ==================== */
function renderStatsView(container) {
  const totalReviews = state.reviews.length;
  const passedReviews = state.reviews.filter((r) => r.rating === 'good' || r.rating === 'easy').length;
  const passRate = totalReviews > 0 ? Math.round((passedReviews / totalReviews) * 100) : 0;
  const masteredCount = state.mistakes.filter((m) => m.status === 'mastered').length;
  const masteredRate = state.mistakes.length > 0 ? Math.round((masteredCount / state.mistakes.length) * 100) : 0;
  const realExamCount = state.mistakes.filter((m) => (m.source || '').includes('真题')).length;

  const last7 = getLast7DaysStats(state.reviews);
  const maxBar = Math.max(4, ...last7.map((d) => d.total));

  const subMap = new Map();
  state.mistakes.forEach((m) => {
    const entry = subMap.get(m.subject) || { subject: m.subject, total: 0, mastered: 0 };
    entry.total += 1;
    if (m.status === 'mastered') entry.mastered += 1;
    subMap.set(m.subject, entry);
  });
  const subjectStats = [...subMap.values()].sort((a, b) => b.total - a.total);

  const tagMap = new Map();
  state.mistakes.forEach((m) => {
    (m.errorTags || []).forEach((t) => tagMap.set(t, (tagMap.get(t) || 0) + 1));
  });
  const topTags = [...tagMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxTagCount = Math.max(1, ...topTags.map((x) => x[1]));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">备考学情</h1>
        <p class="page-subtitle">看清薄弱环节，稳步提分</p>
      </div>
    </div>

    <div class="mini-stats-grid">
      <div class="mini-stat-card">
        <span class="mini-stat-value" style="color: var(--primary)">${totalReviews}</span>
        <span class="mini-stat-label">累计重刷题次</span>
      </div>
      <div class="mini-stat-card">
        <span class="mini-stat-value" style="color: var(--emerald)">${passRate}%</span>
        <span class="mini-stat-label">重刷通过率</span>
      </div>
      <div class="mini-stat-card">
        <span class="mini-stat-value" style="color: var(--sky)">${masteredRate}%</span>
        <span class="mini-stat-label">总体斩题率</span>
      </div>
      <div class="mini-stat-card">
        <span class="mini-stat-value" style="color: var(--amber)">${realExamCount} 题</span>
        <span class="mini-stat-label">历年真题错题</span>
      </div>
    </div>

    <div class="card" style="margin-bottom: 14px;">
      <div class="section-header" style="margin-top: 0;">
        <h3 class="section-title">近 7 天重刷趋势</h3>
      </div>
      <div class="bar-chart">
        ${last7
          .map((d) => {
            const hPct = Math.round((d.total / maxBar) * 100);
            return `
            <div class="bar-col">
              <span class="bar-num">${d.total || ''}</span>
              <div class="bar-track">
                <div class="bar-fill" style="height: ${d.total === 0 ? 0 : Math.max(8, hPct)}%"></div>
              </div>
              <span class="bar-label">${d.label}</span>
            </div>
          `;
          })
          .join('')}
      </div>
    </div>

    <div class="stats-grid">
      <div class="card">
        <h3 class="section-title" style="margin-bottom: 14px;">各科目斩题进度</h3>
        ${
          subjectStats.length === 0
            ? `<p class="page-subtitle">暂无错题数据</p>`
            : subjectStats
                .map((s) => {
                  const pct = Math.round((s.mastered / s.total) * 100);
                  return `
                <div class="progress-row">
                  <div class="progress-row-head">
                    <strong>${esc(s.subject)}</strong>
                    <span>${s.mastered}/${s.total} (${pct}%)</span>
                  </div>
                  <div class="progress-bar-bg"><div class="progress-bar-fg" style="width:${pct}%"></div></div>
                </div>
              `;
                })
                .join('')
        }
      </div>

      <div class="card">
        <h3 class="section-title" style="margin-bottom: 14px;">高频失分原因</h3>
        ${
          topTags.length === 0
            ? `<p class="page-subtitle">录题时标记错因，自动生成诊断</p>`
            : topTags
                .map(([tag, count]) => {
                  const pct = Math.round((count / maxTagCount) * 100);
                  return `
                <div class="progress-row">
                  <div class="progress-row-head">
                    <span>${esc(tag)}</span>
                    <strong>${count} 题</strong>
                  </div>
                  <div class="progress-bar-bg"><div class="progress-bar-fg" style="width:${pct}%;background:linear-gradient(90deg,#F59E0B,#F43F5E);"></div></div>
                </div>
              `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

/* ==================== 4. 我的 & 自定义科目增删 ==================== */
function renderSettingsView(container) {
  const s = state.settings;
  const nativeMode = isNativeApp();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">我的与设置</h1>
        <p class="page-subtitle">${nativeMode ? '奶蛙考研 · 独立原生版' : '奶蛙考研 · 预览模式'}</p>
      </div>
    </div>

    <div class="card" style="margin-bottom: 14px;">
      <h3 class="section-title" style="margin-bottom: 12px;">考研目标</h3>
      <div class="form-group">
        <label class="form-label">目标院校 / 备考宣言</label>
        <input class="form-input" id="setTargetSchool" value="${esc(s.targetSchool)}" placeholder="例如：冲击理想院校 · 一战上岸" />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">初试日期</label>
          <input class="form-input" type="date" id="setExamDate" value="${esc(s.examDate)}" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">备考阶段</label>
          <select class="form-select" id="setStudyStage">
            ${['基础期', '强化期', '冲刺期'].map((st) => `<option value="${st}" ${s.studyStage === st ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <!-- 自定义科目：支持自由添加与删除 -->
    <div class="card" style="margin-bottom: 14px;">
      <div class="section-header" style="margin-top:0;">
        <h3 class="section-title">考研科目管理</h3>
        <span class="section-hint">点击 × 可删除科目</span>
      </div>
      <div class="selectable-chips" style="margin-bottom: 12px;" id="subjectManageList">
        ${s.subjects
          .map(
            (sub) => `
          <span class="subject-chip-item">
            <span>${esc(sub)}</span>
            <button type="button" class="subject-del-btn" data-del-subject="${esc(sub)}" title="删除科目">×</button>
          </span>
        `
          )
          .join('')}
      </div>
      <div style="display: flex; gap: 8px;">
        <input class="form-input" id="newSubjectInput" placeholder="添加自定义科目（如：808电路、法硕、333）" />
        <button class="btn btn-primary" id="addSubjectBtn" style="white-space: nowrap;">添加</button>
      </div>
    </div>

    <!-- 自定义习题册 / 题源：支持自由添加与删除 -->
    <div class="card" style="margin-bottom: 14px;">
      <div class="section-header" style="margin-top:0;">
        <h3 class="section-title">习题册 / 题源管理</h3>
        <span class="section-hint">点击 × 可删除题源</span>
      </div>
      <div class="selectable-chips" style="margin-bottom: 12px;" id="sourceManageList">
        ${(s.sources || [])
          .map(
            (src) => `
          <span class="subject-chip-item">
            <span>${esc(src)}</span>
            <button type="button" class="subject-del-btn" data-del-source="${esc(src)}" title="删除题源">×</button>
          </span>
        `
          )
          .join('')}
      </div>
      <div style="display: flex; gap: 8px;">
        <input class="form-input" id="newSourceInput" placeholder="添加习题册（如：张宇1000、李林880、王道408、黄皮书）" />
        <button class="btn btn-primary" id="addSourceBtn" style="white-space: nowrap;">添加</button>
      </div>
    </div>

    <div class="card" style="margin-bottom: 14px;">
      <div class="setting-item">
        <div>
          <div class="setting-title">每日定时提醒</div>
          <div class="setting-desc">原生系统通知提醒今日重刷</div>
        </div>
        <button class="switch ${s.reminderEnabled ? 'on' : ''}" id="setReminderSwitch"></button>
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">提醒时间</div>
          <div class="setting-desc">建议设在晚自习复盘时段</div>
        </div>
        <input class="form-input" type="time" id="setReminderTime" value="${esc(s.reminderTime || '20:30')}" style="width:116px;" />
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">每日推送上限</div>
          <div class="setting-desc">合理控量，保持每天刷完的成就感</div>
        </div>
        <select class="form-select" id="setDailyLimit" style="width: 112px;">
          ${[10, 15, 20, 30, 50].map((n) => `<option value="${n}" ${s.dailyLimit === n ? 'selected' : ''}>${n} 题/天</option>`).join('')}
        </select>
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">遗忘曲线强度</div>
          <div class="setting-desc">冲刺期可调高复习频率</div>
        </div>
        <select class="form-select" id="setStrategy" style="width: 138px;">
          <option value="intensive" ${s.strategy === 'intensive' ? 'selected' : ''}>冲刺加密</option>
          <option value="balanced" ${s.strategy === 'balanced' ? 'selected' : ''}>标准艾宾浩斯</option>
          <option value="relaxed" ${s.strategy === 'relaxed' ? 'selected' : ''}>基础稳健</option>
        </select>
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">深色护眼模式</div>
          <div class="setting-desc">夜间刷题柔和不刺眼</div>
        </div>
        <button class="switch ${s.darkMode ? 'on' : ''}" id="setDarkSwitch"></button>
      </div>
    </div>

    <div class="card" style="margin-bottom: 14px;">
      <div class="section-header" style="margin-top:0;">
        <h3 class="section-title">AI 解析设置（可选）</h3>
        <span class="section-hint">填入自有 Key，拍题一键生成标准解析</span>
      </div>
      <div class="form-group">
        <label class="form-label">快捷平台预设</label>
        <select class="form-select" id="setAiPreset">
          <option value="">选择常用多模态模型预设...</option>
          ${AI_PRESETS.map((p) => `<option value="${p.id}" ${s.aiModel === p.model ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">API Base URL</label>
        <input class="form-input" id="setAiBaseUrl" value="${esc(s.aiBaseUrl || '')}" placeholder="https://open.bigmodel.cn/api/paas/v4" />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">模型名称</label>
          <input class="form-input" id="setAiModel" value="${esc(s.aiModel || '')}" placeholder="glm-4v-flash" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">API Key（仅存本机）</label>
          <input class="form-input" type="password" id="setAiKey" value="${esc(s.aiApiKey || '')}" placeholder="sk-..." />
        </div>
      </div>
    </div>

    <div class="card">
      <h3 class="section-title" style="margin-bottom: 10px;">数据备份与管理</h3>
      <div style="display: flex; flex-wrap: wrap; gap: 8px;">
        <button class="btn btn-secondary" id="exportBackupBtn"><span class="icon-slot" data-icon="download"></span><span>${nativeMode ? '分享 / 导出备份' : '导出备份'}</span></button>
        <label class="btn btn-secondary" style="cursor: pointer;">
          <span class="icon-slot" data-icon="upload"></span><span>导入恢复</span>
          <input type="file" id="importBackupInput" accept="application/json" hidden />
        </label>
        <button class="btn btn-secondary" id="restoreSampleBtn">恢复示例题</button>
        <button class="btn btn-danger" id="clearAllBtn">清空数据</button>
      </div>
    </div>
  `;

  const saveReminder = async () => {
    await db.saveSettings(state.settings);
    const res = await syncDailyReminder({
      enabled: state.settings.reminderEnabled,
      timeStr: state.settings.reminderTime,
      daysLeft: getDaysUntilExam(state.settings.examDate),
      dueCount: getDueCount(state.mistakes)
    });
    if (res.ok) {
      showToast(state.settings.reminderEnabled ? `已设定每天 ${state.settings.reminderTime} 提醒` : '已关闭每日提醒');
    } else if (res.reason === 'web_preview') {
      showToast('已保存提醒设置');
    }
  };

  container.querySelector('#setTargetSchool').addEventListener('change', async (e) => {
    state.settings.targetSchool = e.target.value.trim() || '考研一战上岸';
    await db.saveSettings(state.settings);
    showToast('已更新考研目标');
  });
  container.querySelector('#setExamDate').addEventListener('change', async (e) => {
    state.settings.examDate = e.target.value;
    await saveReminder();
    showToast('已更新初试倒计时');
  });
  container.querySelector('#setStudyStage').addEventListener('change', async (e) => {
    state.settings.studyStage = e.target.value;
    await db.saveSettings(state.settings);
    showToast(`已切换至${state.settings.studyStage}`);
  });

  // 自定义删除科目
  container.querySelectorAll('[data-del-subject]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sub = btn.dataset.delSubject;
      if (state.settings.subjects.length <= 1) {
        return showToast('至少保留 1 个考研科目哦');
      }
      const usedCount = state.mistakes.filter((m) => m.subject === sub).length;
      if (usedCount > 0 && !confirm(`「${sub}」下已有 ${usedCount} 道错题，删除该科目标签不会删掉已有错题，确认删除吗？`)) {
        return;
      }
      state.settings.subjects = state.settings.subjects.filter((x) => x !== sub);
      if (state.libSubject === sub) state.libSubject = 'all';
      await db.saveSettings(state.settings);
      showToast(`已删除科目：${sub}`);
      renderCurrentView();
    });
  });

  // 自定义添加科目
  const doAddSubject = async () => {
    const input = container.querySelector('#newSubjectInput');
    const val = input.value.trim();
    if (!val) return;
    if (state.settings.subjects.includes(val)) return showToast('该科目已存在');
    state.settings.subjects.push(val);
    await db.saveSettings(state.settings);
    showToast(`已添加科目：${val}`);
    renderCurrentView();
  };
  container.querySelector('#addSubjectBtn').addEventListener('click', doAddSubject);
  container.querySelector('#newSubjectInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doAddSubject();
  });

  // 自定义删除习题册 / 题源
  container.querySelectorAll('[data-del-source]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const src = btn.dataset.delSource;
      if ((state.settings.sources || []).length <= 1) {
        return showToast('至少保留 1 个习题册/题源哦');
      }
      const usedCount = state.mistakes.filter((m) => m.source === src).length;
      if (usedCount > 0 && !confirm(`「${src}」下已有 ${usedCount} 道错题，删除该题源标签不会删掉已有错题，确认删除吗？`)) {
        return;
      }
      state.settings.sources = state.settings.sources.filter((x) => x !== src);
      await db.saveSettings(state.settings);
      showToast(`已删除题源：${src}`);
      renderCurrentView();
    });
  });

  // 自定义添加习题册 / 题源
  const doAddSource = async () => {
    const input = container.querySelector('#newSourceInput');
    const val = input.value.trim();
    if (!val) return;
    if ((state.settings.sources || []).includes(val)) return showToast('该题源已存在');
    state.settings.sources = [...(state.settings.sources || []), val];
    await db.saveSettings(state.settings);
    showToast(`已添加习题册：${val}`);
    renderCurrentView();
  };
  container.querySelector('#addSourceBtn').addEventListener('click', doAddSource);
  container.querySelector('#newSourceInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doAddSource();
  });

  container.querySelector('#setReminderSwitch').addEventListener('click', async () => {
    state.settings.reminderEnabled = !state.settings.reminderEnabled;
    await saveReminder();
    renderCurrentView();
  });
  container.querySelector('#setReminderTime').addEventListener('change', async (e) => {
    state.settings.reminderTime = e.target.value;
    await saveReminder();
  });
  container.querySelector('#setDailyLimit').addEventListener('change', async (e) => {
    state.settings.dailyLimit = Number(e.target.value);
    await db.saveSettings(state.settings);
    showToast('已更新每日推送上限');
  });
  container.querySelector('#setStrategy').addEventListener('change', async (e) => {
    state.settings.strategy = e.target.value;
    await db.saveSettings(state.settings);
    showToast('已更新遗忘曲线强度');
  });
  container.querySelector('#setDarkSwitch').addEventListener('click', async () => {
    state.settings.darkMode = !state.settings.darkMode;
    await db.saveSettings(state.settings);
    applyTheme(state.settings.darkMode);
    renderCurrentView();
  });

  // AI 配置保存
  container.querySelector('#setAiPreset').addEventListener('change', async (e) => {
    const preset = AI_PRESETS.find((p) => p.id === e.target.value);
    if (!preset) return;
    state.settings.aiBaseUrl = preset.baseUrl;
    state.settings.aiModel = preset.model;
    await db.saveSettings(state.settings);
    showToast(`已切换为 ${preset.label}`);
    renderCurrentView();
  });
  container.querySelector('#setAiBaseUrl').addEventListener('change', async (e) => {
    state.settings.aiBaseUrl = e.target.value.trim();
    await db.saveSettings(state.settings);
    showToast('已保存 API 地址');
  });
  container.querySelector('#setAiModel').addEventListener('change', async (e) => {
    state.settings.aiModel = e.target.value.trim();
    await db.saveSettings(state.settings);
    showToast('已保存模型名');
  });
  container.querySelector('#setAiKey').addEventListener('change', async (e) => {
    state.settings.aiApiKey = e.target.value.trim();
    await db.saveSettings(state.settings);
    showToast('API Key 已安全保存在本机');
  });

  container.querySelector('#exportBackupBtn').addEventListener('click', async () => {
    const data = await db.exportAll();
    const jsonStr = JSON.stringify(data, null, 2);
    const filename = `奶蛙考研备份_${getDateKey()}.json`;
    if (isNativeApp()) {
      const shared = await nativeShareTextFile(filename, jsonStr, '奶蛙考研数据备份');
      if (shared) return;
    }
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast('备份已导出');
  });
  container.querySelector('#importBackupInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await db.importAll(JSON.parse(await file.text()));
      await reloadData();
      showToast('备份已恢复！');
      renderCurrentView();
    } catch (err) {
      showToast('导入失败：' + err.message);
    }
  });
  container.querySelector('#restoreSampleBtn').addEventListener('click', async () => {
    for (const sItem of createSampleMistakes()) await db.saveMistake(sItem);
    await reloadData();
    showToast('已恢复 5 道考研示例题');
  });
  container.querySelector('#clearAllBtn').addEventListener('click', async () => {
    if (!confirm('确定要清空全部错题与刷题记录吗？')) return;
    await db.clearAllMistakes();
    await db.clearAllReviews();
    await reloadData();
    showToast('已清空全部数据');
    renderCurrentView();
  });
}

/* ==================== 5. 拍题录入 / 编辑弹窗 ==================== */
function openCaptureModal(editingItem = null) {
  const isEdit = Boolean(editingItem);
  const overlay = document.getElementById('overlayRoot');
  let questionDataUrl = editingItem?.questionImage || '';
  let answerDataUrl = editingItem?.answerImage || '';
  let selectedTags = new Set(editingItem?.errorTags || []);
  let difficulty = editingItem?.difficulty || 3;
  let editorCtrl = null;

  const defaultSubject =
    editingItem?.subject ||
    (state.lastSubject && state.settings.subjects.includes(state.lastSubject) ? state.lastSubject : state.settings.subjects[0]);
  const defaultSource =
    editingItem?.source ||
    (state.lastSource && (state.settings.sources || []).includes(state.lastSource) ? state.lastSource : (state.settings.sources || [])[0] || '');
  const hasMoreFilled = Boolean(editingItem?.hint || editingItem?.questionText || editingItem?.answerImage);

  overlay.innerHTML = `
    <div class="modal-backdrop" id="captureBackdrop">
      <div class="modal-sheet">
        <div class="modal-header">
          <h2 class="modal-title">${isEdit ? '编辑错题' : '拍照录题'}</h2>
          <button class="btn-icon" id="closeCaptureBtn"><span class="icon-slot" data-icon="close"></span></button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <div id="questionUploadZone" class="capture-dropzone" ${questionDataUrl ? 'hidden' : ''}>
              <div style="font-size: 28px; margin-bottom: 4px;">📷</div>
              <div style="font-weight: 700; font-size: 14px;">拍下错题，支持裁剪单题 & 扫描去灰 & 涂白</div>
              <div class="capture-btn-row">
                <label class="btn btn-primary" style="cursor: pointer;">
                  <span class="icon-slot" data-icon="camera"></span><span>拍照上传</span>
                  <input type="file" id="cameraInput" accept="image/*" capture="environment" hidden />
                </label>
                <label class="btn btn-secondary" style="cursor: pointer;">
                  <span class="icon-slot" data-icon="image"></span><span>相册选图</span>
                  <input type="file" id="galleryInput" accept="image/*" hidden />
                </label>
              </div>
            </div>

            <div id="questionEditorWrap" ${questionDataUrl ? '' : 'hidden'}>
              <div class="editor-stage"><canvas id="questionEditorCanvas"></canvas></div>
              <div class="editor-toolbar">
                <button type="button" class="tool-btn" id="toolCropBtn" title="拖拽框选裁剪出单道错题"><span class="icon-slot" data-icon="crop"></span><span>裁剪单题</span></button>
                <button type="button" class="tool-btn active" id="toolConfirmCropBtn" hidden><span class="icon-slot" data-icon="check"></span><span>确认裁剪</span></button>
                <button type="button" class="tool-btn" id="toolRemoveInkBtn" title="一键去除红笔/蓝笔手写订正，保留黑色题干"><span class="icon-slot" data-icon="sparkles"></span><span>去红蓝笔</span></button>
                <button type="button" class="tool-btn" id="toolBrushBtn"><span class="icon-slot" data-icon="eraser"></span><span>涂白答案</span></button>
                <input type="range" id="brushSizeRange" min="12" max="64" value="28" style="width: 68px; display: none;" />
                <button type="button" class="tool-btn" id="toolEnhanceBtn"><span class="icon-slot" data-icon="wand"></span><span>扫描增强</span></button>
                <button type="button" class="tool-btn" id="toolRotateBtn"><span class="icon-slot" data-icon="rotate"></span><span>旋转</span></button>
                <button type="button" class="tool-btn" id="toolUndoBtn" disabled><span class="icon-slot" data-icon="undo"></span><span>撤销</span></button>
                <button type="button" class="tool-btn tool-btn-ai" id="toolAiParseBtn" title="使用 AI 根据当前错题图直接生成标准解析"><span class="icon-slot" data-icon="sparkles"></span><span>AI 生成解析</span></button>
                <button type="button" class="tool-btn" id="toolClearImgBtn" style="margin-left:auto;color:var(--rose);"><span class="icon-slot" data-icon="trash"></span><span>重拍</span></button>
              </div>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">所属科目</label>
              <div style="display:flex;gap:6px;">
                <select class="form-select" id="capSubject">
                  ${state.settings.subjects.map((sub) => `<option value="${esc(sub)}" ${defaultSubject === sub ? 'selected' : ''}>${esc(sub)}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-secondary" id="quickAddSubBtn" style="padding:0 11px;" title="快速添加新科目">+</button>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">题目来源 / 习题册</label>
              <div style="display:flex;gap:6px;">
                <select class="form-select" id="capSource">
                  ${(state.settings.sources || []).map((src) => `<option value="${esc(src)}" ${defaultSource === src ? 'selected' : ''}>${esc(src)}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-secondary" id="quickAddSourceBtn" style="padding:0 11px;" title="快速添加新习题册">+</button>
              </div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">题目标题 / 考点（选填）</label>
            <input class="form-input" id="capTitle" placeholder="如：高数泰勒展开 / 线代秩1特征值" value="${esc(editingItem?.title || '')}" />
          </div>

          <div class="form-group">
            <label class="form-label">失分错因（选填）</label>
            <div class="selectable-chips" id="capTagChips">
              ${state.settings.errorTags.map((t) => `<button type="button" class="sel-chip ${selectedTags.has(t) ? 'active' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">标准解析（可点上方「✨ AI 生成解析」自动填入）</label>
            <textarea class="form-textarea" id="capAnswerText" placeholder="记录标准解法与避坑提醒，刷题时默认隐藏...">${esc(editingItem?.answerText || '')}</textarea>
          </div>

          <!-- 极简折叠次要选填项，让手机一屏完成拍题 -->
          <details class="more-fields" ${hasMoreFilled ? 'open' : ''}>
            <summary>
              <span>展开更多选填项（思路提示 / 文字题干 / 解析图）</span>
              <span>▾</span>
            </summary>
            <div class="form-group">
              <label class="form-label">💡 一句话思路提示（刷题卡壳时先点开它）</label>
              <input class="form-input" id="capHint" placeholder="写一句点醒自己的解题钥匙..." value="${esc(editingItem?.hint || '')}" />
            </div>

            <div class="form-group">
              <label class="form-label">文字题干补充（无照片时必填）</label>
              <textarea class="form-textarea" id="capQuestionText" placeholder="也可粘贴文字题干...">${esc(editingItem?.questionText || '')}</textarea>
            </div>

            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label">解析参考图（可选）</label>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <label class="btn btn-secondary" style="cursor:pointer;padding:8px 14px;font-size:13px;">
                  <span class="icon-slot" data-icon="image"></span>
                  <span>${answerDataUrl ? '更换解析图' : '上传解析图'}</span>
                  <input type="file" id="answerImgInput" accept="image/*" hidden />
                </label>
                <button type="button" class="btn btn-danger" id="removeAnswerImgBtn" style="padding:8px 12px;font-size:13px;" ${answerDataUrl ? '' : 'hidden'}>移除</button>
              </div>
              <img id="answerImgPreview" src="${answerDataUrl}" style="margin-top:10px;max-height:170px;border-radius:10px;border:1px solid var(--border);${answerDataUrl ? '' : 'display:none;'}" />
            </div>
          </details>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" id="cancelCaptureBtn">取消</button>
          ${!isEdit ? `<button class="btn btn-secondary" id="saveAndNextBtn">保存并录下一题</button>` : ''}
          <button class="btn btn-primary" id="saveCaptureBtn">${isEdit ? '保存修改' : '保存错题'}</button>
        </div>
      </div>
    </div>
  `;

  hydrateStaticIcons(overlay);

  const canvas = overlay.querySelector('#questionEditorCanvas');
  const uploadZone = overlay.querySelector('#questionUploadZone');
  const editorWrap = overlay.querySelector('#questionEditorWrap');
  const toolBrushBtn = overlay.querySelector('#toolBrushBtn');
  const toolCropBtn = overlay.querySelector('#toolCropBtn');
  const toolConfirmCropBtn = overlay.querySelector('#toolConfirmCropBtn');
  const toolAiParseBtn = overlay.querySelector('#toolAiParseBtn');
  const brushSizeRange = overlay.querySelector('#brushSizeRange');
  const toolUndoBtn = overlay.querySelector('#toolUndoBtn');

  editorCtrl = new ImageEditorController(canvas, () => {
    toolUndoBtn.disabled = !editorCtrl.canUndo();
    toolCropBtn.classList.toggle('active', editorCtrl.cropMode);
    toolConfirmCropBtn.hidden = !editorCtrl.hasValidCropSelection();
  });
  if (questionDataUrl) editorCtrl.loadDataUrl(questionDataUrl);

  async function handleQuestionFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    questionDataUrl = await compressImageFile(file);
    uploadZone.hidden = true;
    editorWrap.hidden = false;
    await editorCtrl.loadDataUrl(questionDataUrl);
    // 拍完/选图后自动弹出 8 点裁剪框，省一步点击
    editorCtrl.startCrop();
    showToast('已自动弹出裁剪框：微调四边后点「确认裁剪」，不需裁剪可直接保存');
  }

  overlay.querySelector('#cameraInput').addEventListener('change', (e) => handleQuestionFile(e.target.files?.[0]));
  overlay.querySelector('#galleryInput').addEventListener('change', (e) => handleQuestionFile(e.target.files?.[0]));
  uploadZone.addEventListener('dragover', (e) => e.preventDefault());
  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    handleQuestionFile(e.dataTransfer.files?.[0]);
  });

  const pasteHandler = (e) => {
    for (const it of e.clipboardData?.items || []) {
      if (it.type.startsWith('image/')) {
        handleQuestionFile(it.getAsFile());
        break;
      }
    }
  };
  window.addEventListener('paste', pasteHandler);

  // 快捷新增科目
  overlay.querySelector('#quickAddSubBtn').addEventListener('click', async () => {
    const name = prompt('输入新科目名称（如：808电路、法硕、333）：');
    const val = (name || '').trim();
    if (!val) return;
    if (!state.settings.subjects.includes(val)) {
      state.settings.subjects.push(val);
      await db.saveSettings(state.settings);
    }
    const sel = overlay.querySelector('#capSubject');
    sel.innerHTML = state.settings.subjects.map((sub) => `<option value="${esc(sub)}" ${sub === val ? 'selected' : ''}>${esc(sub)}</option>`).join('');
    showToast(`已新增科目：${val}`);
  });

  // 快捷新增习题册 / 题源
  overlay.querySelector('#quickAddSourceBtn').addEventListener('click', async () => {
    const name = prompt('输入新习题册/题源名称（如：张宇1000、李林880、王道408）：');
    const val = (name || '').trim();
    if (!val) return;
    if (!state.settings.sources.includes(val)) {
      state.settings.sources.push(val);
      await db.saveSettings(state.settings);
    }
    const sel = overlay.querySelector('#capSource');
    sel.innerHTML = state.settings.sources.map((src) => `<option value="${esc(src)}" ${src === val ? 'selected' : ''}>${esc(src)}</option>`).join('');
    showToast(`已新增习题册：${val}`);
  });

  toolCropBtn.addEventListener('click', () => {
    if (editorCtrl.cropMode) {
      editorCtrl.cancelCrop();
    } else {
      toolBrushBtn.classList.remove('active');
      brushSizeRange.style.display = 'none';
      editorCtrl.startCrop();
      showToast('拖动四个角或四条边微调选框，框内可移动，完成后点「确认裁剪」');
    }
  });
  toolConfirmCropBtn.addEventListener('click', () => {
    if (editorCtrl.applyCrop()) {
      triggerHaptic('light');
      showToast('已裁剪出单道错题');
    }
  });

  // AI 一键生成标准解析（仅填充解析框，不覆盖用户的标题/科目/标签）
  toolAiParseBtn.addEventListener('click', async () => {
    if (!state.settings.aiApiKey) {
      showToast('请先在「我的 → AI 解析设置」中填入 API Key');
      return;
    }
    const origHtml = toolAiParseBtn.innerHTML;
    toolAiParseBtn.disabled = true;
    toolAiParseBtn.textContent = '生成解析中...';
    try {
      const imgUrl = editorCtrl.exportDataUrl(0.82);
      const explanation = await generateMistakeExplanation({
        imageDataUrl: imgUrl,
        baseUrl: state.settings.aiBaseUrl,
        apiKey: state.settings.aiApiKey,
        model: state.settings.aiModel
      });
      const ansEl = overlay.querySelector('#capAnswerText');
      ansEl.value = explanation;
      ansEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      triggerHaptic('success');
      showToast('✨ AI 标准解析已生成并填入！');
    } catch (err) {
      showToast(err.message || 'AI 生成解析失败');
    } finally {
      toolAiParseBtn.disabled = false;
      toolAiParseBtn.innerHTML = origHtml;
    }
  });

  toolBrushBtn.addEventListener('click', () => {
    const next = !editorCtrl.brushMode;
    editorCtrl.setBrushMode(next);
    toolBrushBtn.classList.toggle('active', next);
    brushSizeRange.style.display = next ? 'inline-block' : 'none';
  });
  brushSizeRange.addEventListener('input', (e) => editorCtrl.setBrushSize(e.target.value));
  overlay.querySelector('#toolRemoveInkBtn').addEventListener('click', () => {
    editorCtrl.removeColorInk();
    triggerHaptic('light');
    showToast('已一键去除红蓝手写笔迹（可随时撤销）');
  });

  overlay.querySelector('#toolEnhanceBtn').addEventListener('click', () => {
    editorCtrl.enhanceDocument();
    showToast('已应用试卷去灰增强');
  });
  overlay.querySelector('#toolRotateBtn').addEventListener('click', () => editorCtrl.rotate90());
  toolUndoBtn.addEventListener('click', () => editorCtrl.undo());
  overlay.querySelector('#toolClearImgBtn').addEventListener('click', () => {
    questionDataUrl = '';
    editorCtrl.setBrushMode(false);
    toolBrushBtn.classList.remove('active');
    brushSizeRange.style.display = 'none';
    uploadZone.hidden = false;
    editorWrap.hidden = true;
  });

  const ansPreview = overlay.querySelector('#answerImgPreview');
  const removeAnsBtn = overlay.querySelector('#removeAnswerImgBtn');
  overlay.querySelector('#answerImgInput').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    answerDataUrl = await compressImageFile(f);
    ansPreview.src = answerDataUrl;
    ansPreview.style.display = 'block';
    removeAnsBtn.hidden = false;
  });
  removeAnsBtn.addEventListener('click', () => {
    answerDataUrl = '';
    ansPreview.style.display = 'none';
    removeAnsBtn.hidden = true;
  });

  overlay.querySelectorAll('#capTagChips .sel-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tag;
      if (selectedTags.has(t)) selectedTags.delete(t);
      else selectedTags.add(t);
      btn.classList.toggle('active', selectedTags.has(t));
    });
  });

  const closeModal = () => {
    window.removeEventListener('paste', pasteHandler);
    overlay.innerHTML = '';
  };
  overlay.querySelector('#closeCaptureBtn').addEventListener('click', closeModal);
  overlay.querySelector('#cancelCaptureBtn').addEventListener('click', closeModal);

  const saveCurrentRecord = async (continueNext = false) => {
    const title = overlay.querySelector('#capTitle').value.trim();
    const hint = overlay.querySelector('#capHint').value.trim();
    const questionText = overlay.querySelector('#capQuestionText').value.trim();
    const answerText = overlay.querySelector('#capAnswerText').value.trim();
    const subject = overlay.querySelector('#capSubject').value;
    const source = overlay.querySelector('#capSource').value;
    const finalQuestionImg = !editorWrap.hidden && canvas.width > 0 ? editorCtrl.exportDataUrl() : '';

    if (!finalQuestionImg && !questionText && !title) {
      showToast('请至少拍照上传或填写题目文字');
      return;
    }

    // 记住本次选中的科目与习题册，连录下一题自动沿用
    state.lastSubject = subject;
    state.lastSource = source;

    const now = Date.now();
    const record = isEdit
      ? {
          ...editingItem,
          subject,
          source,
          hint,
          title: title || questionText.slice(0, 26) || `${subject}错题`,
          questionText,
          questionImage: finalQuestionImg,
          answerText,
          answerImage: answerDataUrl,
          errorTags: [...selectedTags],
          difficulty
        }
      : {
          id: `nw_${now}_${Math.random().toString(36).slice(2, 7)}`,
          subject,
          source,
          chapter: '',
          hint,
          title: title || questionText.slice(0, 26) || `${subject}拍照错题`,
          questionText,
          questionImage: finalQuestionImg,
          answerText,
          answerImage: answerDataUrl,
          errorTags: [...selectedTags],
          difficulty,
          starred: false,
          status: 'new',
          easeFactor: 2.5,
          interval: 0,
          repetitions: 0,
          wrongCount: 1,
          reviewCount: 0,
          nextReviewAt: now,
          lastReviewedAt: null,
          createdAt: now
        };

    await db.saveMistake(record);
    await reloadData();
    triggerHaptic('success');
    closeModal();
    renderCurrentView();

    if (continueNext) {
      showToast('已保存！请继续拍下一题 📷');
      openCaptureModal(null);
    } else {
      showToast(isEdit ? '错题已更新' : '已收录并加入今日重刷！');
    }
  };

  overlay.querySelector('#saveCaptureBtn').addEventListener('click', () => saveCurrentRecord(false));
  overlay.querySelector('#saveAndNextBtn')?.addEventListener('click', () => saveCurrentRecord(true));
}

/* ==================== 6. 错题详情弹窗 ==================== */
function openDetailModal(item) {
  const overlay = document.getElementById('overlayRoot');
  const dueText = formatRelativeDue(item.nextReviewAt || Date.now(), item.status);

  overlay.innerHTML = `
    <div class="modal-backdrop" id="detailBackdrop">
      <div class="modal-sheet">
        <div class="modal-header">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <span class="tag tag-primary">${esc(item.subject)}</span>
            <h2 class="modal-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.title || '错题详情')}</h2>
          </div>
          <button class="btn-icon" id="closeDetailBtn"><span class="icon-slot" data-icon="close"></span></button>
        </div>
        <div class="modal-body">
          <div class="tag-row" style="margin-bottom: 12px;">
            ${item.source ? `<span class="tag">${esc(item.source)}</span>` : ''}
            <span class="tag">${dueText}</span>
            <span class="tag tag-danger">错 ${item.wrongCount || 0} 次</span>
          </div>

          ${
            item.questionImage
              ? `<div class="review-img-frame" id="detailQuestionImg" style="margin-bottom: 12px;">
                  <img src="${item.questionImage}" alt="题目图" />
                  <span class="zoom-hint"><span class="icon-slot" data-icon="zoom"></span>放大</span>
                </div>`
              : ''
          }
          ${item.questionText ? `<div class="review-text-block" style="margin-bottom: 14px;">${esc(item.questionText)}</div>` : ''}
          ${
            item.hint
              ? `<div class="hint-card" style="margin-bottom: 12px;">
                  <div class="hint-title"><span class="icon-slot" data-icon="bulb" style="width:15px;height:15px;"></span>思路提示</div>
                  <div style="font-size:14px;">${esc(item.hint)}</div>
                </div>`
              : ''
          }
          <div class="answer-card" style="box-shadow:none;">
            <div class="answer-header" style="justify-content:space-between;">
              <span style="display:inline-flex;align-items:center;gap:6px;"><span class="icon-slot" data-icon="check"></span><span>完整解析</span></span>
              ${item.questionImage ? `<button class="tool-btn tool-btn-ai" id="detailAiExplainBtn" style="padding:4px 10px;font-size:11px;">✨ ${item.answerText ? 'AI 重生解析' : 'AI 补全解析'}</button>` : ''}
            </div>
            ${item.answerImage ? `<img src="${item.answerImage}" id="detailAnswerImg" style="border-radius:10px;margin-bottom:10px;cursor:zoom-in;" />` : ''}
            <div class="review-text-block" style="margin-top:0;">${esc(item.answerText || '暂未录入文字解析，可点击右上角「✨ AI 补全解析」一键生成。')}</div>
          </div>
        </div>
        <div class="modal-footer" style="justify-content: space-between;">
          <button class="btn btn-danger" id="deleteDetailBtn"><span class="icon-slot" data-icon="trash"></span><span>删除</span></button>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" id="editDetailBtn"><span class="icon-slot" data-icon="edit"></span><span>编辑</span></button>
            <button class="btn btn-primary" id="reviewSingleBtn"><span class="icon-slot" data-icon="play"></span><span>重刷</span></button>
          </div>
        </div>
      </div>
    </div>
  `;
  hydrateStaticIcons(overlay);

  const close = () => (overlay.innerHTML = '');
  overlay.querySelector('#closeDetailBtn').addEventListener('click', close);
  overlay.querySelector('#detailBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'detailBackdrop') close();
  });
  overlay.querySelector('#detailQuestionImg')?.addEventListener('click', () => openLightbox(item.questionImage));
  overlay.querySelector('#detailAnswerImg')?.addEventListener('click', () => openLightbox(item.answerImage));
  overlay.querySelector('#detailAiExplainBtn')?.addEventListener('click', async (e) => {
    await runQuickAiExplain(item, e.currentTarget, async (updated) => {
      await reloadData();
      renderCurrentView();
      openDetailModal(updated);
    });
  });
  overlay.querySelector('#editDetailBtn').addEventListener('click', () => {
    close();
    openCaptureModal(item);
  });
  overlay.querySelector('#reviewSingleBtn').addEventListener('click', () => {
    close();
    startReviewSession([item], { timed: false });
  });
  overlay.querySelector('#deleteDetailBtn').addEventListener('click', async () => {
    if (!confirm('确定要删除这道错题吗？')) return;
    await db.deleteMistake(item.id);
    await reloadData();
    close();
    showToast('已删除');
    renderCurrentView();
  });
}

/* ==================== 7. 沉浸重刷 ==================== */
function clearReviewTimer() {
  if (state.reviewTimerId) {
    clearInterval(state.reviewTimerId);
    state.reviewTimerId = null;
  }
}

function startReviewSession(queue, { timed = false } = {}) {
  clearReviewTimer();
  state.session = {
    queue: queue.map((m) => ({ ...m })),
    index: 0,
    revealed: false,
    hintShown: false,
    timed,
    perQuestionLimitSec: 180,
    questionStartAt: Date.now(),
    startedAt: Date.now(),
    undoStack: [],
    stats: { again: 0, hard: 0, good: 0, easy: 0, masteredNow: 0 }
  };
  renderReviewOverlay();
}

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function renderReviewOverlay() {
  clearReviewTimer();
  const s = state.session;
  const overlay = document.getElementById('overlayRoot');
  if (!s) {
    overlay.innerHTML = '';
    return;
  }

  if (s.index >= s.queue.length) {
    const elapsedSec = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
    const totalRated = s.stats.again + s.stats.hard + s.stats.good + s.stats.easy;
    const avgSec = totalRated > 0 ? Math.round(elapsedSec / totalRated) : 0;
    const passRate = totalRated > 0 ? Math.round(((s.stats.good + s.stats.easy) / totalRated) * 100) : 100;

    overlay.innerHTML = `
      <div class="review-fullscreen">
        <div class="review-body" style="display:flex;align-items:center;justify-content:center;">
          <div class="card" style="max-width:420px;width:100%;text-align:center;padding:32px 24px;">
            <img src="./icons/icon-192.png" alt="奶蛙" style="width:72px;height:72px;border-radius:20px;margin:0 auto 12px;" />
            <h2 style="font-size:20px;font-weight:800;margin-bottom:6px;">本轮重刷完成！</h2>
            <p style="color:var(--text-secondary);font-size:13px;margin-bottom:20px;">奶蛙已帮你排好下一次复习时间</p>
            <div class="mini-stats-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:20px;">
              <div class="mini-stat-card"><span class="mini-stat-value" style="color:var(--primary)">${totalRated}</span><span class="mini-stat-label">完成</span></div>
              <div class="mini-stat-card"><span class="mini-stat-value" style="color:var(--emerald)">${passRate}%</span><span class="mini-stat-label">通过率</span></div>
              <div class="mini-stat-card"><span class="mini-stat-value" style="color:var(--amber)">${avgSec}s</span><span class="mini-stat-label">均题耗时</span></div>
            </div>
            <button class="btn btn-primary" id="finishReviewBtn" style="width:100%;padding:13px;">返回首页</button>
          </div>
        </div>
      </div>
    `;
    overlay.querySelector('#finishReviewBtn').addEventListener('click', async () => {
      state.session = null;
      overlay.innerHTML = '';
      await reloadData();
      renderCurrentView();
    });
    return;
  }

  const item = s.queue[s.index];
  const pct = Math.round((s.index / s.queue.length) * 100);
  const strat = state.settings.strategy;
  const pHard = calculateNextSchedule(item, 'hard', strat);
  const pGood = calculateNextSchedule(item, 'good', strat);
  const pEasy = calculateNextSchedule(item, 'easy', strat);

  overlay.innerHTML = `
    <div class="review-fullscreen">
      <header class="review-topbar">
        <button class="btn-icon" id="exitReviewBtn" title="退出"><span class="icon-slot" data-icon="arrowLeft"></span></button>
        <div class="review-progress-track"><div class="review-progress-fill" style="width:${pct}%"></div></div>
        <span class="timer-badge" id="reviewTimerBadge">
          <span class="icon-slot" data-icon="clock" style="width:14px;height:14px;"></span>
          <span id="reviewTimerText">${s.timed ? formatSec(s.perQuestionLimitSec) : '00:00'}</span>
        </span>
        <span class="review-counter">${s.index + 1}/${s.queue.length}</span>
        ${
          s.undoStack.length > 0
            ? `<button class="btn-icon" id="reviewUndoBtn" title="撤销上一题评分" style="color:var(--primary);"><span class="icon-slot" data-icon="undo"></span></button>`
            : ''
        }
        <button class="btn-icon" id="openScratchpadBtn" title="草稿纸"><span class="icon-slot" data-icon="pen"></span></button>
        <button class="btn-icon" id="reviewStarBtn" style="color:${item.starred ? '#F59E0B' : ''}">
          <span class="icon-slot" data-icon="${item.starred ? 'starFilled' : 'star'}"></span>
        </button>
      </header>

      <div class="review-split-container ${state.splitPadOpen ? 'split-active' : ''}" id="reviewSplitContainer">
        <div class="review-split-left">
          <div class="review-card-wrap">
            <div class="review-question-card">
              <div class="review-meta-row">
                <div class="tag-row">
                  <span class="tag tag-primary">${esc(item.subject)}</span>
                  ${item.source ? `<span class="tag">${esc(item.source)}</span>` : ''}
                  ${(item.wrongCount || 0) >= 2 ? `<span class="tag tag-danger">错${item.wrongCount}次</span>` : ''}
                </div>
              </div>
              ${item.title ? `<h2 style="font-size:17px;font-weight:700;margin-bottom:10px;">${esc(item.title)}</h2>` : ''}
              ${
                item.questionImage
                  ? `<div class="review-img-frame" id="reviewQuestionImg">
                      <img src="${item.questionImage}" alt="错题图" />
                      <span class="zoom-hint"><span class="icon-slot" data-icon="zoom"></span>放大</span>
                    </div>`
                  : ''
              }
              ${item.questionText ? `<div class="review-text-block">${esc(item.questionText)}</div>` : ''}
            </div>

            ${
              s.hintShown && !s.revealed && item.hint
                ? `<div class="hint-card">
                    <div class="hint-title"><span class="icon-slot" data-icon="bulb" style="width:15px;height:15px;"></span>思路提示</div>
                    <div style="font-size:14px;">${esc(item.hint)}</div>
                  </div>`
                : ''
            }

            ${
              s.revealed
                ? `<div class="answer-card">
                    <div class="answer-header" style="justify-content:space-between;">
                      <span style="display:inline-flex;align-items:center;gap:6px;"><span class="icon-slot" data-icon="check"></span><span>标准解析</span></span>
                      ${item.questionImage ? `<button class="tool-btn tool-btn-ai" id="reviewAiExplainBtn" style="padding:4px 10px;font-size:11px;">✨ ${item.answerText ? 'AI 重生解析' : 'AI 补全解析'}</button>` : ''}
                    </div>
                    ${item.hint ? `<div style="font-size:13px;color:var(--primary);background:var(--primary-soft);padding:8px 12px;border-radius:10px;margin-bottom:10px;">💡 ${esc(item.hint)}</div>` : ''}
                    ${(item.errorTags || []).length > 0 ? `<div class="tag-row" style="margin-bottom:10px;">${item.errorTags.map((t) => `<span class="tag tag-danger">${esc(t)}</span>`).join('')}</div>` : ''}
                    ${item.answerImage ? `<div class="review-img-frame" id="reviewAnswerImg" style="margin-bottom:10px;"><img src="${item.answerImage}" alt="解析图" /></div>` : ''}
                    <div class="review-text-block" style="margin-top:0;">${esc(item.answerText || '暂未录入文字解析，可点击右上角「✨ AI 补全解析」一键生成。')}</div>
                    <div style="display:flex;gap:8px;margin-top:12px;padding-top:12px;border-top:1px dashed var(--border);">
                      <input class="form-input" id="quickReflectInput" placeholder="重刷又卡壳了？随手记一句避坑反思..." style="padding:8px 11px;font-size:13px;" />
                      <button class="btn btn-secondary" id="quickReflectBtn" style="padding:8px 13px;font-size:13px;white-space:nowrap;">追加</button>
                    </div>
                  </div>`
                : ''
            }
          </div>
        </div>

        <!-- iPad 横屏常驻右侧 Apple Pencil 草稿纸 -->
        <aside class="review-split-right" id="splitPadAside">
          <div class="split-pad-toolbar">
            <div style="display:flex;align-items:center;gap:8px;">
              <strong style="font-size:13px;">草稿演算</strong>
              <div class="color-dots" id="splitColorDots">
                <button class="color-dot active" data-color="#1C1917" style="background:#1C1917;" title="炭黑"></button>
                <button class="color-dot" data-color="#2563EB" style="background:#2563EB;" title="宝蓝"></button>
                <button class="color-dot" data-color="#DC2626" style="background:#DC2626;" title="朱红"></button>
                <button class="color-dot" data-color="rgba(250,204,21,0.45)" style="background:#FACC15;" title="荧光高亮"></button>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button class="tool-btn ${state.pencilOnly ? 'active' : ''}" id="splitPencilBtn" title="仅响应 Apple Pencil，手掌搭屏幕不误触">仅手写笔</button>
              <button class="tool-btn" id="splitPaperBtn" title="切换点阵/横线/空白纸">切换纸张</button>
              <button class="tool-btn" id="splitEraserBtn">橡皮</button>
              <button class="tool-btn" id="splitUndoBtn" disabled>撤销</button>
              <button class="tool-btn" id="splitClearBtn">清空</button>
            </div>
          </div>
          <div class="split-pad-stage ${state.padPaper}" id="splitPadStage">
            <canvas id="splitPadCanvas"></canvas>
          </div>
        </aside>
      </div>

      <footer class="review-footer">
        <div class="review-footer-inner">
          ${
            !s.revealed
              ? `<div style="display:flex;gap:10px;">
                  ${
                    item.hint && !s.hintShown
                      ? `<button class="btn btn-secondary" id="showHintBtn" style="flex:1;padding:13px;">
                          <span class="icon-slot" data-icon="bulb"></span><span>思路提示</span>
                        </button>`
                      : ''
                  }
                  <button class="btn btn-primary" id="revealAnswerBtn" style="flex:1.4;padding:13px;font-size:15px;">
                    <span class="icon-slot" data-icon="eye"></span><span>查看解析</span>
                  </button>
                </div>`
              : `<div class="rating-grid">
                  <button class="rating-btn rating-again" data-rate="again"><strong>不会</strong><span>本轮重刷</span></button>
                  <button class="rating-btn rating-hard" data-rate="hard"><strong>模糊</strong><span>${pHard.label}</span></button>
                  <button class="rating-btn rating-good" data-rate="good"><strong>会做</strong><span>${pGood.label}</span></button>
                  <button class="rating-btn rating-easy" data-rate="easy"><strong>斩题</strong><span>${pEasy.label}</span></button>
                </div>`
          }
        </div>
      </footer>
    </div>
  `;

  hydrateStaticIcons(overlay);

  const timerText = overlay.querySelector('#reviewTimerText');
  const timerBadge = overlay.querySelector('#reviewTimerBadge');
  state.reviewTimerId = setInterval(() => {
    const elapsed = Math.floor((Date.now() - s.questionStartAt) / 1000);
    if (s.timed) {
      const rem = s.perQuestionLimitSec - elapsed;
      if (rem >= 0) {
        timerText.textContent = formatSec(rem);
        timerBadge.classList.toggle('warn', rem <= 30);
      } else {
        timerText.textContent = `+${formatSec(-rem)}`;
        timerBadge.classList.add('warn');
      }
    } else {
      timerText.textContent = formatSec(elapsed);
    }
  }, 500);

  overlay.querySelector('#exitReviewBtn').addEventListener('click', async () => {
    clearReviewTimer();
    state.session = null;
    overlay.innerHTML = '';
    await reloadData();
    renderCurrentView();
  });
  overlay.querySelector('#openScratchpadBtn').addEventListener('click', () => {
    if (isWideScreen()) {
      state.splitPadOpen = !state.splitPadOpen;
      const box = overlay.querySelector('#reviewSplitContainer');
      box.classList.toggle('split-active', state.splitPadOpen);
      if (state.splitPadOpen && state.splitPadCtrl) {
        requestAnimationFrame(() => state.splitPadCtrl.resize());
      }
    } else {
      openScratchpadDrawer();
    }
  });

  // 初始化 iPad 横屏右侧常驻 Apple Pencil 草稿纸
  const splitCanvas = overlay.querySelector('#splitPadCanvas');
  if (splitCanvas && isWideScreen()) {
    const undoBtn = overlay.querySelector('#splitUndoBtn');
    const pad = new ScratchpadController(splitCanvas, () => {
      if (undoBtn) undoBtn.disabled = !pad.canUndo();
    });
    pad.setPencilOnly(state.pencilOnly);
    state.splitPadCtrl = pad;
    requestAnimationFrame(() => pad.resize());

    const eraserBtn = overlay.querySelector('#splitEraserBtn');
    overlay.querySelectorAll('#splitColorDots .color-dot').forEach((dot) => {
      dot.addEventListener('click', () => {
        overlay.querySelectorAll('#splitColorDots .color-dot').forEach((d) => d.classList.remove('active'));
        dot.classList.add('active');
        eraserBtn.classList.remove('active');
        pad.setColor(dot.dataset.color);
      });
    });
    const pencilBtn = overlay.querySelector('#splitPencilBtn');
    pencilBtn.addEventListener('click', () => {
      state.pencilOnly = !state.pencilOnly;
      pad.setPencilOnly(state.pencilOnly);
      pencilBtn.classList.toggle('active', state.pencilOnly);
      showToast(state.pencilOnly ? '已开启防手掌误触（仅手写笔可写）' : '已允许手指与手写笔书写');
    });
    const paperModes = ['paper-dot', 'paper-line', 'paper-blank'];
    overlay.querySelector('#splitPaperBtn').addEventListener('click', () => {
      const stage = overlay.querySelector('#splitPadStage');
      stage.classList.remove(state.padPaper);
      state.padPaper = paperModes[(paperModes.indexOf(state.padPaper) + 1) % paperModes.length];
      stage.classList.add(state.padPaper);
    });
    eraserBtn.addEventListener('click', () => {
      const next = !pad.isEraser;
      pad.setEraser(next);
      eraserBtn.classList.toggle('active', next);
    });
    undoBtn.addEventListener('click', () => pad.undo());
    overlay.querySelector('#splitClearBtn').addEventListener('click', () => pad.clear());
  }
  overlay.querySelector('#reviewStarBtn').addEventListener('click', async () => {
    item.starred = !item.starred;
    const saved = await db.getMistake(item.id);
    if (saved) {
      saved.starred = item.starred;
      await db.saveMistake(saved);
    }
    showToast(item.starred ? '已收藏' : '已取消收藏');
    renderReviewOverlay();
  });
  overlay.querySelector('#reviewQuestionImg')?.addEventListener('click', () => openLightbox(item.questionImage));
  overlay.querySelector('#reviewAnswerImg')?.addEventListener('click', () => openLightbox(item.answerImage));
  overlay.querySelector('#reviewAiExplainBtn')?.addEventListener('click', async (e) => {
    await runQuickAiExplain(item, e.currentTarget, async () => {
      renderReviewOverlay();
    });
  });

  // 刷题现场随手追加反思笔记
  const doAppendReflect = async () => {
    const input = overlay.querySelector('#quickReflectInput');
    const note = (input?.value || '').trim();
    if (!note) return;
    const now = new Date();
    const dateTag = `${now.getMonth() + 1}/${now.getDate()}`;
    const line = `[${dateTag} 反思] ${note}`;
    const latest = (await db.getMistake(item.id)) || item;
    latest.answerText = latest.answerText ? `${latest.answerText}\n${line}` : line;
    item.answerText = latest.answerText;
    await db.saveMistake(latest);
    triggerHaptic('light');
    showToast('已追加到本题解析笔记');
    renderReviewOverlay();
  };
  overlay.querySelector('#quickReflectBtn')?.addEventListener('click', doAppendReflect);
  overlay.querySelector('#quickReflectInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doAppendReflect();
  });

  // 防手滑：撤销上一题评分（完整回滚数据库与刷题队列）
  overlay.querySelector('#reviewUndoBtn')?.addEventListener('click', async () => {
    if (s.undoStack.length === 0) return;
    const last = s.undoStack.pop();
    await db.saveMistake(last.prevMistake);
    if (last.reviewLogId) {
      await db.deleteReviewLog(last.reviewLogId);
    }
    if (last.wasAppended) {
      s.queue.pop();
    }
    s.stats[last.rating] = Math.max(0, (s.stats[last.rating] || 1) - 1);
    if (last.masteredIncremented) {
      s.stats.masteredNow = Math.max(0, s.stats.masteredNow - 1);
    }
    s.index = last.prevIndex;
    s.queue[s.index] = { ...last.prevMistake };
    s.revealed = true;
    s.hintShown = false;
    s.questionStartAt = Date.now();
    triggerHaptic('light');
    showToast('已撤销上一题评分，请重新选择');
    renderReviewOverlay();
  });
  overlay.querySelector('#showHintBtn')?.addEventListener('click', () => {
    s.hintShown = true;
    renderReviewOverlay();
  });
  overlay.querySelector('#revealAnswerBtn')?.addEventListener('click', () => {
    s.revealed = true;
    renderReviewOverlay();
  });

  overlay.querySelectorAll('[data-rate]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rating = btn.dataset.rate;
      const latest = (await db.getMistake(item.id)) || item;
      const prevMistake = { ...latest };
      const next = calculateNextSchedule(latest, rating, state.settings.strategy);
      const updated = {
        ...latest,
        easeFactor: next.easeFactor,
        repetitions: next.repetitions,
        interval: next.interval,
        wrongCount: next.wrongCount,
        status: next.status,
        nextReviewAt: next.nextReviewAt,
        lastReviewedAt: Date.now(),
        reviewCount: (latest.reviewCount || 0) + 1
      };
      const logId = `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await db.saveMistake(updated);
      await db.addReviewLog({
        id: logId,
        mistakeId: item.id,
        rating,
        dateKey: getDateKey(),
        timestamp: Date.now()
      });

      const wasAppended = rating === 'again';
      const masteredIncremented = updated.status === 'mastered' && latest.status !== 'mastered';

      s.undoStack.push({
        prevMistake,
        reviewLogId: logId,
        prevIndex: s.index,
        rating,
        wasAppended,
        masteredIncremented
      });

      s.stats[rating] += 1;
      if (wasAppended) {
        s.queue.push({ ...updated });
        triggerHaptic('warning');
        showToast('已排入本轮末尾再刷一次');
      } else if (masteredIncremented) {
        s.stats.masteredNow += 1;
        triggerHaptic('success');
        showToast('成功斩题！🐸✨');
      } else {
        triggerHaptic('light');
      }

      s.index += 1;
      s.revealed = false;
      s.hintShown = false;
      s.questionStartAt = Date.now();
      renderReviewOverlay();
    });
  });
}

/* ==================== 8. 番茄专注钟 & 草稿纸 & 放大 ==================== */
function openPomodoroModal() {
  const modal = document.createElement('div');
  modal.className = 'modal-backdrop';
  let durationSec = 25 * 60;
  let remaining = durationSec;
  let running = false;
  let timer = null;

  modal.innerHTML = `
    <div class="modal-sheet" style="max-width:380px;">
      <div class="modal-header">
        <h2 class="modal-title">奶蛙番茄专注钟</h2>
        <button class="btn-icon" id="pomoCloseBtn"><span class="icon-slot" data-icon="close"></span></button>
      </div>
      <div class="modal-body" style="text-align:center;">
        <div class="selectable-chips" style="justify-content:center;margin-bottom:10px;">
          <button class="sel-chip active" data-min="25">25分钟</button>
          <button class="sel-chip" data-min="45">45分钟真题</button>
          <button class="sel-chip" data-min="5">5分钟休息</button>
        </div>
        <div class="pomo-display" id="pomoDisplay">25:00</div>
        <div style="display:flex;justify-content:center;gap:10px;margin-top:16px;">
          <button class="btn btn-primary" id="pomoToggleBtn" style="min-width:120px;">开始专注</button>
          <button class="btn btn-secondary" id="pomoResetBtn">重置</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  hydrateStaticIcons(modal);

  const disp = modal.querySelector('#pomoDisplay');
  const toggleBtn = modal.querySelector('#pomoToggleBtn');
  const syncDisp = () => (disp.textContent = formatSec(remaining));
  const stop = () => {
    running = false;
    if (timer) clearInterval(timer);
    timer = null;
    toggleBtn.textContent = '开始专注';
  };

  modal.querySelectorAll('[data-min]').forEach((chip) => {
    chip.addEventListener('click', () => {
      stop();
      modal.querySelectorAll('[data-min]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      durationSec = Number(chip.dataset.min) * 60;
      remaining = durationSec;
      syncDisp();
    });
  });

  toggleBtn.addEventListener('click', () => {
    if (running) stop();
    else {
      running = true;
      toggleBtn.textContent = '暂停';
      timer = setInterval(() => {
        remaining -= 1;
        syncDisp();
        if (remaining <= 0) {
          stop();
          showToast('🍅 专注结束，休息一下再战！');
        }
      }, 1000);
    }
  });
  modal.querySelector('#pomoResetBtn').addEventListener('click', () => {
    stop();
    remaining = durationSec;
    syncDisp();
  });
  const close = () => {
    stop();
    modal.remove();
  };
  modal.querySelector('#pomoCloseBtn').addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
}

function openScratchpadDrawer() {
  const drawer = document.createElement('div');
  drawer.className = 'scratchpad-drawer';
  drawer.innerHTML = `
    <div class="scratchpad-panel">
      <div class="scratchpad-bar">
        <div style="display:flex;align-items:center;gap:12px;">
          <strong style="font-size:15px;">草稿纸演算</strong>
          <div class="color-dots">
            <button class="color-dot active" data-color="#1C1917" style="background:#1C1917;"></button>
            <button class="color-dot" data-color="#2563EB" style="background:#2563EB;"></button>
            <button class="color-dot" data-color="#DC2626" style="background:#DC2626;"></button>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button class="tool-btn" id="padEraserBtn" style="background:#F4F2EC;color:#1C1917;">橡皮</button>
          <button class="tool-btn" id="padClearBtn" style="background:#F4F2EC;color:#1C1917;">清空</button>
          <button class="btn-icon" id="padCloseBtn" style="background:#F4F2EC;color:#1C1917;"><span class="icon-slot" data-icon="close"></span></button>
        </div>
      </div>
      <div class="scratchpad-canvas-wrap"><canvas id="scratchpadCanvas"></canvas></div>
    </div>
  `;
  document.body.appendChild(drawer);
  hydrateStaticIcons(drawer);

  const pad = new ScratchpadController(drawer.querySelector('#scratchpadCanvas'));
  requestAnimationFrame(() => pad.resize());

  const eraserBtn = drawer.querySelector('#padEraserBtn');
  drawer.querySelectorAll('.color-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      drawer.querySelectorAll('.color-dot').forEach((d) => d.classList.remove('active'));
      dot.classList.add('active');
      eraserBtn.classList.remove('active');
      pad.setColor(dot.dataset.color);
    });
  });
  eraserBtn.addEventListener('click', () => {
    const next = !pad.isEraser;
    pad.setEraser(next);
    eraserBtn.classList.toggle('active', next);
  });
  drawer.querySelector('#padClearBtn').addEventListener('click', () => pad.clear());
  drawer.querySelector('#padCloseBtn').addEventListener('click', () => drawer.remove());
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer) drawer.remove();
  });
}

function openLightbox(src) {
  if (!src) return;
  const lb = document.createElement('div');
  lb.className = 'lightbox';
  lb.id = 'activeLightbox';
  lb.innerHTML = `
    <div class="lightbox-bar">
      <span>双指捏合或双击缩放 · 拖动查看细节</span>
      <div style="display:flex;gap:8px;">
        <button class="tool-btn" id="lbResetBtn" style="background:rgba(255,255,255,0.16);color:#fff;border:none;">100%</button>
        <button class="tool-btn" id="lbCloseBtn" style="background:rgba(255,255,255,0.22);color:#fff;border:none;">关闭</button>
      </div>
    </div>
    <div class="lightbox-stage" id="lbStage">
      <img src="${src}" id="lbImg" alt="全屏查看" />
    </div>
  `;
  document.body.appendChild(lb);

  const stage = lb.querySelector('#lbStage');
  const img = lb.querySelector('#lbImg');
  let scale = 1;
  let tx = 0;
  let ty = 0;
  const pointers = new Map();
  let startDist = 0;
  let startScale = 1;
  let dragStart = null;
  let lastTap = 0;

  const applyTransform = () => {
    scale = Math.max(1, Math.min(4.5, scale));
    if (scale === 1) {
      tx = 0;
      ty = 0;
    }
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  };

  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      const now = Date.now();
      if (now - lastTap < 280) {
        scale = scale > 1.2 ? 1 : 2.2;
        tx = 0;
        ty = 0;
        applyTransform();
      }
      lastTap = now;
      dragStart = { x: e.clientX - tx, y: e.clientY - ty };
    } else if (pointers.size === 2) {
      const [p1, p2] = [...pointers.values()];
      startDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      startScale = scale;
      dragStart = null;
    }
  });

  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2 && startDist > 0) {
      const [p1, p2] = [...pointers.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      scale = startScale * (dist / startDist);
      applyTransform();
    } else if (pointers.size === 1 && dragStart && scale > 1) {
      tx = e.clientX - dragStart.x;
      ty = e.clientY - dragStart.y;
      applyTransform();
    }
  });

  const endPtr = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) startDist = 0;
    if (pointers.size === 0) dragStart = null;
  };
  stage.addEventListener('pointerup', endPtr);
  stage.addEventListener('pointercancel', endPtr);

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    scale += e.deltaY < 0 ? 0.22 : -0.22;
    applyTransform();
  }, { passive: false });

  lb.querySelector('#lbResetBtn').addEventListener('click', () => {
    scale = 1;
    tx = 0;
    ty = 0;
    applyTransform();
  });
  lb.querySelector('#lbCloseBtn').addEventListener('click', () => lb.remove());
}

/* ==================== 9. 开屏动画与启动 ==================== */
function playSplashTransition() {
  const splash = document.getElementById('splashScreen');
  if (!splash) return;
  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    splash.classList.add('hide');
    setTimeout(() => splash.remove(), 480);
  };
  splash.addEventListener('click', dismiss);
  setTimeout(dismiss, 1250);
}

async function bootstrap() {
  hydrateStaticIcons(document);
  await reloadData();

  if (!state.settings.initializedSample && state.mistakes.length === 0) {
    for (const m of createSampleMistakes()) await db.saveMistake(m);
    for (const r of createSampleReviews()) await db.addReviewLog(r);
    state.settings.initializedSample = true;
    await db.saveSettings(state.settings);
    await reloadData();
  }

  // 首次升级自动注入 12 张考研高频记忆闪卡（老用户覆盖安装也会自动获得）
  if (!state.settings.initializedFlashcards && state.flashcards.length === 0) {
    for (const c of createSampleFlashcards()) await db.saveFlashcard(c);
    state.settings.initializedFlashcards = true;
    await db.saveSettings(state.settings);
    await reloadData();
  }

  document.querySelectorAll('.nav-item, .bottom-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.getElementById('sidebarCaptureBtn').addEventListener('click', () => openCaptureModal());
  document.getElementById('mobileCaptureBtn').addEventListener('click', () => openCaptureModal());
  document.getElementById('sidebarFocusBtn').addEventListener('click', () => openPomodoroModal());
  document.getElementById('sidebarThemeBtn').addEventListener('click', async () => {
    state.settings.darkMode = !state.settings.darkMode;
    await db.saveSettings(state.settings);
    applyTheme(state.settings.darkMode);
    if (state.tab === 'settings') renderCurrentView();
  });

  if (isNativeApp() && state.settings.reminderEnabled) {
    syncDailyReminder({
      enabled: true,
      timeStr: state.settings.reminderTime,
      daysLeft: getDaysUntilExam(state.settings.examDate),
      dueCount: getDueCount(state.mistakes)
    });
  }

  // 注册安卓系统物理/手势返回键层级拦截（绝不误退 App）
  let lastBackPress = 0;
  registerAndroidBackHandler(() => {
    // 1. 优先关闭全屏缩放看图
    const lb = document.getElementById('activeLightbox');
    if (lb) {
      lb.remove();
      return true;
    }
    // 2. 优先关闭草稿纸抽屉或番茄钟弹窗
    const drawer = document.querySelector('.scratchpad-drawer');
    if (drawer) {
      drawer.remove();
      return true;
    }
    const extraModal = document.querySelector('body > .modal-backdrop');
    if (extraModal) {
      extraModal.remove();
      return true;
    }
    // 3. 关闭拍题/详情弹窗或退出沉浸刷题/背卡
    const overlay = document.getElementById('overlayRoot');
    if (overlay && overlay.innerHTML.trim() !== '') {
      clearReviewTimer();
      state.session = null;
      state.fcSession = null;
      overlay.innerHTML = '';
      reloadData().then(() => renderCurrentView());
      return true;
    }
    // 4. 若不在首页，先切回首页
    if (state.tab !== 'today') {
      switchTab('today');
      return true;
    }
    // 5. 已在首页：2 秒内连按两次才退出
    const now = Date.now();
    if (now - lastBackPress < 2000) {
      return false;
    }
    lastBackPress = now;
    showToast('再按一次退出奶蛙考研');
    return true;
  });

  renderCurrentView();
  playSplashTransition();

  // 在 iPad Safari / 网页版中注册离线缓存 Service Worker（原生安卓 APK 内自动跳过）
  if (!isNativeApp() && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
