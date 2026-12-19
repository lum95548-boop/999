// 奶蛙考研 · 内置 12 张高频考研记忆闪卡 + {{挖空}} 渲染工具

export function createSampleFlashcards() {
  const now = Date.now();
  const make = (id, deck, front, back, tip = '', starred = false, offsetMs = 0) => ({
    id,
    deck,
    front,
    back,
    tip,
    image: '',
    starred,
    status: 'new',
    easeFactor: 2.5,
    interval: 0,
    repetitions: 0,
    wrongCount: 0,
    reviewCount: 0,
    nextReviewAt: now - offsetMs,
    lastReviewedAt: null,
    createdAt: now - offsetMs,
    isSample: true
  });

  return [
    make(
      'fc_math_1',
      '高数/线代公式',
      '写出 x→0 时常见 4 个麦克劳林展开到 x³ 项：\ne^x、sin x、ln(1+x)、tan x',
      '• e^x = 1 + x + {{x²/2}} + {{x³/6}} + o(x³)\n• sin x = x - {{x³/6}} + o(x³)\n• ln(1+x) = x - {{x²/2}} + {{x³/3}} + o(x³)\n• tan x = x + {{x³/3}} + o(x³)',
      '口诀：sin 减六分，tan 加三分，ln 交错无阶乘！',
      true,
      60000
    ),
    make(
      'fc_math_2',
      '高数/线代公式',
      '常见重要等价无穷小（x→0）：\n1 - cos x、tan x - sin x、arcsin x - x 分别等价于什么？',
      '• 1 - cos x ~ {{(1/2)x²}}\n• tan x - sin x ~ {{(1/2)x³}}\n• arcsin x - x ~ {{(1/6)x³}}\n• x - sin x ~ {{(1/6)x³}}',
      '注意：tan x - sin x = tan x(1 - cos x) ~ x · (1/2)x² = (1/2)x³',
      true,
      55000
    ),
    make(
      'fc_math_3',
      '高数/线代公式',
      'n 阶矩阵 A 可逆的 6 个核心充要条件是什么？',
      '① |A| {{≠ 0}}；\n② r(A) = {{n}}（满秩）；\n③ Ax = 0 {{只有零解}}；\n④ A 的列（行）向量组{{线性无关}}；\n⑤ {{0}} 不是 A 的特征值；\n⑥ A 可表示为若干{{初等矩阵}}的乘积。',
      '做线代选择题看到“可逆”，立刻条件反射这 6 条！',
      false,
      50000
    ),
    make(
      'fc_math_4',
      '高数/线代公式',
      '实对称矩阵 A 必然具备哪 3 条黄金性质？',
      '① 特征值全为{{实数}}；\n② 不同特征值对应的特征向量必然{{正交}}；\n③ 一定可{{正交相似对角化}}（存在正交阵 Q 使 Q^T A Q = Λ）。',
      '实对称矩阵 k 重特征值必有 k 个线性无关特征向量，绝不用担心不能对角化！',
      false,
      45000
    ),
    make(
      'fc_pol_1',
      '政治核心考点',
      '【马原】实践在认识中的决定作用体现在哪 4 个方面？',
      '① 实践是认识的{{来源}}；\n② 实践是认识发展的{{动力}}；\n③ 实践是认识的{{目的}}；\n④ 实践是检验认识真理性的{{唯一标准}}。',
      '四字口诀：来、动、目、标！',
      true,
      40000
    ),
    make(
      'fc_pol_2',
      '政治核心考点',
      '【马原】矛盾的普遍性与特殊性的辩证关系（方法论意义）？',
      '• 普遍性寓于{{特殊性}}之中，并通过特殊性表现出来；\n• 特殊性离不开{{普遍性}}；\n• 方法论：把马克思主义基本原理同中国具体实际相结合（{{具体问题具体分析}}）。',
      '选择题常考“共性寓于个性之中”，千万别选反了！',
      false,
      35000
    ),
    make(
      'fc_pol_3',
      '政治核心考点',
      '【史纲】土地革命时期重要会议速记：\n八七会议、古田会议、遵义会议各自确立了什么？',
      '• 八七会议（1927）：确立{{土地革命和武装起义}}方针，“政权是由枪杆子中取得的”；\n• 古田会议（1929）：确立{{思想建党、政治建军}}原则；\n• 遵义会议（1935）：挽救了党、红军和革命，成为{{生死攸关的转折点}}。',
      '记忆锚点：八七枪杆子 → 古田建军魂 → 遵义转折点。',
      true,
      30000
    ),
    make(
      'fc_eng_1',
      '英语作文/句型',
      '【大作文首段】描述图表/柱状图显著上升趋势的高分万能句型？',
      'As is vividly illustrated in the chart, there has been a {{dramatic surge}} in [主题] from [数据1] in [年份1] to [数据2] in [年份2], which {{mirrors a noteworthy trend}} in contemporary society.',
      '替换词：dramatic surge / remarkable rise / steady climb',
      true,
      25000
    ),
    make(
      'fc_eng_2',
      '英语作文/句型',
      '【大作文原因段】引出“多方面原因导致该现象”的万能过渡句？',
      'A multitude of factors {{account for}} this phenomenon, among which the following two are {{most prominent}}. First and foremost, ...',
      'account for = contribute to = give rise to（不要总写 because of）',
      false,
      20000
    ),
    make(
      'fc_eng_3',
      '英语作文/句型',
      '【真题熟词僻义】快速说出考研高频熟词的僻义：\naddress / harbor / novel / subject to',
      '• address：v. {{处理、解决；向…发表演说}}\n• harbor：v. {{心怀、抱有（想法/怨恨）}}\n• novel：adj. {{新颖的、新奇的}}\n• subject to：{{易遭受…的；取决于…的}}',
      '英语一/二阅读选项里极高频的同义替换词！',
      true,
      15000
    ),
    make(
      'fc_408_1',
      '408 / 专业课',
      '【数据结构】哪些内部排序是“不稳定”的？哪些最坏时间复杂度是 O(n log n)？',
      '• 不稳定排序（4个）：{{快选希堆}}（快速、简单选择、希尔、堆排序）；\n• 最坏仍为 O(n log n)：{{归并排序、堆排序}}（快排最坏退化为 O(n²)）。',
      '经典口诀：情绪不稳定，快些选一堆好友（快、希、选、堆）！',
      true,
      10000
    ),
    make(
      'fc_408_2',
      '408 / 专业课',
      '【计网】TCP 三次握手与四次挥手各自处于哪些关键状态？为什么挥手要等 2MSL？',
      '• 握手：SYN_SENT → SYN_RCVD → {{ESTABLISHED}}；\n• 挥手等待 2MSL（TIME_WAIT）原因：\n  ① 保证最后一个 {{ACK}} 能可靠到达服务端（若丢失可重传）；\n  ② 让本连接持续时间内产生的所有旧报文段从网络中{{彻底消失}}。',
      '408 简答与选择题高频必考原话！',
      false,
      5000
    )
  ];
}

function escHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 将文本中的 {{关键词}} 渲染为挖空遮罩（revealed=false）或高亮显色（revealed=true）
 */
export function renderClozeText(text = '', revealed = true) {
  const escaped = escHtml(text);
  return escaped.replace(/\{\{([^}]+)\}\}/g, (_, inner) => {
    if (revealed) {
      return `<span class="cloze-revealed">${inner}</span>`;
    }
    return `<span class="cloze-blank" title="点击翻面查看">••••</span>`;
  });
}

/**
 * 批量文本解析：每行支持 `正面 :: 背面` 或 `正面：背面`（空行忽略）
 */
export function parseBatchFlashcardsText(rawText = '') {
  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const results = [];
  for (const line of lines) {
    let parts = line.split('::');
    if (parts.length < 2) {
      parts = line.split('｜');
    }
    if (parts.length < 2) {
      const idx = line.indexOf('：');
      if (idx > 0) parts = [line.slice(0, idx), line.slice(idx + 1)];
    }
    if (parts.length >= 2) {
      const front = parts[0].trim();
      const back = parts.slice(1).join('::').trim();
      if (front && back) results.push({ front, back, tip: '' });
    }
  }
  return results;
}
