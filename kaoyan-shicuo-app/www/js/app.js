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
import { isNativeApp, syncDailyReminder, syncNativeStatusBar } from './nativeBridge.js';

const PUSH_MODES = [
  { id: 'smart', label: '智能遗忘曲线', icon: 'sparkles', desc: '按艾宾浩斯遗忘曲线与真题权重智能排序' },
  { id: 'realExam', label: '历年真题', icon: 'award', desc: '专刷历年考研真题错题，死磕命题规律' },
  { id: 'weak', label: '顽固攻坚', icon: 'target', desc: '专攻反复出错、掌握度最低的薄弱题' },
  { id: 'timed', label: '限时抽考', icon: 'timer', desc: '开启每题 3 分钟考场倒计时，训练实战节奏' },
  { id: 'starred', label: '压轴收藏', icon: 'star', desc: '专刷手动标星的经典好题与压轴题' },
  { id: 'random', label: '随机手感', icon: 'shuffle', desc: '打乱顺序随机抽查，检验真实掌握度' }
];

const state = {
  tab: 'today',
  mistakes: [],
  reviews: [],
  settings: null,
  pushMode: 'smart',
  pushSubject: 'all',
  libSearch: '',
  libSubject: 'all',
  libSource: 'all',
  libStatus: 'all',
  session: null,
  reviewTimerId: null
};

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
  if (state.tab === 'today') renderTodayView(container);
  else if (state.tab === 'library') renderLibraryView(container);
  else if (state.tab === 'stats') renderStatsView(container);
  else if (state.tab === 'settings') renderSettingsView(container);
  hydrateStaticIcons(container);
}

/* ==================== 1. 考研备考大厅 ==================== */
function renderTodayView(container) {
  const todayKey = getDateKey();
  const todayReviewed = state.reviews.filter((r) => r.dateKey === todayKey).length;
  const dailyGoal = state.settings.dailyLimit || 15;
  const streak = calculateStreak(state.reviews);
  const dueCount = getDueCount(state.mistakes);
  const masteredCount = state.mistakes.filter((m) => m.status === 'mastered').length;
  const daysLeft = getDaysUntilExam(state.settings.examDate);

  const queue = buildReviewQueue(state.mistakes, {
    mode: state.pushMode,
    subject: state.pushSubject,
    limit: dailyGoal
  });

  const currentModeObj = PUSH_MODES.find((m) => m.id === state.pushMode) || PUSH_MODES[0];
  const progressPct = Math.min(100, Math.round((todayReviewed / Math.max(1, dailyGoal)) * 100));
  const ringCircumference = 2 * Math.PI * 34;
  const ringOffset = ringCircumference * (1 - progressPct / 100);

  const usedSubjects = ['all', ...new Set(state.mistakes.map((m) => m.subject))];

  container.innerHTML = `
    <!-- 考研倒计时看板 -->
    <div class="countdown-banner">
      <div class="countdown-left">
        <div class="countdown-days-box">
          <div class="countdown-days-num">${daysLeft}</div>
          <div class="countdown-days-label">距考研天数</div>
        </div>
        <div>
          <div class="countdown-school">${esc(state.settings.targetSchool)}</div>
          <div class="countdown-meta">
            <span class="tag tag-primary">${esc(state.settings.studyStage || '强化期')}</span>
            <span>初试：${esc(state.settings.examDate)}</span>
          </div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <button class="btn btn-secondary" id="openPomodoroBtn" style="padding:7px 12px;font-size:12px;">
          <span class="icon-slot" data-icon="timer" style="width:15px;height:15px;"></span>
          <span>番茄钟</span>
        </button>
        <div class="streak-pill" title="连续打卡天数">
          <span class="icon-slot" data-icon="flame" style="width:15px;height:15px;"></span>
          <span>${streak} 天</span>
        </div>
      </div>
    </div>

    <!-- 今日智能推送英雄卡 -->
    <section class="hero-card">
      <div class="hero-top">
        <div>
          <div class="hero-kicker">
            <span class="icon-slot" data-icon="${currentModeObj.icon}"></span>
            <span>${currentModeObj.label}</span>
          </div>
          <h2 class="hero-title">
            ${queue.length > 0 ? `本轮推送 ${queue.length} 道考研错题` : '当前情境已全部攻克 🎉'}
          </h2>
          <p class="hero-desc">${currentModeObj.desc}</p>
        </div>
        <div class="progress-ring-wrap">
          <svg viewBox="0 0 84 84">
            <circle cx="42" cy="42" r="34" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="7"/>
            <circle cx="42" cy="42" r="34" fill="none" stroke="#FFFFFF" stroke-width="7"
              stroke-linecap="round"
              stroke-dasharray="${ringCircumference.toFixed(1)}"
              stroke-dashoffset="${ringOffset.toFixed(1)}"/>
          </svg>
          <div class="progress-ring-text">
            <span>${todayReviewed}/${dailyGoal}</span>
            <small>今日已刷</small>
          </div>
        </div>
      </div>

      <div class="hero-actions">
        <button class="btn-hero-primary" id="startReviewBtn" ${queue.length === 0 ? 'disabled' : ''}>
          <span class="icon-slot" data-icon="play"></span>
          <span>${state.pushMode === 'timed' ? '开始限时抽考' : '开始今日重刷'}</span>
        </button>
        <button class="btn-hero-ghost" id="heroCaptureBtn">
          <span class="icon-slot" data-icon="camera"></span>
          <span>拍题录入</span>
        </button>
        ${
          queue.length > 0
            ? `<button class="btn-hero-ghost" id="heroPrintBtn">
                <span class="icon-slot" data-icon="printer"></span>
                <span>导出A4卷</span>
              </button>`
            : ''
        }
      </div>
    </section>

    <div class="mini-stats-grid">
      <div class="mini-stat-card">
        <span class="mini-stat-value" style="color: var(--rose)">${dueCount}</span>
        <span class="mini-stat-label">今日到期复习</span>
      </div>
      <div class="mini-stat-card">
        <span class="mini-stat-value" style="color: var(--emerald)">${masteredCount}</span>
        <span class="mini-stat-label">已彻底斩题</span>
      </div>
      <div class="mini-stat-card">
        <span class="mini-stat-value" style="color: var(--primary)">${state.mistakes.length}</span>
        <span class="mini-stat-label">考研错题总数</span>
      </div>
    </div>

    <div class="section-header">
      <h3 class="section-title">考研刷题情境</h3>
      <span class="section-hint">按备考阶段自由切换</span>
    </div>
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

    ${
      usedSubjects.length > 2
        ? `
      <div class="chip-scroll" style="margin-top: 10px;" id="todaySubjectFilter">
        ${usedSubjects
          .map(
            (sub) => `
          <button class="filter-chip ${state.pushSubject === sub ? 'active' : ''}" data-subject="${esc(sub)}">
            ${sub === 'all' ? '全部科目' : esc(sub)}
          </button>
        `
          )
          .join('')}
      </div>
    `
        : ''
    }

    <div class="section-header">
      <h3 class="section-title">本轮推送队列（${queue.length}）</h3>
      <span class="section-hint">真题错题自动加权置顶</span>
    </div>

    ${
      queue.length === 0
        ? `
      <div class="empty-state">
        <div class="empty-emoji">🎯</div>
        <div class="empty-title">当前情境已全部完成</div>
        <div class="empty-desc">可以切换“历年真题”或“限时抽考”继续保持手感，或拍下今天的新错题。</div>
        <button class="btn btn-primary" id="emptyCaptureBtn">拍照录入错题</button>
      </div>
    `
        : `
      <div class="mistake-grid">
        ${queue.map((m) => renderMistakeCardHtml(m)).join('')}
      </div>
    `
    }
  `;

  container.querySelector('#openPomodoroBtn')?.addEventListener('click', () => openPomodoroModal());
  container.querySelector('#startReviewBtn')?.addEventListener('click', () => {
    if (queue.length > 0) startReviewSession(queue, { timed: state.pushMode === 'timed' });
  });
  container.querySelector('#heroCaptureBtn')?.addEventListener('click', () => openCaptureModal());
  container.querySelector('#heroPrintBtn')?.addEventListener('click', () => {
    openPrintablePaperModal(queue, `考研拾错 · ${currentModeObj.label}专项卷`);
  });
  container.querySelector('#emptyCaptureBtn')?.addEventListener('click', () => openCaptureModal());

  container.querySelectorAll('#modePills .mode-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pushMode = btn.dataset.mode;
      renderCurrentView();
    });
  });

  container.querySelectorAll('#todaySubjectFilter .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pushSubject = btn.dataset.subject;
      renderCurrentView();
    });
  });

  bindMistakeCardEvents(container);
}

/* ==================== 2. 考研错题本视图 ==================== */
function renderLibraryView(container) {
  const todayEnd = endOfToday();
  const subjects = ['all', ...new Set([...state.settings.subjects, ...state.mistakes.map((m) => m.subject)])];
  const sources = ['all', ...new Set([...state.settings.sources, ...state.mistakes.map((m) => m.source).filter(Boolean)])];
  const statuses = [
    { id: 'all', label: '全部状态' },
    { id: 'due', label: '今日到期' },
    { id: 'learning', label: '未斩题' },
    { id: 'mastered', label: '已斩题' },
    { id: 'starred', label: '压轴收藏' }
  ];

  const q = state.libSearch.trim().toLowerCase();
  const filtered = state.mistakes.filter((m) => {
    if (state.libSubject !== 'all' && m.subject !== state.libSubject) return false;
    if (state.libSource !== 'all' && m.source !== state.libSource) return false;
    if (state.libStatus === 'due' && (m.nextReviewAt || 0) > todayEnd) return false;
    if (state.libStatus === 'learning' && m.status === 'mastered') return false;
    if (state.libStatus === 'mastered' && m.status !== 'mastered') return false;
    if (state.libStatus === 'starred' && !m.starred) return false;
    if (q) {
      const hay = `${m.title || ''} ${m.chapter || ''} ${m.source || ''} ${m.questionText || ''} ${m.hint || ''} ${m.answerText || ''} ${m.subject || ''} ${(m.errorTags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">考研错题本</h1>
        <p class="page-subtitle">共 ${state.mistakes.length} 题，当前筛选 ${filtered.length} 题</p>
      </div>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-secondary" id="libExportPaperBtn" ${filtered.length === 0 ? 'disabled' : ''} title="导出当前筛选错题为可打印 A4 空白重刷卷">
          <span class="icon-slot" data-icon="printer"></span>
          <span>导出A4卷</span>
        </button>
        <button class="btn btn-primary" id="libCaptureBtn">
          <span class="icon-slot" data-icon="plus"></span>
          <span>录新题</span>
        </button>
      </div>
    </div>

    <div class="filter-bar">
      <div class="search-box">
        <span class="icon-slot" data-icon="search"></span>
        <input class="search-input" id="libSearchInput" type="search" placeholder="搜索考点、章节、题源（如真题/880）、错因或思路..." value="${esc(state.libSearch)}" />
      </div>
      <div class="chip-scroll" id="libSubjectChips">
        ${subjects.map((sub) => `<button class="filter-chip ${state.libSubject === sub ? 'active' : ''}" data-subject="${esc(sub)}">${sub === 'all' ? '全部科目' : esc(sub)}</button>`).join('')}
      </div>
      <div class="chip-scroll" id="libSourceChips">
        ${sources.map((src) => `<button class="filter-chip ${state.libSource === src ? 'active' : ''}" data-source="${esc(src)}">${src === 'all' ? '全部题源' : esc(src)}</button>`).join('')}
      </div>
      <div class="chip-scroll" id="libStatusChips">
        ${statuses.map((st) => `<button class="filter-chip ${state.libStatus === st.id ? 'active' : ''}" data-status="${st.id}">${st.label}</button>`).join('')}
      </div>
    </div>

    ${
      filtered.length === 0
        ? `
      <div class="empty-state">
        <div class="empty-emoji">📚</div>
        <div class="empty-title">没有找到符合条件的错题</div>
        <div class="empty-desc">调整上方科目/题源筛选，或点击右上角拍照收录新题。</div>
      </div>
    `
        : `<div class="mistake-grid">${filtered.map((m) => renderMistakeCardHtml(m)).join('')}</div>`
    }
  `;

  container.querySelector('#libCaptureBtn')?.addEventListener('click', () => openCaptureModal());
  container.querySelector('#libExportPaperBtn')?.addEventListener('click', () => {
    if (filtered.length > 0) openPrintablePaperModal(filtered, '考研拾错 · 错题本重刷卷');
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

  container.querySelectorAll('#libSubjectChips .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libSubject = btn.dataset.subject;
      renderCurrentView();
    });
  });
  container.querySelectorAll('#libSourceChips .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libSource = btn.dataset.source;
      renderCurrentView();
    });
  });
  container.querySelectorAll('#libStatusChips .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libStatus = btn.dataset.status;
      renderCurrentView();
    });
  });

  bindMistakeCardEvents(container);
}

function renderMistakeCardHtml(m) {
  const dueText = formatRelativeDue(m.nextReviewAt || Date.now(), m.status);
  const isOverdue = (m.nextReviewAt || 0) <= endOfToday() && m.status !== 'mastered';
  const isMastered = m.status === 'mastered';

  return `
    <article class="mistake-card" data-id="${esc(m.id)}">
      <div class="mistake-thumb-wrap">
        ${
          m.questionImage
            ? `<img class="mistake-thumb" src="${m.questionImage}" alt="${esc(m.title)}" loading="lazy" />`
            : `<div class="mistake-thumb-placeholder">${esc(m.questionText || m.title || '文字错题')}</div>`
        }
        <span class="thumb-subject-badge">${esc(m.subject)}</span>
        ${m.source ? `<span class="thumb-source-badge">${esc(m.source)}</span>` : ''}
        <button class="thumb-star-btn ${m.starred ? 'starred' : ''}" data-star-id="${esc(m.id)}" title="收藏压轴题">
          <span class="icon-slot" data-icon="${m.starred ? 'starFilled' : 'star'}"></span>
        </button>
      </div>
      <div class="mistake-card-body">
        <div class="mistake-card-title">${esc(m.title || m.questionText || '未命名错题')}</div>
        <div class="tag-row">
          ${m.chapter ? `<span class="tag tag-primary">${esc(m.chapter)}</span>` : ''}
          ${(m.errorTags || []).slice(0, 2).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
          ${(m.wrongCount || 0) >= 2 ? `<span class="tag tag-danger">错 ${m.wrongCount} 次</span>` : ''}
        </div>
        <div class="mistake-card-footer">
          <span class="due-chip ${isOverdue ? 'overdue' : isMastered ? 'mastered' : ''}">${dueText}</span>
          <span>${'★'.repeat(m.difficulty || 3)}</span>
        </div>
      </div>
    </article>
  `;
}

function bindMistakeCardEvents(root) {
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

  root.querySelectorAll('.mistake-card').forEach((card) => {
    card.addEventListener('click', () => {
      const item = state.mistakes.find((x) => x.id === card.dataset.id);
      if (item) openDetailModal(item);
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
        <h1 class="page-title">备考学情报告</h1>
        <p class="page-subtitle">精准定位各科薄弱点，把丢分项变成提分点</p>
      </div>
    </div>

    <div class="mini-stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));">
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
        <span class="mini-stat-label">已收录历年真题</span>
      </div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <div class="section-header" style="margin-top: 0;">
        <h3 class="section-title">近 7 天重刷曲线</h3>
        <span class="section-hint">保持每日手感不断档</span>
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
                    <span>已斩 ${s.mastered}/${s.total} (${pct}%)</span>
                  </div>
                  <div class="progress-bar-bg">
                    <div class="progress-bar-fg" style="width: ${pct}%"></div>
                  </div>
                </div>
              `;
                })
                .join('')
        }
      </div>

      <div class="card">
        <h3 class="section-title" style="margin-bottom: 14px;">高频失分原因 TOP</h3>
        ${
          topTags.length === 0
            ? `<p class="page-subtitle">录题时打上错因标签，自动为你生成失分诊断</p>`
            : topTags
                .map(([tag, count]) => {
                  const pct = Math.round((count / maxTagCount) * 100);
                  return `
                <div class="progress-row">
                  <div class="progress-row-head">
                    <span>${esc(tag)}</span>
                    <strong>${count} 题</strong>
                  </div>
                  <div class="progress-bar-bg">
                    <div class="progress-bar-fg" style="width: ${pct}%; background: linear-gradient(90deg, #F59E0B, #F43F5E);"></div>
                  </div>
                </div>
              `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

/* ==================== 4. 考研目标与系统设置 ==================== */
function renderSettingsView(container) {
  const s = state.settings;
  const nativeMode = isNativeApp();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">考研目标与设置</h1>
        <p class="page-subtitle">${nativeMode ? '当前运行在独立原生安卓 App 模式' : '当前为预览模式（打包为 APK 后启用原生定时提醒）'}</p>
      </div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <h3 class="section-title" style="margin-bottom: 12px;">考研目标配置</h3>
      <div class="form-group">
        <label class="form-label">目标院校 / 备考宣言</label>
        <input class="form-input" id="setTargetSchool" value="${esc(s.targetSchool)}" placeholder="例如：清华大学 · 计算机 408 一战上岸" />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">考研初试日期</label>
          <input class="form-input" type="date" id="setExamDate" value="${esc(s.examDate)}" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">当前备考阶段</label>
          <select class="form-select" id="setStudyStage">
            ${['基础期', '强化期', '冲刺期'].map((st) => `<option value="${st}" ${s.studyStage === st ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <div class="setting-item">
        <div>
          <div class="setting-title">每日定时复习通知（原生提醒）</div>
          <div class="setting-desc">在安卓手机通知栏定时提醒重刷今日错题</div>
        </div>
        <button class="switch ${s.reminderEnabled ? 'on' : ''}" id="setReminderSwitch"></button>
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">每日提醒时间</div>
          <div class="setting-desc">建议设在晚上复盘或早晨背书时段</div>
        </div>
        <input class="form-input" type="time" id="setReminderTime" value="${esc(s.reminderTime || '20:30')}" style="width:120px;" />
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">每日推送题量上限</div>
          <div class="setting-desc">控制每天智能推送的最大错题数</div>
        </div>
        <select class="form-select" id="setDailyLimit" style="width: 120px;">
          ${[10, 15, 20, 30, 50].map((n) => `<option value="${n}" ${s.dailyLimit === n ? 'selected' : ''}>${n} 题 / 天</option>`).join('')}
        </select>
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">遗忘曲线强度</div>
          <div class="setting-desc">冲刺期建议切换为“考前冲刺加密”</div>
        </div>
        <select class="form-select" id="setStrategy" style="width: 150px;">
          <option value="intensive" ${s.strategy === 'intensive' ? 'selected' : ''}>考前冲刺加密</option>
          <option value="balanced" ${s.strategy === 'balanced' ? 'selected' : ''}>标准艾宾浩斯</option>
          <option value="relaxed" ${s.strategy === 'relaxed' ? 'selected' : ''}>基础期稳健</option>
        </select>
      </div>
      <div class="setting-item">
        <div>
          <div class="setting-title">深色护眼模式</div>
          <div class="setting-desc">图书馆晚自习或睡前刷题更护眼</div>
        </div>
        <button class="switch ${s.darkMode ? 'on' : ''}" id="setDarkSwitch"></button>
      </div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <h3 class="section-title" style="margin-bottom: 10px;">考研科目管理</h3>
      <div class="selectable-chips" style="margin-bottom: 12px;">
        ${s.subjects.map((sub) => `<span class="tag tag-primary" style="padding: 5px 11px; font-size: 13px;">${esc(sub)}</span>`).join('')}
      </div>
      <div style="display: flex; gap: 8px;">
        <input class="form-input" id="newSubjectInput" placeholder="新增专业课科目（如：801宏微观、法硕、管综）" />
        <button class="btn btn-secondary" id="addSubjectBtn" style="white-space: nowrap;">添加</button>
      </div>
    </div>

    <div class="card">
      <h3 class="section-title" style="margin-bottom: 6px;">离线数据备份与管理</h3>
      <p class="setting-desc" style="margin-bottom: 14px;">所有错题照片和笔记均 100% 离线保存在本机，换手机前可一键导出 JSON 备份。</p>
      <div style="display: flex; flex-wrap: wrap; gap: 10px;">
        <button class="btn btn-secondary" id="exportBackupBtn">
          <span class="icon-slot" data-icon="download"></span>
          <span>导出备份</span>
        </button>
        <label class="btn btn-secondary" style="cursor: pointer;">
          <span class="icon-slot" data-icon="upload"></span>
          <span>导入恢复</span>
          <input type="file" id="importBackupInput" accept="application/json" hidden />
        </label>
        <button class="btn btn-secondary" id="restoreSampleBtn">恢复考研示例题</button>
        <button class="btn btn-danger" id="clearAllBtn">清空全部数据</button>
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
      showToast(state.settings.reminderEnabled ? `已设定每天 ${state.settings.reminderTime} 系统提醒` : '已关闭每日提醒');
    } else if (res.reason === 'web_preview') {
      showToast('已保存提醒时间（安装原生 APK 后自动生效）');
    }
  };

  container.querySelector('#setTargetSchool').addEventListener('change', async (e) => {
    state.settings.targetSchool = e.target.value.trim() || '考研一战成硕';
    await db.saveSettings(state.settings);
    showToast('已更新目标院校');
  });
  container.querySelector('#setExamDate').addEventListener('change', async (e) => {
    state.settings.examDate = e.target.value;
    await saveReminder();
    showToast('已更新考研倒计时日期');
  });
  container.querySelector('#setStudyStage').addEventListener('change', async (e) => {
    state.settings.studyStage = e.target.value;
    await db.saveSettings(state.settings);
    showToast(`当前阶段：${state.settings.studyStage}`);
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

  container.querySelector('#addSubjectBtn').addEventListener('click', async () => {
    const val = container.querySelector('#newSubjectInput').value.trim();
    if (!val) return;
    if (state.settings.subjects.includes(val)) return showToast('该科目已存在');
    state.settings.subjects.push(val);
    await db.saveSettings(state.settings);
    showToast(`已添加科目：${val}`);
    renderCurrentView();
  });

  container.querySelector('#exportBackupBtn').addEventListener('click', async () => {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `考研拾错备份_${getDateKey()}.json`;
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
    showToast('已恢复 5 道考研示例错题');
  });

  container.querySelector('#clearAllBtn').addEventListener('click', async () => {
    if (!confirm('确定要清空全部错题与刷题记录吗？此操作不可撤销。')) return;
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

  overlay.innerHTML = `
    <div class="modal-backdrop" id="captureBackdrop">
      <div class="modal-sheet">
        <div class="modal-header">
          <h2 class="modal-title">${isEdit ? '编辑考研错题' : '拍照 / 录入考研错题'}</h2>
          <button class="btn-icon" id="closeCaptureBtn"><span class="icon-slot" data-icon="close"></span></button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">题目照片（拍照 / 相册 / 拖拽 / Ctrl+V 粘贴）</label>
            <div id="questionUploadZone" class="capture-dropzone" ${questionDataUrl ? 'hidden' : ''}>
              <div style="font-size: 30px; margin-bottom: 4px;">📷</div>
              <div style="font-weight: 600;">拍下考研错题，支持一键扫描去灰 & 涂白原答案</div>
              <div class="capture-btn-row">
                <label class="btn btn-primary" style="cursor: pointer;">
                  <span class="icon-slot" data-icon="camera"></span>
                  <span>拍照上传</span>
                  <input type="file" id="cameraInput" accept="image/*" capture="environment" hidden />
                </label>
                <label class="btn btn-secondary" style="cursor: pointer;">
                  <span class="icon-slot" data-icon="image"></span>
                  <span>从相册选择</span>
                  <input type="file" id="galleryInput" accept="image/*" hidden />
                </label>
              </div>
            </div>

            <div id="questionEditorWrap" ${questionDataUrl ? '' : 'hidden'}>
              <div class="editor-stage"><canvas id="questionEditorCanvas"></canvas></div>
              <div class="editor-toolbar">
                <button type="button" class="tool-btn" id="toolBrushBtn"><span class="icon-slot" data-icon="eraser"></span><span>涂白原答案</span></button>
                <input type="range" id="brushSizeRange" min="12" max="64" value="28" style="width: 72px; display: none;" />
                <button type="button" class="tool-btn" id="toolEnhanceBtn"><span class="icon-slot" data-icon="wand"></span><span>扫描增强</span></button>
                <button type="button" class="tool-btn" id="toolRotateBtn"><span class="icon-slot" data-icon="rotate"></span><span>旋转</span></button>
                <button type="button" class="tool-btn" id="toolUndoBtn" disabled><span class="icon-slot" data-icon="undo"></span><span>撤销</span></button>
                <button type="button" class="tool-btn" id="toolClearImgBtn" style="margin-left:auto;color:var(--rose);"><span class="icon-slot" data-icon="trash"></span><span>重拍</span></button>
              </div>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">考研科目</label>
              <select class="form-select" id="capSubject">
                ${state.settings.subjects.map((sub) => `<option value="${esc(sub)}" ${(editingItem?.subject || state.settings.subjects[0]) === sub ? 'selected' : ''}>${esc(sub)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">题目来源（真题自动加权）</label>
              <select class="form-select" id="capSource">
                ${state.settings.sources.map((src) => `<option value="${esc(src)}" ${(editingItem?.source || '历年真题') === src ? 'selected' : ''}>${esc(src)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="form-group">
              <label class="form-label">章节 / 核心考点</label>
              <input class="form-input" id="capChapter" placeholder="如：泰勒展开 / 阅读主旨 / B树" value="${esc(editingItem?.chapter || '')}" />
            </div>
            <div class="form-group">
              <label class="form-label">难度星级</label>
              <div class="star-picker" id="capStarPicker" style="padding-top: 6px;">
                ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" class="${n <= difficulty ? 'active' : ''}"><span class="icon-slot" data-icon="starFilled"></span></button>`).join('')}
              </div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">题目标题（选填）</label>
            <input class="form-input" id="capTitle" placeholder="一句话概括本题考察内容" value="${esc(editingItem?.title || '')}" />
          </div>

          <div class="form-group">
            <label class="form-label">💡 一句话核心思路提示（重刷卡壳时先点开它，不直接剧透答案）</label>
            <input class="form-input" id="capHint" placeholder="例如：把 e^x 展开到 x³ 项，或回文找 however 后的主句" value="${esc(editingItem?.hint || '')}" />
          </div>

          <div class="form-group">
            <label class="form-label">失分错因（多选）</label>
            <div class="selectable-chips" id="capTagChips">
              ${state.settings.errorTags.map((t) => `<button type="button" class="sel-chip ${selectedTags.has(t) ? 'active' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">文字题干补充（无图时必填）</label>
            <textarea class="form-textarea" id="capQuestionText" placeholder="可直接粘贴文字题干...">${esc(editingItem?.questionText || '')}</textarea>
          </div>

          <div class="form-group">
            <label class="form-label">完整解析与避坑笔记（重刷时默认隐藏）</label>
            <textarea class="form-textarea" id="capAnswerText" placeholder="写下标准解法、关键公式与错因反思...">${esc(editingItem?.answerText || '')}</textarea>
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">答案解析图（可选）</label>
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
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" id="cancelCaptureBtn">取消</button>
          <button class="btn btn-primary" id="saveCaptureBtn">${isEdit ? '保存修改' : '保存到考研错题本'}</button>
        </div>
      </div>
    </div>
  `;

  hydrateStaticIcons(overlay);

  const canvas = overlay.querySelector('#questionEditorCanvas');
  const uploadZone = overlay.querySelector('#questionUploadZone');
  const editorWrap = overlay.querySelector('#questionEditorWrap');
  const toolBrushBtn = overlay.querySelector('#toolBrushBtn');
  const brushSizeRange = overlay.querySelector('#brushSizeRange');
  const toolUndoBtn = overlay.querySelector('#toolUndoBtn');

  editorCtrl = new ImageEditorController(canvas, () => {
    toolUndoBtn.disabled = !editorCtrl.canUndo();
  });
  if (questionDataUrl) editorCtrl.loadDataUrl(questionDataUrl);

  async function handleQuestionFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    questionDataUrl = await compressImageFile(file);
    uploadZone.hidden = true;
    editorWrap.hidden = false;
    await editorCtrl.loadDataUrl(questionDataUrl);
    showToast('照片已载入，可用“涂白原答案”遮盖笔迹');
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

  toolBrushBtn.addEventListener('click', () => {
    const next = !editorCtrl.brushMode;
    editorCtrl.setBrushMode(next);
    toolBrushBtn.classList.toggle('active', next);
    brushSizeRange.style.display = next ? 'inline-block' : 'none';
  });
  brushSizeRange.addEventListener('input', (e) => editorCtrl.setBrushSize(e.target.value));
  overlay.querySelector('#toolEnhanceBtn').addEventListener('click', () => {
    editorCtrl.enhanceDocument();
    showToast('已应用试卷去灰扫描增强');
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

  overlay.querySelectorAll('#capStarPicker button').forEach((btn) => {
    btn.addEventListener('click', () => {
      difficulty = Number(btn.dataset.star);
      overlay.querySelectorAll('#capStarPicker button').forEach((b) => b.classList.toggle('active', Number(b.dataset.star) <= difficulty));
    });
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

  overlay.querySelector('#saveCaptureBtn').addEventListener('click', async () => {
    const title = overlay.querySelector('#capTitle').value.trim();
    const chapter = overlay.querySelector('#capChapter').value.trim();
    const hint = overlay.querySelector('#capHint').value.trim();
    const questionText = overlay.querySelector('#capQuestionText').value.trim();
    const answerText = overlay.querySelector('#capAnswerText').value.trim();
    const subject = overlay.querySelector('#capSubject').value;
    const source = overlay.querySelector('#capSource').value;
    const finalQuestionImg = !editorWrap.hidden && canvas.width > 0 ? editorCtrl.exportDataUrl() : '';

    if (!finalQuestionImg && !questionText && !title) {
      return showToast('请至少拍照上传或填写题目文字');
    }

    const now = Date.now();
    const record = isEdit
      ? {
          ...editingItem,
          subject,
          source,
          chapter,
          hint,
          title: title || chapter || questionText.slice(0, 26) || `${subject}错题`,
          questionText,
          questionImage: finalQuestionImg,
          answerText,
          answerImage: answerDataUrl,
          errorTags: [...selectedTags],
          difficulty
        }
      : {
          id: `ky_${now}_${Math.random().toString(36).slice(2, 7)}`,
          subject,
          source,
          chapter,
          hint,
          title: title || chapter || questionText.slice(0, 26) || `${subject}拍照错题`,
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
    closeModal();
    showToast(isEdit ? '错题已更新' : '已收录并加入今日考研推送！');
    renderCurrentView();
  });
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
            ${item.source ? `<span class="tag tag-primary">${esc(item.source)}</span>` : ''}
            ${item.chapter ? `<span class="tag">${esc(item.chapter)}</span>` : ''}
            <span class="tag tag-amber">${'★'.repeat(item.difficulty || 3)}</span>
            <span class="tag">${dueText}</span>
            <span class="tag tag-danger">错 ${item.wrongCount || 0} 次</span>
          </div>

          ${
            item.questionImage
              ? `<div class="review-img-frame" id="detailQuestionImg" style="margin-bottom: 12px;">
                  <img src="${item.questionImage}" alt="题目图" />
                  <span class="zoom-hint"><span class="icon-slot" data-icon="zoom"></span>点击放大</span>
                </div>`
              : ''
          }
          ${item.questionText ? `<div class="review-text-block" style="margin-bottom: 14px;">${esc(item.questionText)}</div>` : ''}

          ${
            item.hint
              ? `<div class="hint-card" style="margin-bottom: 12px;">
                  <div class="hint-title"><span class="icon-slot" data-icon="bulb" style="width:15px;height:15px;"></span>核心思路提示</div>
                  <div style="font-size:14px;">${esc(item.hint)}</div>
                </div>`
              : ''
          }

          <div class="answer-card" style="box-shadow:none;">
            <div class="answer-header"><span class="icon-slot" data-icon="check"></span><span>完整解析与反思</span></div>
            ${item.answerImage ? `<img src="${item.answerImage}" id="detailAnswerImg" style="border-radius:10px;margin-bottom:10px;cursor:zoom-in;" />` : ''}
            <div class="review-text-block" style="margin-top:0;">${esc(item.answerText || '暂未填写文字解析，点击“编辑”随时补充。')}</div>
          </div>
        </div>
        <div class="modal-footer" style="justify-content: space-between;">
          <button class="btn btn-danger" id="deleteDetailBtn"><span class="icon-slot" data-icon="trash"></span><span>删除</span></button>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" id="editDetailBtn"><span class="icon-slot" data-icon="edit"></span><span>编辑</span></button>
            <button class="btn btn-primary" id="reviewSingleBtn"><span class="icon-slot" data-icon="play"></span><span>立即重刷</span></button>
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

/* ==================== 7. 沉浸重刷（含思路提示 + 限时倒计时） ==================== */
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
    perQuestionLimitSec: 180, // 限时模考每题 3 分钟
    questionStartAt: Date.now(),
    startedAt: Date.now(),
    stats: { again: 0, hard: 0, good: 0, easy: 0, masteredNow: 0 }
  };
  renderReviewOverlay();
}

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(s / 60)).padStart(2, '0');
  const r = String(s % 60).padStart(2, '0');
  return `${m}:${r}`;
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
          <div class="card" style="max-width:460px;width:100%;text-align:center;padding:32px 24px;">
            <div style="font-size:48px;margin-bottom:8px;">🏆</div>
            <h2 style="font-size:21px;font-weight:800;margin-bottom:6px;">${s.timed ? '限时抽考完成！' : '本轮考研重刷完成！'}</h2>
            <p style="color:var(--text-secondary);font-size:13px;margin-bottom:20px;">遗忘曲线已自动更新下次推送时间，继续保持！</p>
            <div class="mini-stats-grid" style="margin-bottom:22px;">
              <div class="mini-stat-card">
                <span class="mini-stat-value" style="color:var(--primary)">${totalRated}</span>
                <span class="mini-stat-label">完成题次</span>
              </div>
              <div class="mini-stat-card">
                <span class="mini-stat-value" style="color:var(--emerald)">${passRate}%</span>
                <span class="mini-stat-label">通过率</span>
              </div>
              <div class="mini-stat-card">
                <span class="mini-stat-value" style="color:var(--amber)">${avgSec}s</span>
                <span class="mini-stat-label">均题耗时</span>
              </div>
            </div>
            <button class="btn btn-primary" id="finishReviewBtn" style="width:100%;padding:13px;">返回备考大厅</button>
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
        <button class="btn-icon" id="openScratchpadBtn" title="草稿纸演算"><span class="icon-slot" data-icon="pen"></span></button>
        <button class="btn-icon" id="reviewStarBtn" title="收藏" style="color:${item.starred ? '#F59E0B' : ''}">
          <span class="icon-slot" data-icon="${item.starred ? 'starFilled' : 'star'}"></span>
        </button>
      </header>

      <div class="review-body">
        <div class="review-card-wrap">
          <div class="review-question-card">
            <div class="review-meta-row">
              <div class="tag-row">
                <span class="tag tag-primary">${esc(item.subject)}</span>
                ${item.source ? `<span class="tag">${esc(item.source)}</span>` : ''}
                ${item.chapter ? `<span class="tag">${esc(item.chapter)}</span>` : ''}
                ${(item.wrongCount || 0) >= 2 ? `<span class="tag tag-danger">曾错 ${item.wrongCount} 次</span>` : ''}
              </div>
              <span style="font-size:12px;color:var(--text-muted);">${s.timed ? '考场限时中' : '独立思考 / 右上角打草稿'}</span>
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
                  <div class="hint-title"><span class="icon-slot" data-icon="bulb" style="width:15px;height:15px;"></span>核心思路提示（顺着再推一遍！）</div>
                  <div style="font-size:14px;">${esc(item.hint)}</div>
                </div>`
              : ''
          }

          ${
            s.revealed
              ? `<div class="answer-card">
                  <div class="answer-header"><span class="icon-slot" data-icon="check"></span><span>标准解析与错因复盘</span></div>
                  ${item.hint ? `<div style="font-size:13px;color:var(--primary);background:var(--primary-soft);padding:8px 12px;border-radius:10px;margin-bottom:10px;">💡 思路：${esc(item.hint)}</div>` : ''}
                  ${(item.errorTags || []).length > 0 ? `<div class="tag-row" style="margin-bottom:10px;">${item.errorTags.map((t) => `<span class="tag tag-danger">错因：${esc(t)}</span>`).join('')}</div>` : ''}
                  ${item.answerImage ? `<div class="review-img-frame" id="reviewAnswerImg" style="margin-bottom:10px;"><img src="${item.answerImage}" alt="解析图" /></div>` : ''}
                  <div class="review-text-block" style="margin-top:0;">${esc(item.answerText || '暂未录入文字解析，请自行核对思路。')}</div>
                </div>`
              : ''
          }
        </div>
      </div>

      <footer class="review-footer">
        <div class="review-footer-inner">
          ${
            !s.revealed
              ? `<div style="display:flex;gap:10px;">
                  ${
                    item.hint && !s.hintShown
                      ? `<button class="btn btn-secondary" id="showHintBtn" style="flex:1;padding:13px;">
                          <span class="icon-slot" data-icon="bulb"></span>
                          <span>看思路提示</span>
                        </button>`
                      : ''
                  }
                  <button class="btn btn-primary" id="revealAnswerBtn" style="flex:1.4;padding:13px;font-size:15px;">
                    <span class="icon-slot" data-icon="eye"></span>
                    <span>查看答案与解析</span>
                  </button>
                </div>`
              : `<div class="rating-grid">
                  <button class="rating-btn rating-again" data-rate="again"><strong>完全不会</strong><span>本轮重刷</span></button>
                  <button class="rating-btn rating-hard" data-rate="hard"><strong>有点模糊</strong><span>${pHard.label}</span></button>
                  <button class="rating-btn rating-good" data-rate="good"><strong>想起来了</strong><span>${pGood.label}</span></button>
                  <button class="rating-btn rating-easy" data-rate="easy"><strong>彻底斩题</strong><span>${pEasy.label}</span></button>
                </div>`
          }
        </div>
      </footer>
    </div>
  `;

  hydrateStaticIcons(overlay);

  // 实时计时器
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
        timerText.textContent = `超时 +${formatSec(-rem)}`;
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
  overlay.querySelector('#openScratchpadBtn').addEventListener('click', () => openScratchpadDrawer());
  overlay.querySelector('#reviewStarBtn').addEventListener('click', async () => {
    item.starred = !item.starred;
    const saved = await db.getMistake(item.id);
    if (saved) {
      saved.starred = item.starred;
      await db.saveMistake(saved);
    }
    showToast(item.starred ? '已加入压轴收藏' : '已取消收藏');
    renderReviewOverlay();
  });
  overlay.querySelector('#reviewQuestionImg')?.addEventListener('click', () => openLightbox(item.questionImage));
  overlay.querySelector('#reviewAnswerImg')?.addEventListener('click', () => openLightbox(item.answerImage));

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
      await db.saveMistake(updated);
      await db.addReviewLog({
        id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mistakeId: item.id,
        rating,
        dateKey: getDateKey(),
        timestamp: Date.now()
      });

      s.stats[rating] += 1;
      if (rating === 'again') {
        s.queue.push({ ...updated });
        showToast('已排入本轮末尾再次巩固');
      } else if (updated.status === 'mastered' && latest.status !== 'mastered') {
        s.stats.masteredNow += 1;
        showToast('恭喜斩题！离上岸又近一步 🎯');
      }

      s.index += 1;
      s.revealed = false;
      s.hintShown = false;
      s.questionStartAt = Date.now();
      renderReviewOverlay();
    });
  });
}

/* ==================== 8. 考研番茄专注钟弹窗 ==================== */
function openPomodoroModal() {
  const modal = document.createElement('div');
  modal.className = 'modal-backdrop';
  let durationSec = 25 * 60;
  let remaining = durationSec;
  let running = false;
  let timer = null;

  modal.innerHTML = `
    <div class="modal-sheet" style="max-width:400px;">
      <div class="modal-header">
        <h2 class="modal-title">考研番茄专注钟</h2>
        <button class="btn-icon" id="pomoCloseBtn"><span class="icon-slot" data-icon="close"></span></button>
      </div>
      <div class="modal-body" style="text-align:center;">
        <div class="selectable-chips" style="justify-content:center;margin-bottom:10px;">
          <button class="sel-chip active" data-min="25">25 分钟标准</button>
          <button class="sel-chip" data-min="45">45 分钟真题</button>
          <button class="sel-chip" data-min="5">5 分钟休息</button>
        </div>
        <div class="pomo-display" id="pomoDisplay">25:00</div>
        <p style="font-size:12px;color:var(--text-muted);margin-bottom:18px;">放下杂念，全神贯注攻克眼前这一轮错题</p>
        <div style="display:flex;justify-content:center;gap:10px;">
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
    if (running) {
      stop();
    } else {
      running = true;
      toggleBtn.textContent = '暂停';
      timer = setInterval(() => {
        remaining -= 1;
        syncDisp();
        if (remaining <= 0) {
          stop();
          showToast('🍅 专注计时结束，休息 5 分钟再战！');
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

/* ==================== 9. 草稿纸抽屉 & 图片放大 ==================== */
function openScratchpadDrawer() {
  const drawer = document.createElement('div');
  drawer.className = 'scratchpad-drawer';
  drawer.innerHTML = `
    <div class="scratchpad-panel">
      <div class="scratchpad-bar">
        <div style="display:flex;align-items:center;gap:12px;">
          <strong style="font-size:15px;">草稿纸演算</strong>
          <div class="color-dots">
            <button class="color-dot active" data-color="#1E293B" style="background:#1E293B;"></button>
            <button class="color-dot" data-color="#2563EB" style="background:#2563EB;"></button>
            <button class="color-dot" data-color="#DC2626" style="background:#DC2626;"></button>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button class="tool-btn" id="padEraserBtn" style="background:#F1F5F9;color:#0F172A;">橡皮</button>
          <button class="tool-btn" id="padClearBtn" style="background:#F1F5F9;color:#0F172A;">清空</button>
          <button class="btn-icon" id="padCloseBtn" style="background:#F1F5F9;color:#0F172A;"><span class="icon-slot" data-icon="close"></span></button>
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
  lb.innerHTML = `<img src="${src}" alt="全屏查看" />`;
  lb.addEventListener('click', () => lb.remove());
  document.body.appendChild(lb);
}

/* ==================== 10. 启动初始化 ==================== */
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

  // 在原生 APK 中自动同步一次每日定时通知
  if (isNativeApp() && state.settings.reminderEnabled) {
    syncDailyReminder({
      enabled: true,
      timeStr: state.settings.reminderTime,
      daysLeft: getDaysUntilExam(state.settings.examDate),
      dueCount: getDueCount(state.mistakes)
    });
  }

  renderCurrentView();
}

bootstrap();
