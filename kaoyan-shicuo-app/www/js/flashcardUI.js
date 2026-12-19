// 奶蛙考研 · 记忆闪卡模块（卡组大厅 / 3D 翻卡沉浸背诵 / 单张新建 / 批量导入 / AI 智能拆卡）
import { db } from './db.js';
import {
  calculateNextSchedule,
  endOfToday,
  formatRelativeDue,
  getDateKey,
  getDueCount
} from './algorithm.js';
import { parseBatchFlashcardsText, renderClozeText } from './flashcardData.js';
import { generateFlashcardsByAI } from './aiVision.js';
import { triggerHaptic } from './nativeBridge.js';

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildFlashcardQueue(cards, { deck = 'all', mode = 'due', limit = 20 } = {}) {
  const todayEnd = endOfToday();
  let pool = [...cards];
  if (deck && deck !== 'all') {
    pool = pool.filter((c) => c.deck === deck);
  }
  if (mode === 'due') {
    const due = pool
      .filter((c) => (c.nextReviewAt || 0) <= todayEnd)
      .sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));
    return due.slice(0, limit);
  }
  if (mode === 'starred') {
    return pool.filter((c) => c.starred).slice(0, limit);
  }
  // random 乱序抽背
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, limit);
}

/**
 * 渲染首页中的「记忆闪卡」完整视图
 */
export function renderFlashcardsHomeSection(container, ctx) {
  const { state, showToast, hydrateStaticIcons, reloadData, renderCurrentView } = ctx;
  const decks = state.settings.cardDecks || [];
  const cards = state.flashcards || [];
  const todayEnd = endOfToday();
  const activeDeck = state.fcDeck || 'all';
  const activeMode = state.fcMode || 'due';

  const queue = buildFlashcardQueue(cards, {
    deck: activeDeck,
    mode: activeMode,
    limit: Math.max(20, state.settings.dailyLimit || 20)
  });

  const visibleCards = cards.filter((c) => (activeDeck === 'all' ? true : c.deck === activeDeck));
  const totalDue = getDueCount(cards);
  const masteredTotal = cards.filter((c) => c.status === 'mastered').length;

  const modeLabels = [
    { id: 'due', label: '今日到期', desc: '按艾宾浩斯遗忘曲线背诵到期闪卡' },
    { id: 'random', label: '乱序抽背', desc: '打乱顺序检验公式与考点是否真背熟' },
    { id: 'starred', label: '重点收藏', desc: '专背手动标星的高频必考硬骨头' }
  ];
  const curModeObj = modeLabels.find((m) => m.id === activeMode) || modeLabels[0];

  const html = `
    <!-- 闪卡行动主卡 -->
    <section class="hero-card">
      <div class="hero-top">
        <div>
          <div class="hero-kicker">
            <span class="icon-slot" data-icon="zap"></span>
            <span>${activeDeck === 'all' ? '全部卡组' : esc(activeDeck)} · ${curModeObj.label}</span>
          </div>
          <h2 class="hero-title">
            ${queue.length > 0 ? `本轮待背 ${queue.length} 张闪卡` : '当前卡组已全部背完 🎉'}
          </h2>
          <p class="hero-desc">共 ${cards.length} 张卡 · 已熟记 ${masteredTotal} 张 · 今日到期 ${totalDue} 张</p>
        </div>
      </div>

      <div class="hero-actions" style="flex-wrap:wrap;">
        <button class="btn-hero-primary" id="fcStartStudyBtn" ${queue.length === 0 ? 'disabled' : ''}>
          <span class="icon-slot" data-icon="play"></span>
          <span>${queue.length > 0 ? '开始翻卡背诵' : '暂无待背卡片'}</span>
        </button>
        <button class="btn-hero-ghost" id="fcNewCardBtn">
          <span class="icon-slot" data-icon="plus" style="width:16px;height:16px;"></span>
          <span>新建卡</span>
        </button>
        <button class="btn-hero-ghost" id="fcAiGenBtn" title="输入知识点或粘贴讲义，AI 一键拆成多张记忆闪卡">
          <span class="icon-slot" data-icon="sparkles" style="width:16px;height:16px;"></span>
          <span>AI 拆卡</span>
        </button>
      </div>
    </section>

    <!-- 背诵模式切换 -->
    <div class="mode-pills" id="fcModePills" style="margin-bottom:14px;">
      ${modeLabels
        .map(
          (m) => `<button class="mode-pill ${activeMode === m.id ? 'active' : ''}" data-fcmode="${m.id}">${m.label}</button>`
        )
        .join('')}
      <button class="mode-pill" id="fcBatchImportBtn" style="margin-left:auto;">批量导入</button>
    </div>

    <!-- 卡组网格 -->
    <div class="section-header" style="margin-top:6px;">
      <h3 class="section-title">考研卡组</h3>
      <button class="section-hint" id="fcManageDecksBtn" style="color:var(--primary);font-weight:700;">+ 新建/管理卡组</button>
    </div>
    <div class="deck-grid" id="fcDeckGrid">
      <div class="deck-card ${activeDeck === 'all' ? 'active' : ''}" data-deck="all">
        <div class="deck-name">全部卡组</div>
        <div class="deck-meta">
          <span>共 ${cards.length} 张</span>
          <span class="deck-due">${totalDue > 0 ? `待背 ${totalDue}` : '已清空'}</span>
        </div>
      </div>
      ${decks
        .map((d) => {
          const dc = cards.filter((c) => c.deck === d);
          const dd = dc.filter((c) => (c.nextReviewAt || 0) <= todayEnd).length;
          return `
          <div class="deck-card ${activeDeck === d ? 'active' : ''}" data-deck="${esc(d)}">
            <div class="deck-name">${esc(d)}</div>
            <div class="deck-meta">
              <span>${dc.length} 张</span>
              <span class="deck-due">${dd > 0 ? `待背 ${dd}` : '✓ 已背完'}</span>
            </div>
          </div>
        `;
        })
        .join('')}
    </div>

    <!-- 卡片清单预览 -->
    <div class="section-header">
      <h3 class="section-title">卡片清单（${visibleCards.length}）</h3>
      <span class="section-hint">点击卡片可编辑或单张背诵</span>
    </div>
    ${
      visibleCards.length === 0
        ? `
      <div class="empty-state">
        <div class="empty-emoji">⚡</div>
        <div class="empty-title">这个卡组还没有闪卡</div>
        <div class="empty-desc">点击上方「新建卡」、「批量导入」或「✨ AI 拆卡」快速制作考研背诵卡。</div>
      </div>
    `
        : `
      <div class="mistake-list">
        ${visibleCards
          .map((c) => {
            const dueText = formatRelativeDue(c.nextReviewAt || Date.now(), c.status);
            const isOverdue = (c.nextReviewAt || 0) <= todayEnd && c.status !== 'mastered';
            const isMastered = c.status === 'mastered';
            return `
            <article class="mistake-row-card" data-fc-id="${esc(c.id)}">
              <div class="row-main">
                <div class="row-title">${esc(c.front.replace(/\n/g, ' '))}</div>
                <div class="row-meta">
                  <span class="tag tag-primary">${esc(c.deck)}</span>
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:200px;">${esc(c.back.replace(/\{\{|\}\}/g, '').replace(/\n/g, ' '))}</span>
                </div>
              </div>
              <div class="row-right">
                <button class="star-mini-btn ${c.starred ? 'starred' : ''}" data-fc-star="${esc(c.id)}">
                  <span class="icon-slot" style="width:17px;height:17px;" data-icon="${c.starred ? 'starFilled' : 'star'}"></span>
                </button>
                <span class="due-chip ${isOverdue ? 'overdue' : isMastered ? 'mastered' : ''}">${dueText}</span>
              </div>
            </article>
          `;
          })
          .join('')}
      </div>
    `
    }
  `;

  const mount = document.createElement('div');
  mount.innerHTML = html;
  container.appendChild(mount);
  hydrateStaticIcons(mount);

  mount.querySelector('#fcStartStudyBtn')?.addEventListener('click', () => {
    if (queue.length > 0) startFlashcardSession(queue, ctx);
  });
  mount.querySelector('#fcNewCardBtn')?.addEventListener('click', () => openFlashcardEditorModal(null, ctx));
  mount.querySelector('#fcAiGenBtn')?.addEventListener('click', () => openAiFlashcardModal(ctx));
  mount.querySelector('#fcBatchImportBtn')?.addEventListener('click', () => openBatchImportModal(ctx));
  mount.querySelector('#fcManageDecksBtn')?.addEventListener('click', () => openDeckManagerModal(ctx));

  mount.querySelectorAll('[data-fcmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.fcMode = btn.dataset.fcmode;
      renderCurrentView();
    });
  });

  mount.querySelectorAll('[data-deck]').forEach((card) => {
    card.addEventListener('click', () => {
      state.fcDeck = card.dataset.deck;
      renderCurrentView();
    });
  });

  mount.querySelectorAll('[data-fc-star]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const item = cards.find((x) => x.id === btn.dataset.fcStar);
      if (!item) return;
      item.starred = !item.starred;
      await db.saveFlashcard(item);
      showToast(item.starred ? '已收藏到重点闪卡' : '已取消收藏');
      renderCurrentView();
    });
  });

  mount.querySelectorAll('[data-fc-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const item = cards.find((x) => x.id === row.dataset.fcId);
      if (item) openFlashcardEditorModal(item, ctx);
    });
  });
}

/* ==================== 沉浸 3D 翻卡背诵流（带防手滑撤销） ==================== */
export function startFlashcardSession(queue, ctx) {
  const { state } = ctx;
  state.fcSession = {
    queue: queue.map((c) => ({ ...c })),
    index: 0,
    flipped: false,
    startedAt: Date.now(),
    undoStack: [],
    stats: { again: 0, hard: 0, good: 0, easy: 0 }
  };
  renderFlashcardOverlay(ctx);
}

function renderFlashcardOverlay(ctx) {
  const { state, showToast, hydrateStaticIcons, reloadData, renderCurrentView } = ctx;
  const s = state.fcSession;
  const overlay = document.getElementById('overlayRoot');
  if (!s) {
    overlay.innerHTML = '';
    return;
  }

  // 全部背完结算页
  if (s.index >= s.queue.length) {
    const elapsedSec = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
    const totalRated = s.stats.again + s.stats.hard + s.stats.good + s.stats.easy;
    const passRate = totalRated > 0 ? Math.round(((s.stats.good + s.stats.easy) / totalRated) * 100) : 100;
    const timeLabel = elapsedSec >= 60 ? `${Math.floor(elapsedSec / 60)}分${elapsedSec % 60}秒` : `${elapsedSec}秒`;

    overlay.innerHTML = `
      <div class="review-fullscreen">
        <div class="review-body" style="display:flex;align-items:center;justify-content:center;">
          <div class="card" style="max-width:420px;width:100%;text-align:center;padding:32px 24px;">
            <img src="./icons/icon-192.png" alt="奶蛙" style="width:72px;height:72px;border-radius:20px;margin:0 auto 12px;" />
            <h2 style="font-size:20px;font-weight:800;margin-bottom:6px;">本轮闪卡背诵完成！</h2>
            <p style="color:var(--text-secondary);font-size:13px;margin-bottom:20px;">艾宾浩斯曲线已为你排好下次复习时间</p>
            <div class="mini-stats-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:20px;">
              <div class="mini-stat-card"><span class="mini-stat-value" style="color:var(--primary)">${totalRated}</span><span class="mini-stat-label">背诵卡次</span></div>
              <div class="mini-stat-card"><span class="mini-stat-value" style="color:var(--emerald)">${passRate}%</span><span class="mini-stat-label">记住率</span></div>
              <div class="mini-stat-card"><span class="mini-stat-value" style="color:var(--amber)">${timeLabel}</span><span class="mini-stat-label">用时</span></div>
            </div>
            <button class="btn btn-primary" id="fcFinishBtn" style="width:100%;padding:13px;">返回闪卡大厅</button>
          </div>
        </div>
      </div>
    `;
    overlay.querySelector('#fcFinishBtn').addEventListener('click', async () => {
      state.fcSession = null;
      overlay.innerHTML = '';
      await reloadData();
      renderCurrentView();
    });
    return;
  }

  const card = s.queue[s.index];
  const pct = Math.round((s.index / s.queue.length) * 100);
  const strat = state.settings.strategy;
  const pHard = calculateNextSchedule(card, 'hard', strat);
  const pGood = calculateNextSchedule(card, 'good', strat);
  const pEasy = calculateNextSchedule(card, 'easy', strat);

  overlay.innerHTML = `
    <div class="review-fullscreen">
      <header class="review-topbar">
        <button class="btn-icon" id="fcExitBtn" title="退出"><span class="icon-slot" data-icon="arrowLeft"></span></button>
        <div class="review-progress-track"><div class="review-progress-fill" style="width:${pct}%"></div></div>
        <span class="review-counter">${s.index + 1}/${s.queue.length}</span>
        ${
          s.undoStack.length > 0
            ? `<button class="btn-icon" id="fcUndoBtn" title="撤销上一张" style="color:var(--primary);"><span class="icon-slot" data-icon="undo"></span></button>`
            : ''
        }
        <button class="btn-icon" id="fcStarBtn" style="color:${card.starred ? '#F59E0B' : ''}">
          <span class="icon-slot" data-icon="${card.starred ? 'starFilled' : 'star'}"></span>
        </button>
      </header>

      <div class="review-body" style="display:flex;align-items:center;justify-content:center;">
        <div class="fc-stage" id="fcStage">
          <div class="fc-card-3d ${s.flipped ? 'flipped' : ''}" id="fcCard3d">
            <!-- 正面 -->
            <div class="fc-face fc-face-front">
              <div class="fc-face-label">
                <span class="tag tag-primary">${esc(card.deck)}</span>
                <span>正面 · 先在脑中回忆</span>
              </div>
              <div class="fc-front-text">${renderClozeText(card.front, false)}</div>
              <div class="fc-flip-hint">轻点卡片任意处翻转查看答案 ↻</div>
            </div>
            <!-- 背面 -->
            <div class="fc-face fc-face-back">
              <div class="fc-face-label">
                <span class="tag tag-success">答案与核心记忆点</span>
                <span>轻点可翻回正面</span>
              </div>
              <div class="fc-back-text">${renderClozeText(card.back, true)}</div>
              ${card.tip ? `<div class="fc-tip-box"><strong>💡 口诀/提醒：</strong>${esc(card.tip)}</div>` : ''}
            </div>
          </div>
        </div>
      </div>

      <footer class="review-footer">
        <div class="review-footer-inner">
          ${
            !s.flipped
              ? `<button class="btn btn-primary" id="fcFlipBtn" style="width:100%;padding:14px;font-size:15px;">翻转查看答案</button>`
              : `<div class="rating-grid">
                  <button class="rating-btn rating-again" data-fc-rate="again"><strong>没记住</strong><span>本轮重背</span></button>
                  <button class="rating-btn rating-hard" data-fc-rate="hard"><strong>模糊</strong><span>${pHard.label}</span></button>
                  <button class="rating-btn rating-good" data-fc-rate="good"><strong>记住了</strong><span>${pGood.label}</span></button>
                  <button class="rating-btn rating-easy" data-fc-rate="easy"><strong>滚瓜烂熟</strong><span>${pEasy.label}</span></button>
                </div>`
          }
        </div>
      </footer>
    </div>
  `;

  hydrateStaticIcons(overlay);

  const toggleFlip = () => {
    s.flipped = !s.flipped;
    triggerHaptic('light');
    renderFlashcardOverlay(ctx);
  };

  overlay.querySelector('#fcStage').addEventListener('click', toggleFlip);
  overlay.querySelector('#fcFlipBtn')?.addEventListener('click', toggleFlip);

  overlay.querySelector('#fcExitBtn').addEventListener('click', async () => {
    state.fcSession = null;
    overlay.innerHTML = '';
    await reloadData();
    renderCurrentView();
  });

  overlay.querySelector('#fcStarBtn').addEventListener('click', async () => {
    card.starred = !card.starred;
    const saved = await db.getFlashcard(card.id);
    if (saved) {
      saved.starred = card.starred;
      await db.saveFlashcard(saved);
    }
    showToast(card.starred ? '已收藏闪卡' : '已取消收藏');
    renderFlashcardOverlay(ctx);
  });

  // 防手滑撤销上一张闪卡评分
  overlay.querySelector('#fcUndoBtn')?.addEventListener('click', async () => {
    if (s.undoStack.length === 0) return;
    const last = s.undoStack.pop();
    await db.saveFlashcard(last.prevCard);
    if (last.reviewLogId) await db.deleteReviewLog(last.reviewLogId);
    if (last.wasAppended) s.queue.pop();
    s.stats[last.rating] = Math.max(0, (s.stats[last.rating] || 1) - 1);
    s.index = last.prevIndex;
    s.queue[s.index] = { ...last.prevCard };
    s.flipped = true;
    triggerHaptic('light');
    showToast('已退回上一张闪卡');
    renderFlashcardOverlay(ctx);
  });

  overlay.querySelectorAll('[data-fc-rate]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rating = btn.dataset.fcRate;
      const latest = (await db.getFlashcard(card.id)) || card;
      const prevCard = { ...latest };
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
      const logId = `fcrev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await db.saveFlashcard(updated);
      await db.addReviewLog({
        id: logId,
        mistakeId: card.id,
        type: 'flashcard',
        rating,
        dateKey: getDateKey(),
        timestamp: Date.now()
      });

      const wasAppended = rating === 'again';
      s.undoStack.push({ prevCard, reviewLogId: logId, prevIndex: s.index, rating, wasAppended });
      s.stats[rating] += 1;

      if (wasAppended) {
        s.queue.push({ ...updated });
        triggerHaptic('warning');
        showToast('已排到本轮末尾再背一次');
      } else if (rating === 'easy') {
        triggerHaptic('success');
      } else {
        triggerHaptic('light');
      }

      s.index += 1;
      s.flipped = false;
      renderFlashcardOverlay(ctx);
    });
  });
}

/* ==================== 新建 / 编辑单张闪卡弹窗 ==================== */
export function openFlashcardEditorModal(editingCard, ctx) {
  const { state, showToast, hydrateStaticIcons, reloadData, renderCurrentView } = ctx;
  const isEdit = Boolean(editingCard);
  const overlay = document.getElementById('overlayRoot');
  const decks = state.settings.cardDecks || ['高数/线代公式'];
  const defaultDeck = editingCard?.deck || (state.fcDeck && state.fcDeck !== 'all' ? state.fcDeck : decks[0]);

  overlay.innerHTML = `
    <div class="modal-backdrop" id="fcEditBackdrop">
      <div class="modal-sheet" style="max-width:540px;">
        <div class="modal-header">
          <h2 class="modal-title">${isEdit ? '编辑记忆闪卡' : '新建记忆闪卡'}</h2>
          <button class="btn-icon" id="fcEditCloseBtn"><span class="icon-slot" data-icon="close"></span></button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">所属卡组</label>
            <select class="form-select" id="fcDeckSelect">
              ${decks.map((d) => `<option value="${esc(d)}" ${d === defaultDeck ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">正面（公式名 / 设问 / 考点，可用 {{关键词}} 挖空）</label>
            <textarea class="form-textarea" id="fcFrontInput" placeholder="例如：写出 sin x 和 ln(1+x) 的泰勒展开到 x³ 项">${esc(editingCard?.front || '')}</textarea>
          </div>
          <div class="form-group">
            <label class="form-label">背面（答案 / 推导 / 模板，用 {{关键词}} 会自动高亮显示）</label>
            <textarea class="form-textarea" id="fcBackInput" style="min-height:110px;" placeholder="例如：sin x = x - {{x³/6}} + o(x³)">${esc(editingCard?.back || '')}</textarea>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">💡 记忆口诀 / 避坑提醒（选填）</label>
            <input class="form-input" id="fcTipInput" placeholder="如：四字口诀“来动目标”" value="${esc(editingCard?.tip || '')}" />
          </div>
        </div>
        <div class="modal-footer" style="justify-content:space-between;">
          ${isEdit ? `<button class="btn btn-danger" id="fcDeleteBtn">删除</button>` : `<span></span>`}
          <div style="display:flex;gap:8px;">
            ${!isEdit ? `<button class="btn btn-secondary" id="fcSaveNextBtn">保存并建下一张</button>` : ''}
            <button class="btn btn-primary" id="fcSaveBtn">${isEdit ? '保存修改' : '保存闪卡'}</button>
          </div>
        </div>
      </div>
    </div>
  `;
  hydrateStaticIcons(overlay);

  const close = () => (overlay.innerHTML = '');
  overlay.querySelector('#fcEditCloseBtn').addEventListener('click', close);
  overlay.querySelector('#fcEditBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'fcEditBackdrop') close();
  });

  const doSave = async (nextOne = false) => {
    const deck = overlay.querySelector('#fcDeckSelect').value;
    const front = overlay.querySelector('#fcFrontInput').value.trim();
    const back = overlay.querySelector('#fcBackInput').value.trim();
    const tip = overlay.querySelector('#fcTipInput').value.trim();
    if (!front || !back) return showToast('请填写闪卡正面和背面内容');

    const now = Date.now();
    const record = isEdit
      ? { ...editingCard, deck, front, back, tip }
      : {
          id: `fc_${now}_${Math.random().toString(36).slice(2, 7)}`,
          deck,
          front,
          back,
          tip,
          image: '',
          starred: false,
          status: 'new',
          easeFactor: 2.5,
          interval: 0,
          repetitions: 0,
          wrongCount: 0,
          reviewCount: 0,
          nextReviewAt: now,
          lastReviewedAt: null,
          createdAt: now
        };
    await db.saveFlashcard(record);
    await reloadData();
    triggerHaptic('success');
    close();
    renderCurrentView();
    if (nextOne) {
      showToast('已保存！继续创建下一张');
      openFlashcardEditorModal(null, ctx);
    } else {
      showToast(isEdit ? '闪卡已更新' : '闪卡已加入背诵队列！');
    }
  };

  overlay.querySelector('#fcSaveBtn').addEventListener('click', () => doSave(false));
  overlay.querySelector('#fcSaveNextBtn')?.addEventListener('click', () => doSave(true));
  overlay.querySelector('#fcDeleteBtn')?.addEventListener('click', async () => {
    if (!confirm('确定要删除这张闪卡吗？')) return;
    await db.deleteFlashcard(editingCard.id);
    await reloadData();
    close();
    showToast('已删除闪卡');
    renderCurrentView();
  });
}

/* ==================== 批量导入闪卡弹窗 ==================== */
function openBatchImportModal(ctx) {
  const { state, showToast, hydrateStaticIcons, reloadData, renderCurrentView } = ctx;
  const overlay = document.getElementById('overlayRoot');
  const decks = state.settings.cardDecks || ['高数/线代公式'];
  const defaultDeck = state.fcDeck && state.fcDeck !== 'all' ? state.fcDeck : decks[0];

  overlay.innerHTML = `
    <div class="modal-backdrop" id="fcBatchBackdrop">
      <div class="modal-sheet" style="max-width:560px;">
        <div class="modal-header">
          <h2 class="modal-title">批量粘贴导入闪卡</h2>
          <button class="btn-icon" id="fcBatchCloseBtn"><span class="icon-slot" data-icon="close"></span></button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">导入到卡组</label>
            <select class="form-select" id="fcBatchDeck">
              ${decks.map((d) => `<option value="${esc(d)}" ${d === defaultDeck ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">每行一张，格式为 <strong>问题 :: 答案</strong>（也支持中文冒号 ：）</label>
            <textarea class="form-textarea" id="fcBatchText" style="min-height:170px;" placeholder="示例：\n1 - cos x 等价无穷小 :: {{(1/2)x²}}\n古田会议确立的原则 :: {{思想建党、政治建军}}\naddress 考研熟词僻义 :: {{处理、解决}}"></textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" id="fcBatchCancelBtn">取消</button>
          <button class="btn btn-primary" id="fcBatchSubmitBtn">一键批量导入</button>
        </div>
      </div>
    </div>
  `;
  hydrateStaticIcons(overlay);

  const close = () => (overlay.innerHTML = '');
  overlay.querySelector('#fcBatchCloseBtn').addEventListener('click', close);
  overlay.querySelector('#fcBatchCancelBtn').addEventListener('click', close);

  overlay.querySelector('#fcBatchSubmitBtn').addEventListener('click', async () => {
    const deck = overlay.querySelector('#fcBatchDeck').value;
    const items = parseBatchFlashcardsText(overlay.querySelector('#fcBatchText').value);
    if (items.length === 0) return showToast('未识别到有效行，请按「问题 :: 答案」格式每行输入一条');
    const now = Date.now();
    for (let i = 0; i < items.length; i++) {
      await db.saveFlashcard({
        id: `fc_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        deck,
        front: items[i].front,
        back: items[i].back,
        tip: '',
        image: '',
        starred: false,
        status: 'new',
        easeFactor: 2.5,
        interval: 0,
        repetitions: 0,
        wrongCount: 0,
        reviewCount: 0,
        nextReviewAt: now - i * 10,
        lastReviewedAt: null,
        createdAt: now - i * 10
      });
    }
    await reloadData();
    triggerHaptic('success');
    close();
    showToast(`成功批量导入 ${items.length} 张闪卡！`);
    renderCurrentView();
  });
}

/* ==================== AI 智能拆卡弹窗 ==================== */
function openAiFlashcardModal(ctx) {
  const { state, showToast, hydrateStaticIcons, reloadData, renderCurrentView } = ctx;
  const overlay = document.getElementById('overlayRoot');
  const decks = state.settings.cardDecks || ['高数/线代公式'];
  const defaultDeck = state.fcDeck && state.fcDeck !== 'all' ? state.fcDeck : decks[0];

  overlay.innerHTML = `
    <div class="modal-backdrop" id="fcAiBackdrop">
      <div class="modal-sheet" style="max-width:560px;">
        <div class="modal-header">
          <h2 class="modal-title">✨ AI 智能生成考研闪卡</h2>
          <button class="btn-icon" id="fcAiCloseBtn"><span class="icon-slot" data-icon="close"></span></button>
        </div>
        <div class="modal-body">
          <div style="display:grid;grid-template-columns:1fr 110px;gap:10px;">
            <div class="form-group">
              <label class="form-label">存入卡组</label>
              <select class="form-select" id="fcAiDeck">
                ${decks.map((d) => `<option value="${esc(d)}" ${d === defaultDeck ? 'selected' : ''}>${esc(d)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">生成张数</label>
              <select class="form-select" id="fcAiCount">
                <option value="5" selected>5 张</option>
                <option value="8">8 张</option>
                <option value="10">10 张</option>
              </select>
            </div>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">输入考研考点主题，或直接粘贴一段政治/专业课讲义</label>
            <textarea class="form-textarea" id="fcAiInput" style="min-height:130px;" placeholder="例如：\n1. 高数常考的 5 个积分公式与点火公式\n2. 考研政治史纲：抗日战争时期重要会议\n3. 直接粘贴一段 408 操作系统死锁讲义..."></textarea>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" id="fcAiCancelBtn">取消</button>
          <button class="btn btn-primary" id="fcAiRunBtn">✨ 一键生成并入库</button>
        </div>
      </div>
    </div>
  `;
  hydrateStaticIcons(overlay);

  const close = () => (overlay.innerHTML = '');
  overlay.querySelector('#fcAiCloseBtn').addEventListener('click', close);
  overlay.querySelector('#fcAiCancelBtn').addEventListener('click', close);

  const runBtn = overlay.querySelector('#fcAiRunBtn');
  runBtn.addEventListener('click', async () => {
    const deck = overlay.querySelector('#fcAiDeck').value;
    const count = Number(overlay.querySelector('#fcAiCount').value) || 5;
    const text = overlay.querySelector('#fcAiInput').value.trim();
    if (!text) return showToast('请先输入知识点主题或粘贴讲义');

    runBtn.disabled = true;
    runBtn.textContent = 'AI 拆卡中...';
    try {
      const cards = await generateFlashcardsByAI({
        topicOrNotes: text,
        count,
        baseUrl: state.settings.aiBaseUrl,
        apiKey: state.settings.aiApiKey,
        model: state.settings.aiModel
      });
      const now = Date.now();
      for (let i = 0; i < cards.length; i++) {
        await db.saveFlashcard({
          id: `fcai_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          deck,
          front: cards[i].front,
          back: cards[i].back,
          tip: cards[i].tip || '',
          image: '',
          starred: false,
          status: 'new',
          easeFactor: 2.5,
          interval: 0,
          repetitions: 0,
          wrongCount: 0,
          reviewCount: 0,
          nextReviewAt: now - i * 10,
          lastReviewedAt: null,
          createdAt: now - i * 10
        });
      }
      await reloadData();
      triggerHaptic('success');
      close();
      showToast(`✨ AI 已生成 ${cards.length} 张记忆闪卡并存入「${deck}」！`);
      renderCurrentView();
    } catch (err) {
      showToast(err.message || 'AI 拆卡失败');
      runBtn.disabled = false;
      runBtn.textContent = '✨ 一键生成并入库';
    }
  });
}

/* ==================== 自定义卡组管理弹窗（增删卡组） ==================== */
function openDeckManagerModal(ctx) {
  const { state, showToast, hydrateStaticIcons, renderCurrentView } = ctx;
  const overlay = document.getElementById('overlayRoot');
  const decks = state.settings.cardDecks || [];

  overlay.innerHTML = `
    <div class="modal-backdrop" id="fcDeckMgrBackdrop">
      <div class="modal-sheet" style="max-width:460px;">
        <div class="modal-header">
          <h2 class="modal-title">考研卡组管理</h2>
          <button class="btn-icon" id="fcDeckMgrClose"><span class="icon-slot" data-icon="close"></span></button>
        </div>
        <div class="modal-body">
          <div class="selectable-chips" style="margin-bottom:14px;">
            ${decks
              .map(
                (d) => `
              <span class="subject-chip-item">
                <span>${esc(d)}</span>
                <button type="button" class="subject-del-btn" data-del-deck="${esc(d)}">×</button>
              </span>
            `
              )
              .join('')}
          </div>
          <div style="display:flex;gap:8px;">
            <input class="form-input" id="newDeckInput" placeholder="输入新卡组名（如：肖四大题、概率公式、英语翻译）" />
            <button class="btn btn-primary" id="addDeckBtn" style="white-space:nowrap;">添加</button>
          </div>
        </div>
      </div>
    </div>
  `;
  hydrateStaticIcons(overlay);

  const close = () => {
    overlay.innerHTML = '';
    renderCurrentView();
  };
  overlay.querySelector('#fcDeckMgrClose').addEventListener('click', close);
  overlay.querySelector('#fcDeckMgrBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'fcDeckMgrBackdrop') close();
  });

  overlay.querySelectorAll('[data-del-deck]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const d = btn.dataset.delDeck;
      if (state.settings.cardDecks.length <= 1) return showToast('至少保留 1 个卡组');
      state.settings.cardDecks = state.settings.cardDecks.filter((x) => x !== d);
      if (state.fcDeck === d) state.fcDeck = 'all';
      await db.saveSettings(state.settings);
      showToast(`已删除卡组：${d}`);
      openDeckManagerModal(ctx);
    });
  });

  const addDeck = async () => {
    const val = overlay.querySelector('#newDeckInput').value.trim();
    if (!val) return;
    if (state.settings.cardDecks.includes(val)) return showToast('该卡组已存在');
    state.settings.cardDecks.push(val);
    await db.saveSettings(state.settings);
    showToast(`已添加卡组：${val}`);
    openDeckManagerModal(ctx);
  };
  overlay.querySelector('#addDeckBtn').addEventListener('click', addDeck);
  overlay.querySelector('#newDeckInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addDeck();
  });
}
