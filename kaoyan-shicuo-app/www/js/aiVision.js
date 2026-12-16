// 奶蛙考研 · AI 拍题生成标准解析引擎（直出高质量分步解析，零 JSON 解析失败风险）

export const AI_PRESETS = [
  {
    id: 'gemini',
    label: 'Google Gemini（gemini-2.5-flash 推荐）',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash'
  },
  {
    id: 'zhipu',
    label: '智谱 AI（glm-4v-flash 国内免费）',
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

export async function generateMistakeExplanation({
  imageDataUrl,
  baseUrl,
  apiKey,
  model
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('请先在「我的 → AI 解析设置」中填入你的 API Key');
  }
  if (!imageDataUrl) {
    throw new Error('请先拍照或上传一张错题图片');
  }

  const endpoint = `${(baseUrl || '').replace(/\/+$/, '')}/chat/completions`;
  const prompt = `你是一位资深考研辅导名师。请仔细查看图片中的这道考研题目，直接输出清晰、严谨、易读的【标准解析】，要求如下：
1. 先用 1~2 句话点出本题核心考点与破题关键；
2. 给出清晰分步骤的推导或选项排除过程，并明确写出最终答案；
3. 最后附 1 句“考研避坑提醒”（常见易错点）。
4. 排版要求：不要使用 Markdown 星号或原始 LaTeX 反斜杠代码（如 \\frac、\\int），请直接用清晰易读的纯文本与标准数学符号（如 ∫、∑、√、²、³、≤、≥、≠、→、∞、π、α、β）排版，方便手机直接阅读。`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`
    },
    body: JSON.stringify({
      model: model || 'gemini-2.5-flash',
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
    throw new Error(`接口请求失败 (${resp.status})：${errText.slice(0, 120) || '请检查 API Key、网络或模型名'}`);
  }

  const data = await resp.json();
  const content = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!content) {
    throw new Error('AI 未返回解析内容，请重试');
  }
  return content;
}
