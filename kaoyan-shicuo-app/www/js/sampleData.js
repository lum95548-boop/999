// 考研拾错 · 内置 5 道高还原度考研真题风格示例错题
const DAY_MS = 24 * 60 * 60 * 1000;

function renderKaoyanPaperCard({ badge, sourceTag, title, lines, accent = '#4F46E5', note = '' }) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 580;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FCFBF8';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 纸张细横线
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let y = 84; y < canvas.height - 40; y += 44) {
    ctx.beginPath();
    ctx.moveTo(48, y);
    ctx.lineTo(canvas.width - 48, y);
    ctx.stroke();
  }

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, canvas.width, 8);

  // 学科角标
  ctx.fillStyle = accent + '1A';
  roundRect(ctx, 48, 34, 176, 38, 19);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.font = '600 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(badge, 66, 60);

  // 题源标签
  ctx.fillStyle = '#0F172A12';
  roundRect(ctx, 238, 34, 168, 38, 19);
  ctx.fill();
  ctx.fillStyle = '#475569';
  ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(sourceTag, 256, 59);

  // 题目标题
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 27px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(title, 48, 122);

  // 题目正文
  ctx.fillStyle = '#1E293B';
  ctx.font = '400 23px "PingFang SC", "Microsoft YaHei", sans-serif';
  let y = 176;
  for (const line of lines) {
    ctx.fillText(line, 48, y);
    y += 45;
  }

  if (note) {
    ctx.fillStyle = '#E11D48';
    ctx.font = 'italic 500 19px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(note, 48, canvas.height - 42);
  }

  return canvas.toDataURL('image/jpeg', 0.88);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createSampleMistakes() {
  const now = Date.now();
  return [
    {
      id: 'ky_math_1',
      subject: '高等数学',
      source: '历年真题',
      chapter: '泰勒展开与未定式极限',
      title: '0/0 型高阶无穷小极限求参数 a, b',
      hint: '把 e^x 和 ln(1+x) 按麦克劳林展开到 x³ 项，分子按同幂次合并后令低阶系数为 0！',
      questionText: '已知 lim(x→0) [e^x - (1 + ax + bx²)] / x³ = 1/6，求常数 a, b 的值，并判断能否直接用洛必达简化。',
      questionImage: renderKaoyanPaperCard({
        badge: '考研数学 · 高数',
        sourceTag: '历年真题改编',
        title: '【高数必考】泰勒展开确定无穷小待定系数',
        lines: [
          '已知极限：',
          '    lim (x → 0)  [ e^x - (1 + ax + bx²) ] / x³  =  1/6',
          '',
          '(1) 求常数 a, b 的值；',
          '(2) 若将分子改为 ln(1+x) - ax - bx²，分母为 x³，',
          '    极限存在时 a, b 应满足什么条件？'
        ],
        accent: '#4F46E5',
        note: '⚠ 上次做错原因：只展开到 x² 项导致漏掉 x³ 系数！'
      }),
      answerText:
        '解：将 e^x 麦克劳林展开到 x³ 项：\ne^x = 1 + x + x²/2 + x³/6 + o(x³)。\n分子 = (1-a)x + (1/2 - b)x² + (1/6)x³ + o(x³)。\n要使除以 x³ 的极限为 1/6，必须有：\n  1 - a = 0 ⇒ a = 1；\n  1/2 - b = 0 ⇒ b = 1/2。\n第(2)问同理：ln(1+x) = x - x²/2 + x³/3 + o(x³)，故 a = 1, b = -1/2，极限为 1/3。',
      answerImage: '',
      errorTags: ['公式遗忘', '计算失误'],
      difficulty: 4,
      starred: true,
      status: 'learning',
      easeFactor: 2.2,
      interval: 1,
      repetitions: 1,
      wrongCount: 2,
      reviewCount: 2,
      nextReviewAt: now - 3 * 3600 * 1000,
      lastReviewedAt: now - DAY_MS,
      createdAt: now - 3 * DAY_MS,
      isSample: true
    },
    {
      id: 'ky_lin_1',
      subject: '线性代数',
      source: '1000题/880题',
      chapter: '特征值与相似对角化',
      title: '实对称矩阵秩为 1 时的特征值速算',
      hint: 'r(A) = 1 的 n 阶矩阵必有 n-1 个 0 特征值，唯一非零特征值等于矩阵的迹 tr(A)！',
      questionText: '设 α = (1, 2, -1)^T，矩阵 A = α α^T，求 A 的全部特征值及 A + 2E 是否正定。',
      questionImage: renderKaoyanPaperCard({
        badge: '考研数学 · 线代',
        sourceTag: '880题 核心',
        title: '【线代秒杀】秩 1 实对称矩阵的特征值与正定性',
        lines: [
          '设列向量 α = (1, 2, -1)^T，构造三阶矩阵 A = α α^T。',
          '',
          '(1) 求矩阵 A 的全部特征值；',
          '(2) 判断矩阵 B = A + 2E 是否为正定矩阵，并说明理由；',
          '(3) 求行列式 |A + 2E| 的值。'
        ],
        accent: '#0EA5E9',
        note: '⚠ 别傻傻展开算 |λE - A|！直接用 tr(A) = α^T α 秒杀！'
      }),
      answerText:
        '解：(1) A = α α^T 是实对称矩阵且 r(A) = 1，故特征值为：\n  λ₁ = tr(A) = α^T α = 1² + 2² + (-1)² = 6，λ₂ = λ₃ = 0。\n(2) B = A + 2E 仍为实对称矩阵，其特征值为 6+2=8, 2, 2，全部大于 0，故 B 正定。\n(3) |A + 2E| = 8 × 2 × 2 = 32。',
      answerImage: '',
      errorTags: ['思路卡壳', '时间不够'],
      difficulty: 3,
      starred: true,
      status: 'new',
      easeFactor: 2.5,
      interval: 0,
      repetitions: 0,
      wrongCount: 1,
      reviewCount: 0,
      nextReviewAt: now - 1000,
      lastReviewedAt: null,
      createdAt: now - DAY_MS,
      isSample: true
    },
    {
      id: 'ky_eng_1',
      subject: '考研英语',
      source: '历年真题',
      chapter: '阅读理解 · 细节题干扰项',
      title: '英语一阅读“偷换主体/过度推断”高频陷阱',
      hint: '回文定位时注意转折词 however 后的真正主语，警惕选项把“局部趋势”偷换成“全部否定”！',
      questionText: 'In Paragraph 2, the author implies that the new policy is controversial mainly because ____.',
      questionImage: renderKaoyanPaperCard({
        badge: '考研英语一',
        sourceTag: '历年真题精读',
        title: '【阅读精析】长难句定位与干扰项排除',
        lines: [
          '原文：While the initiative was widely praised for lowering',
          'short-term costs, critics argue that it overlooks long-term',
          'maintenance burdens placed on local schools.',
          '',
          '问：Critics are concerned about the initiative because it ____.',
          'A. fails to cut short-term costs   B. ignores future upkeep',
          'C. lacks support from parents      D. delays school reforms'
        ],
        accent: '#10B981',
        note: '⚠ 错选了 A：没看清 while 引导让步状语从句，critics 反对的是后半句！'
      }),
      answerText:
        '正确答案：B (ignores future upkeep)。\n解析：\n1. while 引导让步（尽管短期降本受到称赞），真正考点在主句 critics argue that...\n2. overlooks = ignores，long-term maintenance = future upkeep，完美同义替换。\n3. A 项与 while 从句事实相反；C、D 属于无中生有。',
      answerImage: '',
      errorTags: ['长难句误读', '干扰项诱惑'],
      difficulty: 3,
      starred: false,
      status: 'learning',
      easeFactor: 2.1,
      interval: 1,
      repetitions: 1,
      wrongCount: 2,
      reviewCount: 2,
      nextReviewAt: now - DAY_MS,
      lastReviewedAt: now - 2 * DAY_MS,
      createdAt: now - 4 * DAY_MS,
      isSample: true
    },
    {
      id: 'ky_pol_1',
      subject: '考研政治',
      source: '肖1000/肖八/肖四',
      chapter: '马原 · 唯物辩证法',
      title: '多选题：辩证否定观 vs 形而上学否定观',
      hint: '记住辩证否定三要素：“自我否定、发展联系的环节、扬弃（既克服又保留）”，凡是说“全盘抛弃”的一律错！',
      questionText: '（多选）下列关于辩证否定观的说法中，正确的有（  ）',
      questionImage: renderKaoyanPaperCard({
        badge: '考研政治 · 马原',
        sourceTag: '肖1000 易错多选',
        title: '【政治多选】辩证否定观的核心内涵辨析',
        lines: [
          '（多选）下列关于辩证否定观的理解，正确的有：',
          'A. 否定是事物的自我否定，是事物内部矛盾运动的结果',
          'B. 否定是新旧事物联系的环节和事物发展的环节',
          'C. 辩证否定的实质是“扬弃”，即既克服又保留',
          'D. 辩证否定是外力作用下的彻底决裂与全盘抛弃'
        ],
        accent: '#F59E0B',
        note: '⚠ 多选题最怕少选或误选绝对化表述（D 属于形而上学否定观）！'
      }),
      answerText:
        '正确答案：A、B、C。\n解析：辩证否定观认为否定是事物自身的否定（A 对），是发展与联系的环节（B 对），实质是“扬弃”（C 对）。D 项“外力作用、全盘抛弃”属于形而上学否定观，错误。',
      answerImage: '',
      errorTags: ['概念混淆', '题干陷阱'],
      difficulty: 2,
      starred: false,
      status: 'mastered',
      easeFactor: 2.65,
      interval: 14,
      repetitions: 4,
      wrongCount: 1,
      reviewCount: 4,
      nextReviewAt: now + 10 * DAY_MS,
      lastReviewedAt: now - 4 * DAY_MS,
      createdAt: now - 12 * DAY_MS,
      isSample: true
    },
    {
      id: 'ky_408_1',
      subject: '408 / 专业课',
      source: '历年真题',
      chapter: '数据结构 · 树与查找',
      title: 'm 阶 B 树关键字个数与最小高度公式',
      hint: '非根内部结点关键字数范围：[⌈m/2⌉ - 1, m - 1]；千万别忘了根节点最少可以只有 1 个关键字！',
      questionText: '一棵 5 阶 B 树中共有 200 个关键字，求该 B 树的最大高度与最小高度（含根结点层）。',
      questionImage: renderKaoyanPaperCard({
        badge: '408 · 数据结构',
        sourceTag: '408 历年真题',
        title: '【408 高频】m 阶 B 树的高度上下界推导',
        lines: [
          '已知一棵 5 阶 B 树中总共包含 n = 200 个关键字：',
          '',
          '(1) 非根结点至少包含多少个关键字？至少有多少棵子树？',
          '(2) 求该 B 树的最小高度 h_min（按满树计算）；',
          '(3) 求该 B 树的最大高度 h_max（按最少分支计算）。'
        ],
        accent: '#8B5CF6',
        note: '⚠ 上次漏算了失败结点层（外部叶子层），导致 h_max 算错 1 层！'
      }),
      answerText:
        '解：m = 5 ⇒ ⌈m/2⌉ = 3。\n(1) 非根结点至少有 3-1 = 2 个关键字，至少有 3 棵子树。\n(2) 最小高度：每层满载，n ≤ m^h - 1 ⇒ 200 ≤ 5^h - 1 ⇒ 5^3=125 < 201 ≤ 625=5^4 ⇒ h_min = 4。\n(3) 最大高度：n + 1 ≥ 2 × (⌈m/2⌉)^(h-1) ⇒ 201 ≥ 2 × 3^(h-1) ⇒ 3^(h-1) ≤ 100.5 ⇒ 3^4=81 ≤ 100.5 < 243 ⇒ h-1 ≤ 4 ⇒ h_max = 5。',
      answerImage: '',
      errorTags: ['公式遗忘', '计算失误'],
      difficulty: 4,
      starred: true,
      status: 'learning',
      easeFactor: 2.0,
      interval: 1,
      repetitions: 1,
      wrongCount: 3,
      reviewCount: 3,
      nextReviewAt: now - 2 * 3600 * 1000,
      lastReviewedAt: now - DAY_MS,
      createdAt: now - 6 * DAY_MS,
      isSample: true
    }
  ];
}

export function createSampleReviews() {
  const now = Date.now();
  const makeLog = (daysAgo, mistakeId, rating) => {
    const ts = now - daysAgo * DAY_MS;
    const d = new Date(ts);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return {
      id: `ky_rev_${daysAgo}_${mistakeId}_${Math.random().toString(36).slice(2, 6)}`,
      mistakeId,
      rating,
      dateKey: key,
      timestamp: ts
    };
  };
  return [
    makeLog(4, 'ky_pol_1', 'good'),
    makeLog(3, 'ky_math_1', 'again'),
    makeLog(3, 'ky_408_1', 'again'),
    makeLog(2, 'ky_eng_1', 'hard'),
    makeLog(2, 'ky_pol_1', 'easy'),
    makeLog(1, 'ky_math_1', 'good'),
    makeLog(1, 'ky_408_1', 'hard')
  ];
}
