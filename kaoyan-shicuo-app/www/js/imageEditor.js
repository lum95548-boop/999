// 错题图片压缩、专业 8 点可调裁剪框、旋转、扫描件去灰增强与手写答案涂白遮盖编辑器

export function compressImageFile(file, maxDim = 1400, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('解析图片失败'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

export class ImageEditorController {
  constructor(canvas, onChange = () => {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.onChange = onChange;

    this.history = [];
    this.maxHistory = 12;
    this.brushMode = false;
    this.brushSize = 28;
    this.isDrawing = false;
    this.lastPt = null;

    // 专业 8 点可调裁剪框状态
    this.cropMode = false;
    this.cropBase = null;
    this.cropRect = null; // { x, y, w, h }
    this.cropAction = null; // 'move' | 'new' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e'
    this.cropDragStart = null;
    this.cropRectStart = null;

    this._bindEvents();
  }

  _getCanvasPos(e) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    return {
      x: Math.max(0, Math.min(this.canvas.width, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(this.canvas.height, (e.clientY - rect.top) * scaleY)),
      scale: Math.max(scaleX, scaleY)
    };
  }

  _hitTestCrop(pt) {
    if (!this.cropRect) return 'new';
    const { x, y, w, h } = this.cropRect;
    // 移动端友好大热区：相当于屏幕 28px 的命中半径
    const hit = Math.max(24, 28 * pt.scale);

    const nearLeft = Math.abs(pt.x - x) <= hit;
    const nearRight = Math.abs(pt.x - (x + w)) <= hit;
    const nearTop = Math.abs(pt.y - y) <= hit;
    const nearBottom = Math.abs(pt.y - (y + h)) <= hit;
    const inX = pt.x >= x - hit && pt.x <= x + w + hit;
    const inY = pt.y >= y - hit && pt.y <= y + h + hit;

    // 优先命中四个角
    if (nearLeft && nearTop) return 'nw';
    if (nearRight && nearTop) return 'ne';
    if (nearLeft && nearBottom) return 'sw';
    if (nearRight && nearBottom) return 'se';

    // 其次命中四条边
    if (nearTop && inX) return 'n';
    if (nearBottom && inX) return 's';
    if (nearLeft && inY) return 'w';
    if (nearRight && inY) return 'e';

    // 框内整体拖动
    if (pt.x > x && pt.x < x + w && pt.y > y && pt.y < y + h) return 'move';

    // 框外点击拖动重新框选
    return 'new';
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.cropMode) {
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        const pt = this._getCanvasPos(e);
        this.cropAction = this._hitTestCrop(pt);
        this.cropDragStart = { x: pt.x, y: pt.y };
        this.cropRectStart = this.cropRect ? { ...this.cropRect } : null;
        if (this.cropAction === 'new') {
          this.cropRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
        }
        this._renderCropOverlay();
        return;
      }
      if (!this.brushMode) return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this._pushHistory();
      this.isDrawing = true;
      this.lastPt = this._getCanvasPos(e);
      this._drawDot(this.lastPt);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.cropMode) {
        const pt = this._getCanvasPos(e);
        if (!this.cropAction) {
          // 桌面端悬停提示光标
          const hover = this._hitTestCrop(pt);
          const cursorMap = {
            nw: 'nwse-resize',
            se: 'nwse-resize',
            ne: 'nesw-resize',
            sw: 'nesw-resize',
            n: 'ns-resize',
            s: 'ns-resize',
            w: 'ew-resize',
            e: 'ew-resize',
            move: 'move',
            new: 'crosshair'
          };
          this.canvas.style.cursor = cursorMap[hover] || 'crosshair';
          return;
        }

        e.preventDefault();
        const dx = pt.x - this.cropDragStart.x;
        const dy = pt.y - this.cropDragStart.y;
        const minSize = Math.max(40, Math.min(this.canvas.width, this.canvas.height) * 0.08);
        const cw = this.canvas.width;
        const ch = this.canvas.height;

        if (this.cropAction === 'new') {
          this.cropRect = {
            x: Math.min(this.cropDragStart.x, pt.x),
            y: Math.min(this.cropDragStart.y, pt.y),
            w: Math.abs(pt.x - this.cropDragStart.x),
            h: Math.abs(pt.y - this.cropDragStart.y)
          };
        } else if (this.cropAction === 'move' && this.cropRectStart) {
          const nx = Math.max(0, Math.min(cw - this.cropRectStart.w, this.cropRectStart.x + dx));
          const ny = Math.max(0, Math.min(ch - this.cropRectStart.h, this.cropRectStart.y + dy));
          this.cropRect = { ...this.cropRectStart, x: nx, y: ny };
        } else if (this.cropRectStart) {
          let { x, y, w, h } = this.cropRectStart;
          let right = x + w;
          let bottom = y + h;

          if (this.cropAction.includes('w')) {
            x = Math.max(0, Math.min(right - minSize, x + dx));
          }
          if (this.cropAction.includes('e')) {
            right = Math.min(cw, Math.max(x + minSize, right + dx));
          }
          if (this.cropAction.includes('n')) {
            y = Math.max(0, Math.min(bottom - minSize, y + dy));
          }
          if (this.cropAction.includes('s')) {
            bottom = Math.min(ch, Math.max(y + minSize, bottom + dy));
          }

          this.cropRect = { x, y, w: right - x, h: bottom - y };
        }

        this._renderCropOverlay();
        return;
      }

      if (!this.isDrawing || !this.brushMode) return;
      e.preventDefault();
      const pt = this._getCanvasPos(e);
      this._drawLine(this.lastPt, pt);
      this.lastPt = pt;
    });

    const endDraw = () => {
      if (this.cropAction) {
        // 如果框外误点拖出太小的框，恢复默认居中选框，防止选框消失
        if (this.cropAction === 'new' && (!this.cropRect || this.cropRect.w < 30 || this.cropRect.h < 30)) {
          this.cropRect = this.cropRectStart || this._createDefaultCropRect();
          this._renderCropOverlay();
        }
        this.cropAction = null;
        this.cropDragStart = null;
        this.cropRectStart = null;
        this.onChange();
        return;
      }
      if (!this.isDrawing) return;
      this.isDrawing = false;
      this.lastPt = null;
      this.onChange();
    };
    this.canvas.addEventListener('pointerup', endDraw);
    this.canvas.addEventListener('pointercancel', endDraw);
  }

  _createDefaultCropRect() {
    const padX = Math.round(this.canvas.width * 0.08);
    const padY = Math.round(this.canvas.height * 0.12);
    return {
      x: padX,
      y: padY,
      w: Math.max(40, this.canvas.width - padX * 2),
      h: Math.max(40, this.canvas.height - padY * 2)
    };
  }

  _drawDot(pt) {
    this.ctx.save();
    this.ctx.fillStyle = '#FFFFFF';
    this.ctx.beginPath();
    this.ctx.arc(pt.x, pt.y, this.brushSize / 2, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }

  _drawLine(from, to) {
    this.ctx.save();
    this.ctx.strokeStyle = '#FFFFFF';
    this.ctx.lineWidth = this.brushSize;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.beginPath();
    this.ctx.moveTo(from.x, from.y);
    this.ctx.lineTo(to.x, to.y);
    this.ctx.stroke();
    this.ctx.restore();
  }

  _pushHistory(customSnap = null) {
    if (this.canvas.width === 0 || this.canvas.height === 0) return;
    const snap = customSnap || this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    this.history.push({ width: snap.width, height: snap.height, imageData: snap });
    if (this.history.length > this.maxHistory) this.history.shift();
  }

  async loadDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        this.cancelCrop();
        this.canvas.width = img.width;
        this.canvas.height = img.height;
        this.ctx.fillStyle = '#FFFFFF';
        this.ctx.fillRect(0, 0, img.width, img.height);
        this.ctx.drawImage(img, 0, 0);
        this.history = [];
        this.onChange();
        resolve();
      };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  setBrushMode(enabled) {
    if (enabled && this.cropMode) this.cancelCrop();
    this.brushMode = enabled;
    this.canvas.style.cursor = enabled ? 'crosshair' : 'default';
    this.canvas.style.touchAction = enabled ? 'none' : 'auto';
  }

  setBrushSize(size) {
    this.brushSize = Number(size) || 28;
  }

  startCrop() {
    if (this.canvas.width === 0) return;
    this.setBrushMode(false);
    this.cropBase = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    this.cropMode = true;
    // 默认弹出居中大选框，只需微调四边或四角即可
    this.cropRect = this._createDefaultCropRect();
    this.canvas.style.touchAction = 'none';
    this._renderCropOverlay();
    this.onChange();
  }

  _renderCropOverlay() {
    if (!this.cropBase) return;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const unit = Math.max(1, Math.min(cw, ch) / 400);

    this.ctx.putImageData(this.cropBase, 0, 0);
    this.ctx.save();
    // 外部半透明遮罩
    this.ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    this.ctx.fillRect(0, 0, cw, ch);

    if (this.cropRect && this.cropRect.w > 16 && this.cropRect.h > 16) {
      const { x, y, w, h } = this.cropRect;
      // 选框内高清原图
      this.ctx.putImageData(this.cropBase, 0, 0, Math.round(x), Math.round(y), Math.round(w), Math.round(h));

      // 九宫格三分辅助线
      this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      this.ctx.lineWidth = Math.max(1, 1.2 * unit);
      this.ctx.beginPath();
      this.ctx.moveTo(x + w / 3, y);
      this.ctx.lineTo(x + w / 3, y + h);
      this.ctx.moveTo(x + (w * 2) / 3, y);
      this.ctx.lineTo(x + (w * 2) / 3, y + h);
      this.ctx.moveTo(x, y + h / 3);
      this.ctx.lineTo(x + w, y + h / 3);
      this.ctx.moveTo(x, y + (h * 2) / 3);
      this.ctx.lineTo(x + w, y + (h * 2) / 3);
      this.ctx.stroke();

      // 选框主边框
      this.ctx.strokeStyle = '#FFFFFF';
      this.ctx.lineWidth = Math.max(2, 2.2 * unit);
      this.ctx.strokeRect(x, y, w, h);

      // 四角加粗琥珀金 L 型拖拽角标 + 四边中点把手
      const cornerLen = Math.min(Math.max(18, 22 * unit), w * 0.35, h * 0.35);
      const thick = Math.max(4, 5 * unit);
      this.ctx.strokeStyle = '#F59E0B';
      this.ctx.lineWidth = thick;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';

      const corners = [
        [x, y + cornerLen, x, y, x + cornerLen, y], // 左上
        [x + w - cornerLen, y, x + w, y, x + w, y + cornerLen], // 右上
        [x, y + h - cornerLen, x, y + h, x + cornerLen, y + h], // 左下
        [x + w - cornerLen, y + h, x + w, y + h, x + w, y + h - cornerLen] // 右下
      ];
      for (const [x1, y1, cx, cy, x2, y2] of corners) {
        this.ctx.beginPath();
        this.ctx.moveTo(x1, y1);
        this.ctx.lineTo(cx, cy);
        this.ctx.lineTo(x2, y2);
        this.ctx.stroke();
      }

      // 四条边中点短横把手
      const barLen = Math.min(Math.max(14, 18 * unit), w * 0.25, h * 0.25);
      this.ctx.beginPath();
      this.ctx.moveTo(x + w / 2 - barLen / 2, y);
      this.ctx.lineTo(x + w / 2 + barLen / 2, y);
      this.ctx.moveTo(x + w / 2 - barLen / 2, y + h);
      this.ctx.lineTo(x + w / 2 + barLen / 2, y + h);
      this.ctx.moveTo(x, y + h / 2 - barLen / 2);
      this.ctx.lineTo(x, y + h / 2 + barLen / 2);
      this.ctx.moveTo(x + w, y + h / 2 - barLen / 2);
      this.ctx.lineTo(x + w, y + h / 2 + barLen / 2);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  hasValidCropSelection() {
    return Boolean(this.cropMode && this.cropRect && this.cropRect.w >= 24 && this.cropRect.h >= 24);
  }

  applyCrop() {
    if (!this.hasValidCropSelection() || !this.cropBase) return false;
    const x = Math.round(this.cropRect.x);
    const y = Math.round(this.cropRect.y);
    const w = Math.round(this.cropRect.w);
    const h = Math.round(this.cropRect.h);

    this._pushHistory(this.cropBase);

    const temp = document.createElement('canvas');
    temp.width = this.cropBase.width;
    temp.height = this.cropBase.height;
    temp.getContext('2d').putImageData(this.cropBase, 0, 0);

    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.drawImage(temp, x, y, w, h, 0, 0, w, h);

    this.cropMode = false;
    this.cropBase = null;
    this.cropRect = null;
    this.cropAction = null;
    this.canvas.style.cursor = 'default';
    this.canvas.style.touchAction = 'auto';
    this.onChange();
    return true;
  }

  cancelCrop() {
    if (this.cropMode && this.cropBase) {
      this.ctx.putImageData(this.cropBase, 0, 0);
    }
    this.cropMode = false;
    this.cropBase = null;
    this.cropRect = null;
    this.cropAction = null;
    this.canvas.style.cursor = 'default';
    this.canvas.style.touchAction = 'auto';
    this.onChange();
  }

  rotate90() {
    if (this.cropMode) this.cancelCrop();
    this._pushHistory();
    const w = this.canvas.width;
    const h = this.canvas.height;
    const temp = document.createElement('canvas');
    temp.width = w;
    temp.height = h;
    temp.getContext('2d').drawImage(this.canvas, 0, 0);

    this.canvas.width = h;
    this.canvas.height = w;
    this.ctx.save();
    this.ctx.translate(h / 2, w / 2);
    this.ctx.rotate(Math.PI / 2);
    this.ctx.drawImage(temp, -w / 2, -h / 2);
    this.ctx.restore();
    this.onChange();
  }

  enhanceDocument() {
    if (this.cropMode) this.cancelCrop();
    this._pushHistory();
    const imgData = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let val;
      if (lum > 185) val = 255;
      else if (lum < 75) val = Math.max(0, lum * 0.65);
      else val = ((lum - 75) / (185 - 75)) * 210 + 45;
      d[i] = d[i + 1] = d[i + 2] = Math.min(255, Math.max(0, Math.round(val)));
    }
    this.ctx.putImageData(imgData, 0, 0);
    this.onChange();
  }

  /**
   * 一键去除红笔/蓝笔手写订正，保留黑色印刷题干
   */
  removeColorInk() {
    if (this.cropMode) this.cancelCrop();
    this._pushHistory();
    const imgData = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const diff = maxC - minC;

      // 识别明显偏红（红笔/粉红/橙红批注）或偏蓝（蓝笔/圆珠笔）的彩色笔迹
      const isRedInk = r > 95 && r - g > 26 && r - b > 26;
      const isBlueInk = b > 90 && b - r > 24 && b - g > 10;
      const isStrongColor = diff > 42 && (r > g + 22 || b > r + 22);

      if (isRedInk || isBlueInk || isStrongColor) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      } else if (diff > 22 && (r - g > 18 || b - r > 18)) {
        // 彩笔抗锯齿边缘柔和漂白，避免残留红蓝毛边
        d[i] = Math.min(255, Math.round(r + (255 - r) * 0.78));
        d[i + 1] = Math.min(255, Math.round(g + (255 - g) * 0.78));
        d[i + 2] = Math.min(255, Math.round(b + (255 - b) * 0.78));
      }
    }
    this.ctx.putImageData(imgData, 0, 0);
    this.onChange();
  }

  undo() {
    if (this.cropMode) {
      this.cancelCrop();
      return true;
    }
    if (this.history.length === 0) return false;
    const last = this.history.pop();
    this.canvas.width = last.width;
    this.canvas.height = last.height;
    this.ctx.putImageData(last.imageData, 0, 0);
    this.onChange();
    return true;
  }

  canUndo() {
    return this.history.length > 0 || this.cropMode;
  }

  exportDataUrl(quality = 0.86) {
    if (this.cropMode && this.cropBase) {
      this.ctx.putImageData(this.cropBase, 0, 0);
    }
    return this.canvas.toDataURL('image/jpeg', quality);
  }
}
