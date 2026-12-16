// 奶蛙考研 · Apple Pencil 专业级草稿纸演算板（支持压感笔触、防手掌误触、多步撤销、纸张切换）
export class ScratchpadController {
  constructor(canvas, onStateChange = () => {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.onStateChange = onStateChange;

    this.color = '#1C1917';
    this.baseWidth = 2.4;
    this.isEraser = false;
    this.pencilOnly = false; // 开启后仅响应 Apple Pencil / 手写笔，彻底防手掌误触
    this.isDrawing = false;
    this.lastPt = null;
    this.history = [];
    this.maxHistory = 15;
    this._bindEvents();
  }

  resize() {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);

    let prev = null;
    if (this.canvas.width > 0 && this.canvas.height > 0) {
      prev = document.createElement('canvas');
      prev.width = this.canvas.width;
      prev.height = this.canvas.height;
      prev.getContext('2d').drawImage(this.canvas, 0, 0);
    }

    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';

    if (prev) {
      this.ctx.drawImage(prev, 0, 0, w, h);
    }
  }

  _pushHistory() {
    if (this.canvas.width === 0 || this.canvas.height === 0) return;
    const snap = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    this.history.push(snap);
    if (this.history.length > this.maxHistory) this.history.shift();
    this.onStateChange();
  }

  _bindEvents() {
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        pressure: typeof e.pressure === 'number' && e.pressure > 0 ? e.pressure : 0.5
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.pencilOnly && e.pointerType !== 'pen') return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this._pushHistory();
      this.isDrawing = true;
      this.lastPt = getPos(e);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDrawing) return;
      if (this.pencilOnly && e.pointerType !== 'pen') return;
      e.preventDefault();

      // 利用 getCoalescedEvents 获取 Apple Pencil 高刷新率采样点，笔画更顺滑
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        const pt = getPos(ev);
        this._strokeSegment(this.lastPt, pt, ev.pointerType === 'pen');
        this.lastPt = pt;
      }
    });

    const end = () => {
      if (!this.isDrawing) return;
      this.isDrawing = false;
      this.lastPt = null;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  _strokeSegment(from, to, isPen) {
    this.ctx.save();
    if (this.isEraser) {
      this.ctx.globalCompositeOperation = 'destination-out';
      this.ctx.lineWidth = isPen ? 20 + to.pressure * 14 : 24;
    } else {
      this.ctx.globalCompositeOperation = 'source-over';
      this.ctx.strokeStyle = this.color;
      // 荧光高亮笔半透明加粗，普通笔支持 Apple Pencil 压感变化
      if (this.color.startsWith('rgba(')) {
        this.ctx.lineWidth = 14;
      } else {
        this.ctx.lineWidth = isPen ? Math.max(1.2, this.baseWidth * (0.55 + to.pressure * 1.15)) : this.baseWidth;
      }
    }
    this.ctx.beginPath();
    this.ctx.moveTo(from.x, from.y);
    this.ctx.lineTo(to.x, to.y);
    this.ctx.stroke();
    this.ctx.restore();
  }

  setColor(color) {
    this.isEraser = false;
    this.color = color;
  }

  setEraser(enabled) {
    this.isEraser = enabled;
  }

  setPencilOnly(enabled) {
    this.pencilOnly = enabled;
  }

  canUndo() {
    return this.history.length > 0;
  }

  undo() {
    if (this.history.length === 0) return false;
    const snap = this.history.pop();
    this.ctx.putImageData(snap, 0, 0);
    this.onStateChange();
    return true;
  }

  clear() {
    this._pushHistory();
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.onStateChange();
  }
}
