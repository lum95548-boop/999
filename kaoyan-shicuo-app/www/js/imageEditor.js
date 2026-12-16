// 错题图片压缩、旋转、扫描件去灰增强与手写答案涂白遮盖编辑器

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
    this.enhanced = false;

    this._bindEvents();
  }

  _bindEvents() {
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.canvas.width / rect.width;
      const scaleY = this.canvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.brushMode) return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this._pushHistory();
      this.isDrawing = true;
      this.lastPt = getPos(e);
      this._drawDot(this.lastPt);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDrawing || !this.brushMode) return;
      e.preventDefault();
      const pt = getPos(e);
      this._drawLine(this.lastPt, pt);
      this.lastPt = pt;
    });

    const endDraw = () => {
      if (!this.isDrawing) return;
      this.isDrawing = false;
      this.lastPt = null;
      this.onChange();
    };
    this.canvas.addEventListener('pointerup', endDraw);
    this.canvas.addEventListener('pointercancel', endDraw);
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

  _pushHistory() {
    if (this.canvas.width === 0 || this.canvas.height === 0) return;
    const snap = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    this.history.push({ width: this.canvas.width, height: this.canvas.height, imageData: snap });
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
  }

  async loadDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        this.canvas.width = img.width;
        this.canvas.height = img.height;
        this.ctx.fillStyle = '#FFFFFF';
        this.ctx.fillRect(0, 0, img.width, img.height);
        this.ctx.drawImage(img, 0, 0);
        this.history = [];
        this.enhanced = false;
        this.onChange();
        resolve();
      };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  setBrushMode(enabled) {
    this.brushMode = enabled;
    this.canvas.style.cursor = enabled ? 'crosshair' : 'default';
    this.canvas.style.touchAction = enabled ? 'none' : 'auto';
  }

  setBrushSize(size) {
    this.brushSize = Number(size) || 28;
  }

  rotate90() {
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

  /**
   * 试卷扫描件增强：去灰提亮背景 + 加深文字对比度
   */
  enhanceDocument() {
    this._pushHistory();
    const imgData = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      // 转灰度并做非线性对比度拉伸，让偏灰的纸面变成纯白，文字更锐利
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let val;
      if (lum > 185) {
        val = 255;
      } else if (lum < 75) {
        val = Math.max(0, lum * 0.65);
      } else {
        // 中间过渡段拉伸
        val = ((lum - 75) / (185 - 75)) * 210 + 45;
      }
      d[i] = d[i + 1] = d[i + 2] = Math.min(255, Math.max(0, Math.round(val)));
    }
    this.ctx.putImageData(imgData, 0, 0);
    this.enhanced = true;
    this.onChange();
  }

  undo() {
    if (this.history.length === 0) return false;
    const last = this.history.pop();
    this.canvas.width = last.width;
    this.canvas.height = last.height;
    this.ctx.putImageData(last.imageData, 0, 0);
    this.onChange();
    return true;
  }

  canUndo() {
    return this.history.length > 0;
  }

  exportDataUrl(quality = 0.86) {
    return this.canvas.toDataURL('image/jpeg', quality);
  }
}
