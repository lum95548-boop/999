// 错题图片压缩、自由框选裁剪单题、旋转、扫描件去灰增强与手写答案涂白遮盖编辑器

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

    // 自由框选裁剪单题状态
    this.cropMode = false;
    this.cropBase = null;
    this.cropStart = null;
    this.cropRect = null;
    this.isCroppingDrag = false;

    this._bindEvents();
  }

  _bindEvents() {
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.canvas.width / rect.width;
      const scaleY = this.canvas.height / rect.height;
      return {
        x: Math.max(0, Math.min(this.canvas.width, (e.clientX - rect.left) * scaleX)),
        y: Math.max(0, Math.min(this.canvas.height, (e.clientY - rect.top) * scaleY))
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.cropMode) {
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        this.isCroppingDrag = true;
        this.cropStart = getPos(e);
        this.cropRect = { x: this.cropStart.x, y: this.cropStart.y, w: 0, h: 0 };
        this._renderCropOverlay();
        return;
      }
      if (!this.brushMode) return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this._pushHistory();
      this.isDrawing = true;
      this.lastPt = getPos(e);
      this._drawDot(this.lastPt);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.cropMode && this.isCroppingDrag) {
        e.preventDefault();
        const pt = getPos(e);
        this.cropRect = {
          x: Math.min(this.cropStart.x, pt.x),
          y: Math.min(this.cropStart.y, pt.y),
          w: Math.abs(pt.x - this.cropStart.x),
          h: Math.abs(pt.y - this.cropStart.y)
        };
        this._renderCropOverlay();
        return;
      }
      if (!this.isDrawing || !this.brushMode) return;
      e.preventDefault();
      const pt = getPos(e);
      this._drawLine(this.lastPt, pt);
      this.lastPt = pt;
    });

    const endDraw = () => {
      if (this.isCroppingDrag) {
        this.isCroppingDrag = false;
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
    this.cropRect = null;
    this.canvas.style.cursor = 'crosshair';
    this.canvas.style.touchAction = 'none';
    this._renderCropOverlay();
    this.onChange();
  }

  _renderCropOverlay() {
    if (!this.cropBase) return;
    this.ctx.putImageData(this.cropBase, 0, 0);
    this.ctx.save();
    this.ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    if (this.cropRect && this.cropRect.w > 12 && this.cropRect.h > 12) {
      const { x, y, w, h } = this.cropRect;
      // 还原选框内部原图亮度
      this.ctx.putImageData(this.cropBase, 0, 0, x, y, w, h);
      this.ctx.strokeStyle = '#F59E0B';
      this.ctx.lineWidth = Math.max(3, this.canvas.width * 0.004);
      this.ctx.setLineDash([12, 8]);
      this.ctx.strokeRect(x, y, w, h);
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
