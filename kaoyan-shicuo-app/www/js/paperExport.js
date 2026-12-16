// 一键生成 A4 空白考研错题重刷卷（支持直接打印 / 另存 PDF / 安卓原生一键分享）
import { isNativeApp, nativeShareTextFile } from './nativeBridge.js';

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function openPrintablePaperModal(mistakes, title = '奶蛙考研 · 专项重刷卷') {
  if (!mistakes || mistakes.length === 0) return;

  const today = new Date();
  const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const html = buildPaperHtml(mistakes, title, dateStr);

  // 在安卓原生 App 中直接调起系统分享（可一键发微信/发电脑打开打印）
  if (isNativeApp()) {
    const shared = await nativeShareTextFile(`奶蛙考研重刷卷_${dateStr}.html`, html, title);
    if (shared) return;
  }

  const win = window.open('', '_blank');
  if (!win) {
    renderInlinePrintPreview(mistakes, title, dateStr);
    return;
  }

  win.document.write(html);
  win.document.close();
}

function buildPaperHtml(mistakes, title, dateStr) {
  const questionBlocks = mistakes
    .map(
      (m, idx) => `
      <div class="q-item">
        <div class="q-head">
          <span class="q-num">第 ${idx + 1} 题</span>
          <span class="q-meta">${esc(m.subject)} · ${esc(m.source || '自录错题')} ${m.chapter ? '· ' + esc(m.chapter) : ''} · 难度 ${'★'.repeat(m.difficulty || 3)}</span>
        </div>
        ${m.title ? `<div class="q-title">${esc(m.title)}</div>` : ''}
        ${m.questionImage ? `<img class="q-img" src="${m.questionImage}" alt="题目图" />` : ''}
        ${m.questionText ? `<div class="q-text">${esc(m.questionText)}</div>` : ''}
        <div class="answer-blank">答：</div>
      </div>
    `
    )
    .join('');

  const answerBlocks = mistakes
    .map(
      (m, idx) => `
      <div class="a-item">
        <div class="a-head">第 ${idx + 1} 题解析（${esc(m.subject)} · ${esc(m.title || '')}）</div>
        ${m.hint ? `<div class="a-hint">核心思路：${esc(m.hint)}</div>` : ''}
        ${m.answerImage ? `<img class="q-img" src="${m.answerImage}" alt="解析图" />` : ''}
        <div class="a-text">${esc(m.answerText || '（暂未录入文字解析）')}</div>
      </div>
    `
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${esc(title)} - ${dateStr}</title>
  <style>
    body { font-family: "PingFang SC", "Microsoft YaHei", sans-serif; color: #111827; margin: 0; padding: 24px; background: #F3F4F6; }
    .toolbar { max-width: 800px; margin: 0 auto 16px; display: flex; justify-content: space-between; align-items: center; }
    .btn { padding: 9px 18px; border-radius: 8px; border: none; background: #EA8C00; color: #fff; font-weight: 600; cursor: pointer; font-size: 14px; }
    .paper { max-width: 800px; margin: 0 auto; background: #fff; padding: 36px 42px; box-shadow: 0 4px 18px rgba(0,0,0,0.08); }
    .paper-header { text-align: center; border-bottom: 2px solid #111827; padding-bottom: 14px; margin-bottom: 24px; }
    .paper-header h1 { margin: 0 0 6px; font-size: 22px; }
    .paper-sub { font-size: 13px; color: #4B5563; }
    .q-item { margin-bottom: 24px; page-break-inside: avoid; }
    .q-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; font-size: 13px; color: #4B5563; }
    .q-num { font-weight: 700; color: #111827; font-size: 15px; }
    .q-title { font-weight: 700; margin-bottom: 8px; font-size: 15px; }
    .q-img { max-width: 100%; max-height: 320px; object-fit: contain; border: 1px solid #E5E7EB; border-radius: 6px; margin-bottom: 8px; }
    .q-text { white-space: pre-wrap; font-size: 14px; line-height: 1.6; margin-bottom: 8px; }
    .answer-blank { height: 110px; border: 1px dashed #CBD5E1; border-radius: 6px; padding: 8px 12px; color: #9CA3AF; font-size: 13px; }
    .page-break { page-break-before: always; margin-top: 32px; border-top: 2px solid #111827; padding-top: 18px; }
    .a-item { margin-bottom: 18px; page-break-inside: avoid; }
    .a-head { font-weight: 700; font-size: 14px; margin-bottom: 4px; }
    .a-hint { font-size: 13px; color: #4338CA; background: #EEF2FF; padding: 6px 10px; border-radius: 6px; margin-bottom: 6px; }
    .a-text { white-space: pre-wrap; font-size: 13px; line-height: 1.65; color: #374151; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .paper { box-shadow: none; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span style="font-size:13px;color:#4B5563;">共 ${mistakes.length} 题 · 点击右侧按钮即可打印或“另存为 PDF”</span>
    <button class="btn" onclick="window.print()">打印 / 另存为 PDF</button>
  </div>
  <div class="paper">
    <div class="paper-header">
      <h1>${esc(title)}</h1>
      <div class="paper-sub">生成日期：${dateStr} &nbsp;|&nbsp; 共 ${mistakes.length} 题 &nbsp;|&nbsp; 建议限时：${mistakes.length * 4} 分钟</div>
    </div>
    ${questionBlocks}
    <div class="page-break">
      <h2 style="text-align:center;font-size:18px;margin-bottom:16px;">参考答案与核心思路解析</h2>
      ${answerBlocks}
    </div>
  </div>
</body>
</html>`;
}

function renderInlinePrintPreview(mistakes, title, dateStr) {
  const modal = document.createElement('div');
  modal.className = 'review-fullscreen';
  modal.style.zIndex = '95';
  modal.innerHTML = `
    <header class="review-topbar">
      <button class="btn btn-secondary" id="closePrintBtn">返回</button>
      <strong style="flex:1;text-align:center;">${esc(title)}（${mistakes.length} 题）</strong>
      <button class="btn btn-primary" id="doPrintBtn">打印 / 存 PDF</button>
    </header>
    <iframe id="paperFrame" style="flex:1;border:none;background:#F3F4F6;"></iframe>
  `;
  document.body.appendChild(modal);
  const iframe = modal.querySelector('#paperFrame');
  iframe.srcdoc = buildPaperHtml(mistakes, title, dateStr);
  modal.querySelector('#closePrintBtn').addEventListener('click', () => modal.remove());
  modal.querySelector('#doPrintBtn').addEventListener('click', () => {
    iframe.contentWindow?.print();
  });
}
