// 沉浸刷题时的内置草稿纸演算板
export class ScratchpadController {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.color = '#1E293B';
    this.lineWidth = 2.6;
    this.isEraser = false;
    this.isDrawing = false;
    this.lastPt = null;
    this._bindEvents();
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));

    // 保存已有笔迹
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

  _bindEvents() {
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.isDrawing = true;
      this.lastPt = getPos(e);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDrawing) return;
      e.preventDefault();
      const pt = getPos(e);
      this.ctx.save();
      if (this.isEraser) {
        this.ctx.globalCompositeOperation = 'destination-out';
        this.ctx.lineWidth = 22;
      } else {
        this.ctx.globalCompositeOperation = 'source-over';
        this.ctx.strokeStyle = this.color;
        this.ctx.lineWidth = this.lineWidth;
      }
      this.ctx.beginPath();
      this.ctx.moveTo(this.lastPt.x, this.lastPt.y);
      this.ctx.lineTo(pt.x, pt.y);
      this.ctx.stroke();
      this.ctx.restore();
      this.lastPt = pt;
    });

    const end = () => {
      this.isDrawing = false;
      this.lastPt = null;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  setColor(color) {
    this.isEraser = false;
    this.color = color;
  }

  setEraser(enabled) {
    this.isEraser = enabled;
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
