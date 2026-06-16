// static/js/services/offline-sync.js
// Handles Network Status detection, UI offline warning banners, and background coordinates sync
import { toasts } from "../components/toasts.js";
import { indexedDBService } from "./indexeddb.js";

class OfflineSyncManager {
  constructor() {
    this._setupListeners();
  }

  _setupListeners() {
    window.addEventListener("online", () => {
      this.toggleOfflineBanner(false);
      toasts.show("Internet connection restored. Syncing local waypoints...", "success");
      this.syncPendingData();
    });

    window.addEventListener("offline", () => {
      this.toggleOfflineBanner(true);
      toasts.show("Internet connection lost. Coordinates will cache in local storage.", "warning");
    });
  }

  isOffline() {
    return !navigator.onLine;
  }

  toggleOfflineBanner(show) {
    let banner = document.getElementById("offline-status-banner");
    
    if (show) {
      if (!banner) {
        banner = document.createElement("div");
        banner.id = "offline-status-banner";
        banner.className = "w-full bg-red-600/90 text-white text-[11px] font-bold text-center py-2 px-4 flex items-center justify-center gap-2 animate-fadeIn z-50 relative sticky top-0 border-b border-red-500";
        banner.innerHTML = `
            <span>⚠️</span>
            <span>Running Offline Mode. GPS location logs are cached locally and will sync on network recovery.</span>
        `;
        document.body.prepend(banner);
      }
    } else {
      if (banner) {
        banner.remove();
      }
    }
  }

  async syncPendingData() {
    if (this.isOffline()) return;

    try {
      const count = await indexedDBService.getCoordinatesCount();
      if (count === 0) return;

      const points = await indexedDBService.getAllCoordinates();
      console.log(`Syncing ${points.length} offline coordinates...`);

      const syncBtn = document.getElementById("syncOfflineBtn");
      if (syncBtn) syncBtn.disabled = true;

      let successCount = 0;
      
      // Batch sync: Send waypoints to backend
      for (const pt of points) {
        try {
          const res = await fetch("/tracking/save_location", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              latitude: pt.latitude,
              longitude: pt.longitude,
              speed: pt.speed,
              accuracy: pt.accuracy,
              is_manual: false
            })
          });
          const result = await res.json();
          if (result.status === "success") {
            successCount++;
          }
        } catch (e) {
          console.error("Single point sync exception:", e);
        }
      }

      // Clear binned store
      await indexedDBService.clearCoordinates();
      
      toasts.show(`Background Sync complete: Committed ${successCount} location points.`, "success");
      
      // Reset UI indicators
      const cacheText = document.getElementById("trackCacheText");
      if (cacheText) {
        cacheText.innerText = "0 Points";
        cacheText.className = "text-xs font-black text-slate-300";
      }

      if (window.fetchInitialData) {
        window.fetchInitialData();
      }
    } catch (err) {
      console.error("Offline sync error:", err);
      toasts.show("Failed to complete offline background sync.", "warning");
    }
  }

  async refreshUIIndicators() {
    try {
      const count = await indexedDBService.getCoordinatesCount();
      const cacheText = document.getElementById("trackCacheText");
      const syncBtn = document.getElementById("syncOfflineBtn");
      
      if (cacheText) {
        if (count > 0) {
          cacheText.innerText = `${count} Points Cached`;
          cacheText.className = "text-xs font-black text-yellow-400";
          if (syncBtn) syncBtn.disabled = false;
        } else {
          cacheText.innerText = "0 Points";
          cacheText.className = "text-xs font-black text-slate-300";
          if (syncBtn) syncBtn.disabled = true;
        }
      }
    } catch (e) {
      console.error("Failed to read IndexedDB indicators count:", e);
    }
  }
}

export const offlineSync = new OfflineSyncManager();

// Autoload initial network banner state checks
document.addEventListener("DOMContentLoaded", () => {
  offlineSync.toggleOfflineBanner(offlineSync.isOffline());
  offlineSync.refreshUIIndicators();
});
