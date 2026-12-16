// 考研拾错 · 艾宾浩斯间隔重复 + 考研真题加权智能推送算法
const DAY_MS = 24 * 60 * 60 * 1000;

export function getDateKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function endOfToday() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

export function getDaysUntilExam(examDateStr) {
  if (!examDateStr) return 0;
  const target = new Date(examDateStr + 'T08:30:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.ceil((target.getTime() - today.getTime()) / DAY_MS);
  return Math.max(0, diff);
}

function getStrategyMultiplier(strategy = 'balanced') {
  if (strategy === 'intensive') return 0.65; // 冲刺加密
  if (strategy === 'relaxed') return 1.25;
  return 1.0;
}

export function calculateNextSchedule(mistake, rating, strategy = 'balanced') {
  const now = Date.now();
  const mult = getStrategyMultiplier(strategy);
  let ef = mistake.easeFactor || 2.5;
  let reps = mistake.repetitions || 0;
  let interval = mistake.interval || 0;
  let wrongCount = mistake.wrongCount || 0;
  let status = mistake.status || 'new';

  if (rating === 'again') {
    reps = 0;
    interval = 0;
    ef = Math.max(1.3, ef - 0.25);
    wrongCount += 1;
    status = 'learning';
    return {
      easeFactor: Number(ef.toFixed(2)),
      repetitions: reps,
      interval: 0,
      wrongCount,
      status,
      nextReviewAt: now + 10 * 60 * 1000,
      label: '本轮重刷'
    };
  }

  if (rating === 'hard') {
    reps = Math.max(1, reps);
    interval = interval <= 1 ? 1 : Math.max(1, Math.round(interval * 0.78 * mult));
    ef = Math.max(1.3, ef - 0.12);
    status = 'learning';
  } else if (rating === 'good') {
    reps += 1;
    if (reps === 1) interval = 1;
    else if (reps === 2) interval = 3;
    else if (reps === 3) interval = 7;
    else interval = Math.round(interval * ef * mult);
    interval = Math.max(1, interval);
    ef = Math.min(3.0, ef + 0.05);
    status = reps >= 4 && interval >= 14 ? 'mastered' : 'learning';
  } else if (rating === 'easy') {
    reps += 2;
    if (interval === 0) interval = 4;
    else interval = Math.max(4, Math.round(interval * ef * 1.35 * mult));
    ef = Math.min(3.2, ef + 0.15);
    status = reps >= 3 || interval >= 12 ? 'mastered' : 'learning';
  }

  const nextReviewAt = now + interval * DAY_MS;
  return {
    easeFactor: Number(ef.toFixed(2)),
    repetitions: reps,
    interval,
    wrongCount,
    status,
    nextReviewAt,
    label: formatIntervalDays(interval)
  };
}

export function formatIntervalDays(days) {
  if (days <= 0) return '今天内';
  if (days === 1) return '1天后';
  if (days < 30) return `${days}天后`;
  const months = Math.round(days / 30);
  return `${months}个月后`;
}

/**
 * 考研紧迫分：真题权重 + 逾期天数 + 历史错次 + 难度
 */
export function computeUrgencyScore(mistake, now = Date.now()) {
  let score = 0;
  const overdueDays = (now - (mistake.nextReviewAt || 0)) / DAY_MS;

  if (overdueDays >= 0) {
    score += 100 + Math.min(overdueDays * 12, 80);
  } else {
    score += Math.max(-60, overdueDays * 8);
  }

  // 历年真题额外高权重！
  if ((mistake.source || '').includes('真题')) score += 22;
  score += (mistake.wrongCount || 0) * 15;
  score += ((mistake.difficulty || 3) - 2) * 8;
  if (mistake.status === 'new') score += 24;
  if (mistake.starred) score += 12;
  if (mistake.status === 'mastered') score -= 48;

  return score;
}

/**
 * 考研 6 大情境推送引擎
 * mode: 'smart' | 'realExam' | 'weak' | 'timed' | 'starred' | 'random'
 */
export function buildReviewQueue(mistakes, { mode = 'smart', subject = 'all', limit = 15 } = {}) {
  const now = Date.now();
  const todayEnd = endOfToday();
  let pool = [...mistakes];

  if (subject && subject !== 'all') {
    pool = pool.filter((m) => m.subject === subject);
  }

  if (mode === 'smart') {
    const due = pool
      .filter((m) => (m.nextReviewAt || 0) <= todayEnd && m.status !== 'mastered')
      .map((m) => ({ m, score: computeUrgencyScore(m, now) }))
      .sort((a, b) => b.score - a.score)
      .map((x) => x.m);

    if (due.length >= limit) return due.slice(0, limit);

    const dueMastered = pool
      .filter((m) => (m.nextReviewAt || 0) <= todayEnd && m.status === 'mastered')
      .sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));

    return [...due, ...dueMastered].slice(0, limit);
  }

  if (mode === 'realExam') {
    // 专刷历年真题错题
    return pool
      .filter((m) => (m.source || '').includes('真题'))
      .sort((a, b) => computeUrgencyScore(b, now) - computeUrgencyScore(a, now))
      .slice(0, limit);
  }

  if (mode === 'weak') {
    return pool
      .filter((m) => m.status !== 'mastered')
      .sort((a, b) => {
        const diff = (b.wrongCount || 0) - (a.wrongCount || 0);
        if (diff !== 0) return diff;
        return (a.easeFactor || 2.5) - (b.easeFactor || 2.5);
      })
      .slice(0, limit);
  }

  if (mode === 'timed') {
    // 限时模考抽题：优先未掌握 + 真题，洗牌打乱顺序模拟考场
    const candidates = pool
      .sort((a, b) => computeUrgencyScore(b, now) - computeUrgencyScore(a, now))
      .slice(0, Math.min(pool.length, Math.max(limit, 10)));
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    return candidates.slice(0, Math.min(limit, 10));
  }

  if (mode === 'starred') {
    return pool
      .filter((m) => m.starred)
      .sort((a, b) => computeUrgencyScore(b, now) - computeUrgencyScore(a, now))
      .slice(0, limit);
  }

  if (mode === 'random') {
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, limit);
  }

  return pool.slice(0, limit);
}

export function getDueCount(mistakes) {
  const todayEnd = endOfToday();
  return mistakes.filter((m) => (m.nextReviewAt || 0) <= todayEnd).length;
}

export function calculateStreak(reviews) {
  if (!reviews || reviews.length === 0) return 0;
  const dateSet = new Set(reviews.map((r) => r.dateKey));
  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);

  if (!dateSet.has(getDateKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (dateSet.has(getDateKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function getLast7DaysStats(reviews) {
  const days = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = getDateKey(d.getTime());
    const dayReviews = reviews.filter((r) => r.dateKey === key);
    const passed = dayReviews.filter((r) => r.rating === 'good' || r.rating === 'easy').length;
    days.push({
      key,
      label: i === 0 ? '今天' : `${d.getMonth() + 1}/${d.getDate()}`,
      total: dayReviews.length,
      passed
    });
  }
  return days;
}

export function formatRelativeDue(nextReviewAt, status) {
  if (status === 'mastered' && nextReviewAt > endOfToday()) {
    const days = Math.ceil((nextReviewAt - Date.now()) / DAY_MS);
    return `已斩题 · ${days}天后保鲜`;
  }
  const now = Date.now();
  const diff = nextReviewAt - now;
  if (diff <= 0) {
    const overdueDays = Math.floor(-diff / DAY_MS);
    if (overdueDays === 0) return '今日待重刷';
    return `已逾期 ${overdueDays} 天`;
  }
  if (nextReviewAt <= endOfToday()) return '今日待重刷';
  const days = Math.ceil(diff / DAY_MS);
  return `${days} 天后复习`;
}
