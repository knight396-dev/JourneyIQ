// static/js/indexeddb-service.js
// IndexedDB wrapper class for storing GPS coordinates offline and syncing on connection recovery.

class IndexedDBService {
  constructor() {
    this.dbName = "JourneyIQ_Offline";
    this.dbVersion = 1;
    this.storeName = "coordinates";
    this.db = null;
  }

  open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);

      request.onerror = (event) => {
        console.error("IndexedDB error: Failed to open database.", event);
        reject(event);
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        console.log("IndexedDB database opened successfully.");
        resolve(this.db);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName, { keyPath: "id", autoIncrement: true });
          console.log("IndexedDB store created successfully:", this.storeName);
        }
      };
    });
  }

  addCoordinate(point) {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject("Database is not initialized.");
        return;
      }

      const transaction = this.db.transaction([this.storeName], "readwrite");
      const store = transaction.objectStore(transaction.objectStoreNames[0]);
      
      const record = {
        latitude: point.latitude,
        longitude: point.longitude,
        speed: point.speed || 0,
        accuracy: point.accuracy || 0,
        timestamp: point.timestamp || new Date().toISOString()
      };

      const request = store.add(record);

      request.onsuccess = () => {
        resolve(true);
      };

      request.onerror = (event) => {
        reject(event);
      };
    });
  }

  getAllCoordinates() {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject("Database is not initialized.");
        return;
      }

      const transaction = this.db.transaction([this.storeName], "readonly");
      const store = transaction.objectStore(this.storeName);
      const request = store.getAll();

      request.onsuccess = (event) => {
        resolve(event.target.result || []);
      };

      request.onerror = (event) => {
        reject(event);
      };
    });
  }

  clearCoordinates() {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject("Database is not initialized.");
        return;
      }

      const transaction = this.db.transaction([this.storeName], "readwrite");
      const store = transaction.objectStore(this.storeName);
      const request = store.clear();

      request.onsuccess = () => {
        resolve(true);
      };

      request.onerror = (event) => {
        reject(event);
      };
    });
  }

  getCoordinatesCount() {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        resolve(0);
        return;
      }

      const transaction = this.db.transaction([this.storeName], "readonly");
      const store = transaction.objectStore(this.storeName);
      const request = store.count();

      request.onsuccess = (event) => {
        resolve(event.target.result || 0);
      };

      request.onerror = (event) => {
        reject(event);
      };
    });
  }
}

// Expose instance globally
window.indexedDBService = new IndexedDBService();
window.indexedDBService.open().catch(err => {
  console.error("Auto open IndexedDB failed:", err);
});
