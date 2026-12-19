// 奶蛙考研 · 本地 IndexedDB 持久化存储层（v2：新增记忆闪卡表，完全兼容旧数据平滑升级）
const DB_NAME = 'KaoyanShicuoDB';
const DB_VERSION = 2;

export const DEFAULT_SETTINGS = {
  id: 'app_settings',
  examDate: '2027-12-19',
  targetSchool: '目标院校 · 考研一战成硕',
  studyStage: '强化期',
  dailyLimit: 15,
  strategy: 'balanced',
  darkMode: false,
  reminderEnabled: true,
  reminderTime: '20:30',
  aiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  aiApiKey: '',
  aiModel: 'gemini-2.5-flash',
  subjects: ['考研数学', '考研英语', '考研政治', '408 / 专业课', '高等数学', '线性代数', '概率统计'],
  sources: ['历年真题', '1000题/880题', '660题', '肖1000/肖八/肖四', '模拟押题卷', '教材/网课例题'],
  errorTags: ['思路卡壳', '计算失误', '概念混淆', '公式遗忘', '题干陷阱', '长难句误读', '干扰项诱惑', '时间不够'],
  cardDecks: ['高数/线代公式', '政治核心考点', '英语作文/句型', '408 / 专业课'],
  initializedSample: false,
  initializedFlashcards: false
};

class MistakeDB {
  constructor() {
    this.db = null;
  }

  async open() {
    if (this.db) return this.db;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('mistakes')) {
          const store = db.createObjectStore('mistakes', { keyPath: 'id' });
          store.createIndex('subject', 'subject', { unique: false });
          store.createIndex('nextReviewAt', 'nextReviewAt', { unique: false });
          store.createIndex('status', 'status', { unique: false });
        }
        if (!db.objectStoreNames.contains('reviews')) {
          const revStore = db.createObjectStore('reviews', { keyPath: 'id' });
          revStore.createIndex('dateKey', 'dateKey', { unique: false });
          revStore.createIndex('mistakeId', 'mistakeId', { unique: false });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('flashcards')) {
          const cardStore = db.createObjectStore('flashcards', { keyPath: 'id' });
          cardStore.createIndex('deck', 'deck', { unique: false });
          cardStore.createIndex('nextReviewAt', 'nextReviewAt', { unique: false });
          cardStore.createIndex('status', 'status', { unique: false });
        }
      };
      request.onsuccess = (e) => {
        this.db = e.target.result;
        resolve(this.db);
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async _tx(storeName, mode, fn) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async getAllMistakes() {
    const list = await this._tx('mistakes', 'readonly', (s) => s.getAll());
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  async getMistake(id) {
    return this._tx('mistakes', 'readonly', (s) => s.get(id));
  }

  async saveMistake(mistake) {
    return this._tx('mistakes', 'readwrite', (s) => s.put(mistake));
  }

  async deleteMistake(id) {
    return this._tx('mistakes', 'readwrite', (s) => s.delete(id));
  }

  async clearAllMistakes() {
    return this._tx('mistakes', 'readwrite', (s) => s.clear());
  }

  // ===== 记忆闪卡 CRUD =====
  async getAllFlashcards() {
    const list = await this._tx('flashcards', 'readonly', (s) => s.getAll());
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  async getFlashcard(id) {
    return this._tx('flashcards', 'readonly', (s) => s.get(id));
  }

  async saveFlashcard(card) {
    return this._tx('flashcards', 'readwrite', (s) => s.put(card));
  }

  async deleteFlashcard(id) {
    return this._tx('flashcards', 'readwrite', (s) => s.delete(id));
  }

  async clearAllFlashcards() {
    return this._tx('flashcards', 'readwrite', (s) => s.clear());
  }

  // ===== 复习记录 =====
  async addReviewLog(log) {
    return this._tx('reviews', 'readwrite', (s) => s.put(log));
  }

  async deleteReviewLog(id) {
    return this._tx('reviews', 'readwrite', (s) => s.delete(id));
  }

  async getAllReviews() {
    return this._tx('reviews', 'readonly', (s) => s.getAll());
  }

  async clearAllReviews() {
    return this._tx('reviews', 'readwrite', (s) => s.clear());
  }

  // ===== 设置 =====
  async getSettings() {
    const res = await this._tx('settings', 'readonly', (s) => s.get('app_settings'));
    return { ...DEFAULT_SETTINGS, ...(res || {}) };
  }

  async saveSettings(settings) {
    return this._tx('settings', 'readwrite', (s) => s.put({ ...DEFAULT_SETTINGS, ...settings, id: 'app_settings' }));
  }

  async exportAll() {
    const [mistakes, flashcards, reviews, settings] = await Promise.all([
      this.getAllMistakes(),
      this.getAllFlashcards(),
      this.getAllReviews(),
      this.getSettings()
    ]);
    return {
      app: 'naiwa-kaoyan',
      version: 3,
      exportedAt: new Date().toISOString(),
      mistakes,
      flashcards,
      reviews,
      settings
    };
  }

  async importAll(data) {
    if (!data || !Array.isArray(data.mistakes)) {
      throw new Error('无效的备份文件格式');
    }
    await this.clearAllMistakes();
    await this.clearAllFlashcards();
    await this.clearAllReviews();
    for (const m of data.mistakes) {
      await this.saveMistake(m);
    }
    if (Array.isArray(data.flashcards)) {
      for (const c of data.flashcards) {
        await this.saveFlashcard(c);
      }
    }
    if (Array.isArray(data.reviews)) {
      for (const r of data.reviews) {
        await this.addReviewLog(r);
      }
    }
    if (data.settings) {
      await this.saveSettings(data.settings);
    }
  }
}

export const db = new MistakeDB();
