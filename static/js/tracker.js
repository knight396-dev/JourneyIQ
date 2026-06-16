// State variables for GPS tracking
let geoWatchId = null;
let currentTrackingState = false; // false = stopped
let offlineCoordsQueue = [];

// Sidebar toggle for mobile responsive layouts
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    if (!sidebar || !backdrop) return;
    
    sidebar.classList.toggle('-translate-x-full');
    backdrop.classList.toggle('hidden');
}

// Tab Switching Routing Controller
function switchTab(tabId) {
    // Hide all tab sections
    document.querySelectorAll('.tab-content').forEach(section => {
        section.classList.add('hidden');
    });

    // Remove active style from nav buttons
    document.querySelectorAll('.nav-item').forEach(btn => {
        btn.className = "nav-item flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition duration-200 text-slate-400 hover:text-slate-200 hover:bg-slate-900/30";
    });

    // Show selected section
    const targetSection = document.getElementById(`section-${tabId}`);
    if (targetSection) {
        targetSection.classList.remove('hidden');
    }

    // Highlight active nav item
    const activeBtn = Array.from(document.querySelectorAll('.nav-item')).find(btn => btn.getAttribute('onclick').includes(tabId));
    if (activeBtn) {
        activeBtn.className = "nav-item flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition duration-200 text-cyan-400 bg-slate-900/60 border-l-4 border-cyan-400";
    }

    // Set Header Title
    const headerTitle = document.getElementById('currentTabTitle');
    if (headerTitle) {
        headerTitle.innerText = tabId.charAt(0).toUpperCase() + tabId.slice(1);
    }

    // Invalidate Leaflet map size context to avoid greyed tiles
    if (tabId === 'dashboard' && mainMap) {
        setTimeout(() => mainMap.invalidateSize(), 100);
    } else if (tabId === 'tracking' && trackingMap) {
        setTimeout(() => trackingMap.invalidateSize(), 100);
    }

    // If places is active, refresh the places cards
    if (tabId === 'places') {
        renderPlacesCards(rawPlaces);
    }
    
    // Close sidebar on mobile after choosing tab
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('-translate-x-full')) {
        toggleSidebar();
    }
}

// Quick tracking header toggle indicator
function toggleQuickTracking() {
    switchTab('tracking');
}

// Geolocation GPS watch positioning logic
function startTracking() {
    const actionBtn = document.getElementById('trackActionBtn');
    const statusText = document.getElementById('trackStatusText');

    if (currentTrackingState) {
        // Stop Tracking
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
        showToastNotification("GPS Tracking service halted.", "warning");
    } else {
        // Start Tracking
        if (!navigator.geolocation) {
            alert('Your browser does not support Geolocation tracking APIs.');
            return;
        }

        // Configure options based on profile accuracy selection
        let accuracyOptions = {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 8000
        };

        if (trackingAccuracy === 'saver') {
            accuracyOptions.enableHighAccuracy = false;
            accuracyOptions.maximumAge = 30000;
        }

        geoWatchId = navigator.geolocation.watchPosition(
            onGPSSuccess,
            onGPSError,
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
        showToastNotification("GPS Tracking watcher initialized.", "success");
    }
}

// Geolocation callbacks
let lastGPSUpdateTime = 0;
let lastUIUpdateTime = 0;

function onGPSSuccess(position) {
    const now = Date.now();
    let minInterval = 15000; // Balanced default (15s)
    
    if (trackingAccuracy === 'high') {
        minInterval = 5000;  // 5s
    } else if (trackingAccuracy === 'saver') {
        minInterval = 30000; // 30s
    }
    
    const speed = position.coords.speed || 0; // m/s
    const speedKmh = speed * 3.6;
    
    // Adaptive tracking: IF stationary, reduce polling frequency (multiply interval by 2)
    if (speedKmh <= 1.0) {
        minInterval = minInterval * 2;
    }
    
    if (now - lastGPSUpdateTime < minInterval) {
        // Skip update to optimize battery and writes
        return;
    }
    lastGPSUpdateTime = now;

    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    const accuracy = position.coords.accuracy || 0;

    // Display speed metrics immediately
    const speedKmhDisplay = `${speedKmh.toFixed(1)} km/h`;
    const speedTextEl = document.getElementById('trackSpeedText');
    if (speedTextEl) speedTextEl.innerText = speedKmhDisplay;
    
    // Auto infer transport activity mode
    let currentMode = "Stationary";
    if (speedKmh > 1.5 && speedKmh <= 6.0) currentMode = "Walking";
    else if (speedKmh > 6.0 && speedKmh <= 25.0) currentMode = "Bicycle/Traffic";
    else if (speedKmh > 25.0) currentMode = "Vehicle";
    
    const modeTextEl = document.getElementById('trackModeText');
    if (modeTextEl) modeTextEl.innerText = currentMode;

    // Check geofencing triggers
    checkGeofences(lat, lng);

    // Save Location coordinates
    if (navigator.onLine) {
        saveCoordinateToServer(lat, lng, speed, accuracy, currentMode);
    } else {
        // Cache coordinates locally in IndexedDB store
        cacheCoordinateOffline(lat, lng, speed, accuracy);
    }
}

function onGPSError(err) {
    console.warn("GPS tracking error encountered:", err);
}

// Throttled UI redraw to maintain 60 FPS
function triggerUIUpdate(lat, lng, mode) {
    const now = Date.now();
    if (now - lastUIUpdateTime >= 1000) {
        lastUIUpdateTime = now;
        drawPathsAndHeatmaps();
        setupReplaySlider();
        
        const dashLoc = document.getElementById('dashLoc');
        if (dashLoc) dashLoc.innerText = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        
        const dashActivity = document.getElementById('dashActivity');
        if (dashActivity) dashActivity.innerText = mode;
    }
}

// Save position logs to server DB
async function saveCoordinateToServer(lat, lng, speed, accuracy, inferredMode) {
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
            rawLocations.push({
                lat: lat,
                lng: lng,
                speed: speed,
                mode: result.mode,
                timestamp: result.timestamp
            });
            
            // Trigger throttled UI map redraw
            triggerUIUpdate(lat, lng, result.mode);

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
                        battery: parseInt(document.getElementById('dashBattery') ? document.getElementById('dashBattery').innerText : '100') || 100
                    }).catch(e => console.error("Firestore location log sync error:", e));
                }
            }
        }
    } catch (error) {
        console.error("Failed to commit location coordinate on database:", error);
    }
}

// Caches coordinates inside IndexedDB when browser runs offline
async function cacheCoordinateOffline(lat, lng, speed, accuracy) {
    const point = {
        latitude: lat,
        longitude: lng,
        speed: speed,
        accuracy: accuracy,
        timestamp: new Date().toISOString()
    };
    
    try {
        if (window.indexedDBService) {
            await window.indexedDBService.addCoordinate(point);
            const count = await window.indexedDBService.getCoordinatesCount();
            
            // Update indicators
            const cacheText = document.getElementById('trackCacheText');
            if (cacheText) {
                cacheText.innerText = `${count} Points Cached`;
                cacheText.className = "text-xs font-black text-yellow-400";
            }

            const syncBtn = document.getElementById('syncOfflineBtn');
            if (syncBtn) syncBtn.disabled = false;

            showToastNotification(`Offline: Saved waypoint to IndexedDB storage. (${count} queued)`, 'warning');
        }
    } catch (e) {
        console.error("IndexedDB offline cache write failed:", e);
    }
}

// Force batch sync offline cached logs
async function forceSyncOffline() {
    if (!navigator.onLine) {
        alert("Cannot sync offline cache. You are currently offline.");
        return;
    }

    if (!window.indexedDBService) return;

    const syncBtn = document.getElementById('syncOfflineBtn');
    const cacheText = document.getElementById('trackCacheText');
    if (syncBtn) syncBtn.disabled = true;

    try {
        const queuedPoints = await window.indexedDBService.getAllCoordinates();
        if (queuedPoints.length === 0) {
            if (syncBtn) syncBtn.disabled = true;
            return;
        }

        showToastNotification(`Synchronizing ${queuedPoints.length} offline waypoints...`, "success");

        let successCount = 0;
        
        // Send points one by one
        for (const point of queuedPoints) {
            try {
                await fetch('/tracking/save_location', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        latitude: point.latitude,
                        longitude: point.longitude,
                        speed: point.speed,
                        accuracy: point.accuracy,
                        is_manual: false
                    })
                });
                successCount++;
            } catch (err) {
                console.error("Sync error for point:", err);
            }
        }

        showToastNotification(`Synchronization complete: Committed ${successCount} locations to database.`, 'success');
        
        // Clear IndexedDB store
        await window.indexedDBService.clearCoordinates();

        if (cacheText) {
            cacheText.innerText = "0 Points";
            cacheText.className = "text-xs font-black text-slate-300";
        }
        
        // Refresh dashboard calculations
        fetchInitialData();
    } catch (err) {
        console.error("IndexedDB force sync error:", err);
    }
}

// Detect online connection recovery triggers
window.addEventListener('online', () => {
    showToastNotification("Internet connection restored. Ready to sync database.", "success");
    forceSyncOffline();
});

window.addEventListener('offline', () => {
    showToastNotification("Internet offline. Commits will queue in offline storage.", "warning");
});

// Setup offline initial loads
document.addEventListener("DOMContentLoaded", () => {
    // Open DB and retrieve count
    const initCheck = setInterval(async () => {
        if (window.indexedDBService && window.indexedDBService.db) {
            clearInterval(initCheck);
            try {
                const count = await window.indexedDBService.getCoordinatesCount();
                const cacheText = document.getElementById('trackCacheText');
                if (cacheText && count > 0) {
                    cacheText.innerText = `${count} Points Cached`;
                    cacheText.className = "text-xs font-black text-yellow-400";
                    
                    const syncBtn = document.getElementById('syncOfflineBtn');
                    if (syncBtn) syncBtn.disabled = false;
                }
            } catch (err) {
                console.error("IndexedDB initial count read failed:", err);
            }
        }
    }, 200);
});


// ==================== FORM BINDINGS & CRUD HANDLERS ====================

// Add Places form submission
const placesForm = document.getElementById('placesSaveForm');
if (placesForm) {
    placesForm.addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(placesForm);
        const payload = Object.fromEntries(formData.entries());
        payload.latitude = parseFloat(payload.latitude);
        payload.longitude = parseFloat(payload.longitude);
        
        try {
            const response = await fetch('/save_place', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            
            if (result.status !== 'success') {
                throw new Error(result.message || 'Error saving place to database.');
            }
            
            showToastNotification(`Saved place: "${payload.name}" successfully!`, 'success');
            placesForm.reset();
            
            // Sync to Firebase Firestore places collection
            if (window.firebaseService) {
                const { db, collection, addDoc, auth } = window.firebaseService;
                if (auth.currentUser) {
                    addDoc(collection(db, "places"), {
                        uid: auth.currentUser.uid,
                        name: payload.name,
                        lat: payload.latitude,
                        lng: payload.longitude,
                        visits: 0,
                        timeSpent: 0,
                        category: payload.icon_type || 'pin'
                    }).catch(e => console.error("Firestore places sync error:", e));
                }
            }

            // Reload layout data
            fetchInitialData();

        } catch (err) {
            alert(err.message);
        }
    });
}

// Save cluster recommendation discovered via DBSCAN
async function saveClusteredPlace(lat, lng, defaultName) {
    const name = prompt("Enter a custom name for this discovered stay spot:", defaultName);
    if (!name) return;

    try {
        const response = await fetch('/save_place', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: name,
                latitude: parseFloat(lat),
                longitude: parseFloat(lng),
                icon_type: 'pin',
                is_auto_detected: true
            })
        });
        const result = await response.json();
        if (result.status === 'success') {
            showToastNotification("Registered discovered cluster spot!", "success");
            
            // Sync to Firebase Firestore places collection
            if (window.firebaseService) {
                const { db, collection, addDoc, auth } = window.firebaseService;
                if (auth.currentUser) {
                    addDoc(collection(db, "places"), {
                        uid: auth.currentUser.uid,
                        name: name,
                        lat: parseFloat(lat),
                        lng: parseFloat(lng),
                        visits: 1,
                        timeSpent: 30,
                        category: 'pin'
                    }).catch(e => console.error("Firestore cluster places sync error:", e));
                }
            }

            fetchInitialData();
        } else {
            alert("Could not register cluster stay.");
        }
    } catch (err) {
        console.error("DBSCAN Save cluster spot error:", err);
    }
}

// Delete Places card
async function deleteSavedPlace(placeId) {
    if (!confirm("Are you sure you want to delete this saved place card?")) return;

    try {
        const response = await fetch(`/places/${placeId}`, {
            method: 'DELETE'
        });
        const result = await response.json();
        if (result.status === 'success') {
            showToastNotification("Saved place card deleted.", "warning");
            fetchInitialData();
        } else {
            alert("Could not delete place.");
        }
    } catch (error) {
        console.error("Delete place error:", error);
    }
}

// Auto detect places trigger DBSCAN
function autoDetectPlaces() {
    showToastNotification("Analyzing coordinate density clusters...", "success");
    fetch('/places/autodetect', { method: 'POST' })
        .then(response => response.json())
        .then(data => {
            if (data.status !== 'success') {
                throw new Error(data.message || 'Could not discover stay points.');
            }
            showToastNotification(`DBSCAN algorithm identified ${data.created} spot clusters!`, 'success');
            setTimeout(() => {
                window.location.reload();
            }, 1500);
        })
        .catch(err => alert(err.message));
}


// ==================== TIMELINE / HISTORY TAB ====================

// Pagination and grouping state for optimized timeline
let timelineGroups = [];
let timelineLimit = 5; // how many date groups to show at once

function timelineFilterDate(range) {
    let queryParam = '';
    if (range === 'today') queryParam = 'today';
    else if (range === 'week') queryParam = 'week';
    else if (range === 'month') queryParam = 'month';
    else if (range === 'custom') {
        const val = document.getElementById('timelineCustomDate').value;
        if (!val) return;
        queryParam = val;
    }

    fetchTimelineList(queryParam);
}

function filterTimeline() {
    const query = document.getElementById('timelineSearch').value;
    fetchTimelineList(query);
}

async function fetchTimelineList(query) {
    const container = document.getElementById('timelineContainer');
    if (!container) return;

    try {
        const response = await fetch(`/api/timeline/search?query=${encodeURIComponent(query)}`);
        const trips = await response.json();

        if (trips.length === 0) {
            container.innerHTML = `
                <div class="p-6 bg-slate-950/40 border border-slate-800 rounded-2xl text-center text-xs text-slate-500">
                    No recorded timeline trips found matching the criteria.
                </div>
            `;
            return;
        }

        // Group trips by date
        const groups = {};
        trips.forEach(t => {
            const dateStr = t.date;
            if (!groups[dateStr]) {
                groups[dateStr] = [];
            }
            groups[dateStr].push(t);
        });

        // Convert to array of groups
        timelineGroups = Object.keys(groups).map(date => ({
            date: date,
            trips: groups[date]
        }));

        // Reset page limit on new search query
        timelineLimit = 5;
        renderTimelineGroups();

    } catch (err) {
        console.error("Timeline retrieval error:", err);
    }
}

function renderTimelineGroups() {
    const container = document.getElementById('timelineContainer');
    if (!container) return;

    const visibleGroups = timelineGroups.slice(0, timelineLimit);
    
    let html = visibleGroups.map((group, groupIdx) => {
        const totalDistance = group.trips.reduce((sum, t) => sum + parseFloat(t.distance), 0).toFixed(1);
        const isCollapsed = groupIdx > 0; // Collapse all except first group by default
        
        const tripsHtml = group.trips.map(t => {
            let emoji = '🚗';
            if (t.mode === 'Walking') emoji = '🚶';
            else if (t.mode === 'Bicycle/Traffic') emoji = '🚴';

            return `
                <div class="relative pl-6 py-2 border-l border-slate-800/80 ml-3">
                    <div class="absolute left-[-13px] top-3 h-6 w-6 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center text-xs shadow-md">
                        ${emoji}
                    </div>
                    <div class="bg-slate-950/20 border border-slate-800/60 rounded-xl p-3 hover:border-cyan-400/10 transition">
                        <div class="flex justify-between items-center gap-2 mb-1">
                            <span class="text-[9px] font-black uppercase text-cyan-400/80">${t.start_time} - ${t.end_time}</span>
                            <span class="px-1.5 py-0.5 text-[8px] bg-slate-900 text-slate-400 border border-slate-850 rounded font-black uppercase">${t.mode}</span>
                        </div>
                        <h5 class="font-bold text-white text-xs">${t.start_place} ➔ ${t.end_place}</h5>
                        <div class="mt-2 flex gap-3 text-[9px] font-semibold text-slate-500">
                            <span>Distance: <strong class="text-slate-400">${t.distance}</strong></span>
                            <span>Duration: <strong class="text-slate-400">${t.duration}</strong></span>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div class="space-y-2 border-b border-slate-900 pb-4 last:border-0">
                <!-- Date Accordion Header -->
                <button onclick="toggleTimelineGroup(${groupIdx})" class="w-full flex items-center justify-between p-3.5 bg-slate-950/60 border border-slate-800 hover:border-slate-700 rounded-2xl transition text-left">
                    <div>
                        <h4 class="font-bold text-white text-sm">${group.date}</h4>
                        <p class="text-[10px] text-slate-400 mt-0.5">${group.trips.length} Journey(s) • Total: ${totalDistance} km</p>
                    </div>
                    <span id="timeline-arrow-${groupIdx}" class="text-xs transition-transform duration-200 ${isCollapsed ? '' : 'transform rotate-180'}">▼</span>
                </button>
                
                <!-- Collapsible content -->
                <div id="timeline-content-${groupIdx}" class="${isCollapsed ? 'hidden' : ''} space-y-1 pl-2">
                    ${tripsHtml}
                </div>
            </div>
        `;
    }).join('');

    // If there are more groups remaining, show pagination button
    if (timelineGroups.length > timelineLimit) {
        html += `
            <div class="pt-4 text-center">
                <button onclick="loadMoreTimeline()" class="px-4 py-2 bg-slate-900 border border-slate-800 hover:border-cyan-400 text-xs font-bold text-slate-200 rounded-xl transition">
                    Show More Dates
                </button>
            </div>
        `;
    }

    container.innerHTML = html;
}

function toggleTimelineGroup(idx) {
    const content = document.getElementById(`timeline-content-${idx}`);
    const arrow = document.getElementById(`timeline-arrow-${idx}`);
    if (content && arrow) {
        content.classList.toggle('hidden');
        arrow.classList.toggle('rotate-180');
    }
}

function loadMoreTimeline() {
    timelineLimit += 5;
    renderTimelineGroups();
}

// Bind to window for dynamic HTML scope
window.toggleTimelineGroup = toggleTimelineGroup;
window.loadMoreTimeline = loadMoreTimeline;
window.timelineFilterDate = timelineFilterDate;
window.filterTimeline = filterTimeline;


// ==================== TRAVEL DIARY TAB ====================

// Load Diary entries list
async function loadTravelDiaryLogs() {
    const container = document.getElementById('diaryLogsContainer');
    if (!container) return;

    try {
        const response = await fetch('/api/diary');
        const entries = await response.json();

        if (entries.length === 0) {
            container.innerHTML = `
                <div class="p-6 bg-slate-950/40 border border-slate-800 rounded-2xl text-center text-xs text-slate-500">
                    No diary entries recorded. Log details on the side form.
                </div>
            `;
            return;
        }

        container.innerHTML = entries.map(entry => {
            const stars = '⭐'.repeat(entry.rating);
            const photoEl = entry.photo_url 
                ? `<img src="${entry.photo_url}" class="mt-3 h-40 w-full object-cover rounded-xl border border-slate-850" alt="commute photo">` 
                : '';

            return `
                <div class="bg-slate-950/40 border border-slate-800 rounded-3xl p-5 hover:border-cyan-400/20 transition animate-fadeIn">
                    <div class="flex justify-between items-center mb-2">
                        <span class="text-xs font-black text-cyan-400 uppercase">${entry.date}</span>
                        <div class="flex items-center gap-3">
                            <span class="text-xs">${stars}</span>
                            <button onclick="deleteDiaryEntry(${entry.id})" class="text-[10px] text-red-400 hover:text-red-350">Delete</button>
                        </div>
                    </div>
                    <p class="text-xs text-slate-300 leading-6">${entry.notes || 'No description notes.'}</p>
                    ${photoEl}
                </div>
            `;
        }).join('');

    } catch (err) {
        console.error("Diary load error:", err);
    }
}

// Diary Form submission
const diaryForm = document.getElementById('diarySaveForm');
if (diaryForm) {
    diaryForm.addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(diaryForm);
        const payload = Object.fromEntries(formData.entries());
        payload.rating = parseInt(payload.rating);

        try {
            const response = await fetch('/api/diary', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (result.status === 'success') {
                showToastNotification("Commute Diary entry logged!", "success");
                diaryForm.reset();
                loadTravelDiaryLogs();
            } else {
                alert("Error writing diary log.");
            }
        } catch (err) {
            console.error("Diary submit error:", err);
        }
    });
}

// Delete diary entries
async function deleteDiaryEntry(id) {
    if (!confirm("Delete this commute diary log?")) return;

    try {
        const response = await fetch(`/api/diary/${id}`, { method: 'DELETE' });
        const result = await response.json();
        if (result.status === 'success') {
            showToastNotification("Commute Diary entry deleted.", "warning");
            loadTravelDiaryLogs();
        }
    } catch (err) {
        console.error("Diary delete error:", err);
    }
}


// ==================== PROFILE & SETTINGS TAB ====================

// Update user profile info form binding
const profileForm = document.getElementById('profileUpdateForm');
if (profileForm) {
    profileForm.addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(profileForm);
        const payload = Object.fromEntries(formData.entries());

        try {
            const response = await fetch('/api/profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            
            if (result.status === 'success') {
                showToastNotification("User Profile details updated!", "success");
                
                // Update elements in DOM
                document.getElementById('sidebarName').innerText = payload.name;
                document.getElementById('profileNameDisplay').innerText = payload.name;
                if (payload.photo_url) {
                    document.getElementById('sidebarAvatar').src = payload.photo_url;
                }
            } else {
                alert(result.message || "Profile update failed.");
            }
        } catch (err) {
            console.error("Profile submit error:", err);
        }
    });
}

// Settings form update theme, tracking accuracy level and notifications
const settingsForm = document.getElementById('settingsUpdateForm');
if (settingsForm) {
    settingsForm.addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(settingsForm);
        const payload = Object.fromEntries(formData.entries());
        payload.share_analytics = payload.share_analytics === 'on';
        payload.save_history = payload.save_history === 'on';

        try {
            const response = await fetch('/api/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            
            if (result.status === 'success') {
                showToastNotification("Platform Settings committed successfully!", "success");
                trackingAccuracy = payload.tracking_accuracy;
                userTheme = payload.theme;
                applyClientTheme(userTheme);
            }
        } catch (err) {
            console.error("Settings update error:", err);
        }
    });
}

function setThemeMode(mode) {
    document.getElementById('settingsThemeValue').value = mode;
    
    // Visual indicator active styling switcher
    document.querySelectorAll('.theme-btn').forEach(btn => {
        btn.className = "theme-btn py-3 rounded-xl border border-slate-800 bg-slate-900/40 text-xs font-bold text-slate-400 hover:border-slate-700 transition";
    });
    
    const activeBtn = document.getElementById(`themeBtn-${mode}`);
    if (activeBtn) {
        activeBtn.className = "theme-btn py-3 rounded-xl border border-cyan-400 bg-cyan-400/10 text-xs font-bold text-cyan-400 transition";
    }
}

function updateAccuracySelection(level) {
    document.querySelectorAll('[id^="accuracy-"]').forEach(card => {
        card.className = "cursor-pointer border border-slate-800 bg-slate-950/20 p-3 rounded-xl flex flex-col items-center text-center transition hover:border-slate-700";
        card.querySelector('span').className = "text-xs font-bold text-white";
    });

    const activeCard = document.getElementById(`accuracy-${level}-card`);
    if (activeCard) {
        activeCard.className = "cursor-pointer border border-cyan-400 bg-cyan-400/10 p-3 rounded-xl flex flex-col items-center text-center transition";
        activeCard.querySelector('span').className = "text-xs font-bold text-cyan-400";
    }
}

function applyClientTheme(theme) {
    const html = document.documentElement;
    if (theme === 'dark') {
        html.className = 'dark';
        document.body.className = "bg-[#020617] text-slate-100 min-h-screen relative overflow-x-hidden";
    } else if (theme === 'light') {
        html.className = 'light';
        document.body.className = "bg-slate-50 text-slate-900 min-h-screen relative overflow-x-hidden";
    } else {
        // System
        const matchesDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        html.className = matchesDark ? 'dark' : 'light';
        document.body.className = matchesDark 
            ? "bg-[#020617] text-slate-100 min-h-screen relative overflow-x-hidden" 
            : "bg-slate-50 text-slate-900 min-h-screen relative overflow-x-hidden";
    }
    
    // Invalidate map styles
    if (mainMap) mainMap.invalidateSize();
    if (trackingMap) trackingMap.invalidateSize();
}

// Initial theme rendering load
document.addEventListener("DOMContentLoaded", () => {
    applyClientTheme(userTheme);
    setThemeMode(userTheme);
    updateAccuracySelection(trackingAccuracy);
});

// Delete account action
async function deleteAccountTrigger() {
    if (!confirm("⚠️ CAUTION: Deleting your account will remove all location histories, place logs, and profile records permanently. This action is irreversible.\n\nAre you sure you want to proceed?")) return;

    try {
        const response = await fetch('/api/delete_account', { method: 'POST' });
        const result = await response.json();
        if (result.status === 'success') {
            alert("Account deleted. Redirecting to login...");
            window.location.href = '/login';
        }
    } catch (err) {
        console.error("Account deletion failed:", err);
    }
}


// ==================== FLOATING CHAT ASSISTANT LOGIC ====================

function toggleChatAssistant() {
    const win = document.getElementById('chatAssistantWindow');
    if (win) {
        win.classList.toggle('hidden');
    }
}

// Submits chatbot prompts dynamically
async function sendChatPrompt(text) {
    document.getElementById('chatInputText').value = text;
    const mockEvent = { preventDefault: () => {} };
    handleChatSubmit(mockEvent);
}

async function handleChatSubmit(event) {
    event.preventDefault();
    const input = document.getElementById('chatInputText');
    const logs = document.getElementById('chatMsgLogs');
    const promptText = input.value.trim();
    if (!promptText) return;

    // Append User message
    appendChatBubble(promptText, 'user');
    input.value = '';
    
    // Append Loading bubble
    const loadingId = 'loading-' + Date.now();
    appendChatBubble('Thinking...', 'assistant', loadingId);

    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: promptText })
        });
        const result = await response.json();
        
        // Remove loading bubble and append result
        document.getElementById(loadingId).remove();
        appendChatBubble(result.reply, 'assistant');

    } catch (err) {
        document.getElementById(loadingId).remove();
        appendChatBubble("Sorry, I'm experiencing troubles connecting to the AI services right now.", 'assistant');
        console.error("Chat service error:", err);
    }
}

function appendChatBubble(text, sender, id = null) {
    const logs = document.getElementById('chatMsgLogs');
    if (!logs) return;

    const div = document.createElement('div');
    if (id) div.id = id;
    
    if (sender === 'user') {
        div.className = 'p-3 bg-cyan-400 text-slate-950 rounded-2xl max-w-[85%] ml-auto font-semibold leading-relaxed animate-fadeIn';
    } else {
        div.className = 'p-3 bg-slate-900 border border-slate-850 rounded-2xl max-w-[85%] mr-auto text-slate-300 leading-relaxed animate-fadeIn';
    }
    div.innerText = text;
    logs.appendChild(div);
    
    // Auto scroll chat to bottom
    logs.scrollTop = logs.scrollHeight;
}

// Google Takeout upload loader handling
function handleTakeoutUpload(input) {
    const file = input.files[0];
    if (!file) return;

    const progress = document.getElementById('takeoutProgress');
    if (progress) progress.classList.remove('hidden');

    const form = document.getElementById('takeoutForm');
    const formData = new FormData(form);

    fetch('/upload_google_data', {
        method: 'POST',
        body: formData
    })
    .then(res => res.json())
    .then(data => {
        if (progress) progress.classList.add('hidden');
        if (data.status === 'success') {
            showToastNotification(data.message, 'success');
            setTimeout(() => {
                window.location.reload();
            }, 2000);
        } else {
            showToastNotification(data.message || "Import failed.", 'warning');
        }
    })
    .catch(err => {
        if (progress) progress.classList.add('hidden');
        console.error("Google takeout upload failed:", err);
        showToastNotification("Takeout file upload failed.", 'warning');
    });
}
