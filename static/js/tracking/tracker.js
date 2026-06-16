// static/js/tracking/tracker.js
// GPS Geolocation watcher engine with velocity-adapted polling and IndexedDB offline queues
import { toasts } from "../components/toasts.js";
import { errorHandler } from "../utils/errors.js";
import { indexedDBService } from "../services/indexeddb.js";
import { checkGeofences, drawPathsAndHeatmaps, setupReplaySlider, calculateDistance } from "../maps/map-renderer.js";

export let geoWatchId = null;
export let currentTrackingState = false;
let lastGPSUpdateTime = 0;
let lastUIUpdateTime = 0;

export function startTracking() {
    const actionBtn = document.getElementById('trackActionBtn');
    const statusText = document.getElementById('trackStatusText');

    if (currentTrackingState) {
        // Stop Geolocation watcher
        if (geoWatchId !== null) {
            navigator.geolocation.clearWatch(geoWatchId);
            geoWatchId = null;
        }
        currentTrackingState = false;
        
        if (actionBtn) {
            actionBtn.innerText = '🟢 Start Tracking Watcher';
            actionBtn.className = "w-full py-3 bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 font-bold rounded-xl transition hover:shadow-lg active:scale-95";
        }
        if (statusText) {
            statusText.innerText = "Inactive";
            statusText.className = "text-xs font-black text-yellow-400";
        }
        toasts.show("GPS tracking watcher paused.", "warning");
    } else {
        // Start Geolocation watcher
        if (!navigator.geolocation) {
            toasts.show("Your browser does not support geolocation tracking.", "error");
            return;
        }

        const accuracyOptions = {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 8000
        };

        geoWatchId = navigator.geolocation.watchPosition(
            onGPSSuccess,
            (err) => errorHandler.handleGPSError(err),
            accuracyOptions
        );
        currentTrackingState = true;
        
        if (actionBtn) {
            actionBtn.innerText = '🛑 Stop Tracking Watcher';
            actionBtn.className = "w-full py-3 bg-red-500 text-white font-bold rounded-xl transition hover:shadow-lg active:scale-95";
        }
        if (statusText) {
            statusText.innerText = "Active Link";
            statusText.className = "text-xs font-black text-emerald-400 animate-pulse";
        }
        toasts.show("GPS tracking watcher active.", "success");
    }
}

function onGPSSuccess(position) {
    const now = Date.now();
    const speed = position.coords.speed || 0; // in m/s
    const speedKmh = speed * 3.6;
    const accuracy = position.coords.accuracy || 0;

    // 1. GPS Accuracy Threshold: Filter poor locks (> 80 meters)
    if (accuracy > 80) {
        console.warn(`GPS lock discarded due to poor accuracy (${accuracy.toFixed(1)}m > 80m)`);
        return;
    }

    const lat = position.coords.latitude;
    const lng = position.coords.longitude;

    // 2. GPS Micro-Drift Filter: If user is stationary and displacement is < 12m,
    // discard to avoid accumulating stationary drift distance.
    if (window.rawLocations && window.rawLocations.length > 0) {
        const lastLoc = window.rawLocations[window.rawLocations.length - 1];
        const distFromLast = calculateDistance(lat, lng, lastLoc.lat, lastLoc.lng);
        
        if (distFromLast < 12 && speedKmh < 1.5) {
            console.log(`GPS micro-drift ignored: movement is only ${distFromLast.toFixed(1)}m.`);
            return;
        }
    }

    // Adaptive tracking rates: moving (> 1 km/h) -> 5s updates; stationary (<= 1 km/h) -> 30s updates
    let minInterval = 15000; // Default balanced
    if (window.trackingAccuracy === 'saver') minInterval = 30000;
    else if (window.trackingAccuracy === 'high') minInterval = 5000;

    // Dynamic Override:
    if (speedKmh > 1.0) {
        minInterval = 5000; // Move quickly: 5 seconds
    } else {
        minInterval = 30000; // Stationary: 30 seconds
    }

    if (now - lastGPSUpdateTime < minInterval) {
        return; // Throttled
    }
    lastGPSUpdateTime = now;

    // Display telemetry
    const speedTextEl = document.getElementById('trackSpeedText');
    if (speedTextEl) speedTextEl.innerText = `${speedKmh.toFixed(1)} km/h`;
    
    let currentMode = "Stationary";
    if (speedKmh > 1.5 && speedKmh <= 6.0) currentMode = "Walking";
    else if (speedKmh > 6.0 && speedKmh <= 25.0) currentMode = "Bicycle/Traffic";
    else if (speedKmh > 25.0) currentMode = "Vehicle";
    
    const modeTextEl = document.getElementById('trackModeText');
    if (modeTextEl) modeTextEl.innerText = currentMode;

    // Check saved geofences
    checkGeofences(lat, lng);

    // Write to server or cache locally in IndexedDB if offline
    if (navigator.onLine) {
        saveCoordinateToServer(lat, lng, speed, accuracy);
    } else {
        cacheCoordinateOffline(lat, lng, speed, accuracy);
    }
}

async function saveCoordinateToServer(lat, lng, speed, accuracy) {
    try {
        const response = await fetch('/tracking/save_location', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                latitude: lat,
                longitude: lng,
                speed: speed,
                accuracy: accuracy,
                is_manual: false
            })
        });
        const result = await response.json();
        
        if (result.status === 'success') {
            window.rawLocations.push({
                lat: lat,
                lng: lng,
                speed: speed,
                mode: result.mode,
                timestamp: result.timestamp
            });
            
            // Throttle UI update maps and counters (every 1 second max)
            const now = Date.now();
            if (now - lastUIUpdateTime >= 1000) {
                lastUIUpdateTime = now;
                drawPathsAndHeatmaps();
                setupReplaySlider();
                
                const dashLoc = document.getElementById('dashLoc');
                if (dashLoc) dashLoc.innerText = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
                const dashActivity = document.getElementById('dashActivity');
                if (dashActivity) dashActivity.innerText = result.mode;
            }

            // Sync to Firebase Firestore location_logs collection
            if (window.firebaseService) {
                const { db, collection, addDoc, auth } = window.firebaseService;
                if (auth.currentUser) {
                    addDoc(collection(db, "location_logs"), {
                        uid: auth.currentUser.uid,
                        latitude: lat,
                        longitude: lng,
                        speed: speed,
                        heading: 0.0,
                        timestamp: result.timestamp || new Date().toISOString(),
                        battery: parseInt(document.getElementById('dashBattery')?.innerText) || 100
                    }).catch(e => console.error("Firestore sync error:", e));
                }
            }
        }
    } catch (err) {
        console.error("Save coordinate error:", err);
    }
}

async function cacheCoordinateOffline(lat, lng, speed, accuracy) {
    const point = {
        latitude: lat,
        longitude: lng,
        speed: speed,
        accuracy: accuracy,
        timestamp: new Date().toISOString()
    };
    
    try {
        await indexedDBService.addCoordinate(point);
        const count = await indexedDBService.getCoordinatesCount();
        
        const cacheText = document.getElementById('trackCacheText');
        if (cacheText) {
            cacheText.innerText = `${count} Points Cached`;
            cacheText.className = "text-xs font-black text-yellow-400";
        }
        
        const syncBtn = document.getElementById('syncOfflineBtn');
        if (syncBtn) syncBtn.disabled = false;
        
        toasts.show(`Saved coordinate to IndexedDB offline cache. (${count} queued)`, 'warning');
    } catch (e) {
        console.error("IndexedDB cache save failed:", e);
    }
}

// Bind methods to window for backward compatibility
window.startTracking = startTracking;
window.saveCoordinateToServer = saveCoordinateToServer;
