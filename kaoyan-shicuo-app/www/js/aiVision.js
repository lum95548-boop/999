// 奶蛙考研 · AI 拍照识题引擎（兼容 OpenAI / 智谱 GLM-4V / 通义千问 Qwen-VL / 硅基流动等所有多模态接口）

export const AI_PRESETS = [
  {
    id: 'zhipu',
    label: '智谱 AI（glm-4v-flash 免费多模态）',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4v-flash'
  },
  {
    id: 'qwen',
    label: '通义千问（qwen-vl-max）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-vl-max'
  },
  {
    id: 'siliconflow',
    label: '硅基流动（Qwen2.5-VL-72B）',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct'
  },
  {
    id: 'openai',
    label: 'OpenAI（gpt-4o-mini）',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini'
  }
];

export async function analyzeMistakeImage({
  imageDataUrl,
  baseUrl,
  apiKey,
  model,
  subjects = [],
  errorTags = []
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('请先在「我的 → AI 拍题识图」中填入你的 API Key');
  }
  if (!imageDataUrl) {
    throw new Error('请先拍照或上传一张错题图片');
  }

  const endpoint = `${(baseUrl || '').replace(/\/+$/, '')}/chat/completions`;
  const prompt = `你是一位资深考研辅导名师。请仔细识别图片中的考研错题，并严格只返回一段合法 JSON（不要附加任何多余解释文字），格式如下：
{
  "title": "10~20字概括本题核心考点",
  "subject": "从以下科目中选最匹配的一个：${subjects.join('、')}",
  "questionText": "清晰完整地 OCR 提取图片中的题干文字（数学公式用易读纯文本如 x^2, ln(1+x) 表示）",
  "hint": "一句话核心思路提示或秒杀口诀（用于重刷卡壳时点醒自己，不要直接给最终答案）",
  "answerText": "清晰分步骤的标准解题过程与易错避坑点",
  "errorTags": ["从以下标签中选1~2个最可能的错因：${errorTags.join('、')}"]
}`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`
    },
    body: JSON.stringify({
      model: model || 'glm-4v-flash',
      temperature: 0.2,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: imageDataUrl } }
          ]
        }
      ]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`接口请求失败 (${resp.status})：${errText.slice(0, 120) || '请检查 API Key 与模型名'}`);
  }

  const data = await resp.json();
  const raw = data?.choices?.[0]?.message?.content || '';
  return parseJsonLoose(raw);
}

function parseJsonLoose(text) {
  const cleaned = String(text)
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error('AI 返回内容未能解析为结构化题目，请重试');
  }
  const obj = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  return {
    title: typeof obj.title === 'string' ? obj.title.trim() : '',
    subject: typeof obj.subject === 'string' ? obj.subject.trim() : '',
    questionText: typeof obj.questionText === 'string' ? obj.questionText.trim() : '',
    hint: typeof obj.hint === 'string' ? obj.hint.trim() : '',
    answerText: typeof obj.answerText === 'string' ? obj.answerText.trim() : '',
    errorTags: Array.isArray(obj.errorTags) ? obj.errorTags.filter((x) => typeof x === 'string') : []
  };
}
