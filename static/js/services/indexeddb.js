// static/js/services/indexeddb.js
// Advanced IndexedDB Database Service for JourneyIQ AI Offline Caching

class IndexedDBStore {
  constructor() {
    this.dbName = "JourneyIQ_Offline_Store";
    this.dbVersion = 2;
    this.db = null;
  }

  open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);

      request.onerror = (event) => {
        console.error("IndexedDB error: Open database failed.", event);
        reject(event);
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        console.log("IndexedDB Store initialized successfully.");
        resolve(this.db);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        
        // Coordinates store for pending offline writes
        if (!db.objectStoreNames.contains("coordinates")) {
          db.createObjectStore("coordinates", { keyPath: "id", autoIncrement: true });
        }
        
        // Cache store for dashboard stats payload
        if (!db.objectStoreNames.contains("dashboard")) {
          db.createObjectStore("dashboard", { keyPath: "key" });
        }
        
        // Cache store for settings
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
        
        // Cache store for timeline / trips
        if (!db.objectStoreNames.contains("timeline")) {
          db.createObjectStore("timeline", { keyPath: "key" });
        }
      };
    });
  }

  // --- Coordinates offline logs helper ---
  addCoordinate(point) {
    return this._write("coordinates", point);
  }

  getAllCoordinates() {
    return this._getAll("coordinates");
  }

  clearCoordinates() {
    return this._clear("coordinates");
  }

  getCoordinatesCount() {
    return this._count("coordinates");
  }

  // --- Dashboard Cache Helpers ---
  async saveDashboard(data) {
    await this._put("dashboard", { key: "dashboard_summary", data, timestamp: Date.now() });
  }

  async getDashboard() {
    const record = await this._get("dashboard", "dashboard_summary");
    return record ? record.data : null;
  }

  // --- Settings Cache Helpers ---
  async saveSettings(data) {
    await this._put("settings", { key: "settings_data", data, timestamp: Date.now() });
  }

  async getSettings() {
    const record = await this._get("settings", "settings_data");
    return record ? record.data : null;
  }

  // --- Timeline Cache Helpers ---
  async saveTimeline(data) {
    await this._put("timeline", { key: "timeline_data", data, timestamp: Date.now() });
  }

  async getTimeline() {
    const record = await this._get("timeline", "timeline_data");
    return record ? record.data : null;
  }

  // --- Inner Database operations ---
  _write(storeName, value) {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject("IndexedDB not open");
      const trans = this.db.transaction([storeName], "readwrite");
      const store = trans.objectStore(storeName);
      const req = store.add(value);
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e);
    });
  }

  _put(storeName, value) {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject("IndexedDB not open");
      const trans = this.db.transaction([storeName], "readwrite");
      const store = trans.objectStore(storeName);
      const req = store.put(value);
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e);
    });
  }

  _get(storeName, key) {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve(null);
      const trans = this.db.transaction([storeName], "readonly");
      const store = trans.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e);
    });
  }

  _getAll(storeName) {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve([]);
      const trans = this.db.transaction([storeName], "readonly");
      const store = trans.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = (e) => resolve(e.target.result || []);
      req.onerror = (e) => reject(e);
    });
  }

  _clear(storeName) {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject("IndexedDB not open");
      const trans = this.db.transaction([storeName], "readwrite");
      const store = trans.objectStore(storeName);
      const req = store.clear();
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e);
    });
  }

  _count(storeName) {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve(0);
      const trans = this.db.transaction([storeName], "readonly");
      const store = trans.objectStore(storeName);
      const req = store.count();
      req.onsuccess = (e) => resolve(e.target.result || 0);
      req.onerror = (e) => reject(e);
    });
  }
}

export const indexedDBService = new IndexedDBStore();
// Autoload DB open
indexedDBService.open().catch(err => console.error("IndexedDB startup error:", err));
window.indexedDBService = indexedDBService; // Expose globally for retrocompatibility if required
