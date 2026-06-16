// static/js/services/ui.js
// JourneyIQ AI UI and CRUD Orchestrator ES Module
import { db, doc, setDoc, auth } from "../firebase/app.js";
import { toasts } from "../components/toasts.js";
import { mainMap, trackingMap, drawPathsAndHeatmaps, setupReplaySlider, calculateDistance } from "../maps/map-renderer.js";
import { drawAnalyticsCharts } from "../analytics/charts.js";
import { timelineFilterDate } from "../timeline/renderer.js";

// Sidebar toggle for mobile responsive layouts
export function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    if (!sidebar || !backdrop) return;
    
    sidebar.classList.toggle('-translate-x-full');
    backdrop.classList.toggle('hidden');
}

// Tab Switching Routing Controller
export function switchTab(tabId) {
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
    const activeBtn = Array.from(document.querySelectorAll('.nav-item')).find(btn => {
        const onClickAttr = btn.getAttribute('onclick') || '';
        return onClickAttr.includes(tabId);
    });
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
        renderPlacesCards(window.rawPlaces || []);
    }
    
    // Close sidebar on mobile after choosing tab
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('-translate-x-full')) {
        toggleSidebar();
    }
}

// Quick tracking header toggle indicator
export function toggleQuickTracking() {
    switchTab('tracking');
}

// Fetch all initial coordinates, places, and trips from endpoints
export async function fetchInitialData() {
    try {
        const response = await fetch('/api/dashboard');
        const data = await response.json();
        
        window.rawLocations = data.locations || [];
        window.rawPlaces = data.places || [];
        window.rawTrips = data.trips || [];
        
        window.rawDailyDistance = data.analytics.daily_distance || {};
        window.rawModeCounts = data.analytics.mode_counts || {};
        window.rawHourlyCounts = data.analytics.hourly_counts || {};
        
        // Save analytics globally for lazy loading
        window.lastFetchedAnalytics = data.analytics;

        // 1. Draw Paths & Heatmaps on Maps
        drawPathsAndHeatmaps();

        // 2. Render Charts - Lazy loaded ONLY if Analytics section is active
        const activeSection = document.querySelector('.tab-content:not(.hidden)');
        if (activeSection && activeSection.id === 'section-analytics') {
            drawAnalyticsCharts(data.analytics);
        }

        // 3. Render Places Cards
        renderPlacesCards(window.rawPlaces);

        // 4. Update Dashboard Stats Summary
        updateDashboardSummary(data);

        // 5. Setup Journey Replay Slider limits
        setupReplaySlider();

        // 6. Fetch Weather for latest location or default Nagpur
        let weatherLat = 21.1458;
        let weatherLng = 79.0882;
        if (window.rawLocations.length > 0) {
            const latest = window.rawLocations[window.rawLocations.length - 1];
            weatherLat = latest.lat;
            weatherLng = latest.lng;
        }
        fetchWeatherStatus(weatherLat, weatherLng);

        // 7. Load Achievements Badges
        updateAchievementsBadges();

        // 8. Load Travel Diary logs
        loadTravelDiaryLogs();
        
        // 9. Load Timeline History
        timelineFilterDate('today');

        // 10. Sync predictions and user data to Firebase Firestore
        if (auth.currentUser) {
            // Sync prediction doc
            setDoc(doc(db, "predictions", auth.currentUser.uid), {
                uid: auth.currentUser.uid,
                predictedDestination: data.prediction.label,
                confidence: data.prediction.confidence,
                recommendedRoute: "Expressway (Fastest)",
                createdAt: new Date().toISOString()
            }).catch(e => console.error("Firestore predictions sync error:", e));

            // Sync user profile document
            setDoc(doc(db, "users", auth.currentUser.uid), {
                uid: auth.currentUser.uid,
                name: document.getElementById('sidebarName') ? document.getElementById('sidebarName').innerText : window.USER_EMAIL.split('@')[0],
                email: window.USER_EMAIL,
                photoURL: document.getElementById('sidebarAvatar') ? document.getElementById('sidebarAvatar').src : '',
                theme: window.userTheme,
                joinedAt: new Date().toISOString()
            }, { merge: true }).catch(e => console.error("Firestore user doc sync error:", e));
        }

    } catch (err) {
        console.error("Error fetching initial dashboard data:", err);
    }
}

// Render place cards with Unsplash category images
export function renderPlacesCards(places) {
    const grid = document.getElementById('placeCardsGrid');
    if (!grid) return;

    if (places.length === 0) {
        grid.innerHTML = '<p class="text-xs text-slate-500 py-4 col-span-2">No saved places found yet. Add places manually or use scan stay points.</p>';
        return;
    }

    // Category thumbnail images mapping
    const categoryImages = {
        home: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=300&q=80',
        college: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=300&q=80',
        work: 'https://images.unsplash.com/photo-1497215728101-856f4ea42174?auto=format&fit=crop&w=300&q=80',
        cafe: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=300&q=80',
        gym: 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?auto=format&fit=crop&w=300&q=80',
        pin: 'https://images.unsplash.com/photo-1524661135-423995f22d0b?auto=format&fit=crop&w=300&q=80'
    };

    grid.innerHTML = places.map(place => {
        const image = categoryImages[place.icon_type] || categoryImages.pin;
        return `
            <div class="bg-slate-950/40 border border-slate-800 rounded-3xl overflow-hidden hover:border-cyan-400/40 transition">
                <img src="${image}" class="h-28 w-full object-cover border-b border-slate-800" alt="${place.name}">
                <div class="p-4">
                    <div class="flex justify-between items-center mb-1">
                        <h4 class="font-bold text-white">${place.name}</h4>
                        <span class="text-[9px] px-2 py-0.5 bg-slate-900 border border-slate-800 text-slate-400 rounded-full font-black uppercase">${place.icon_type}</span>
                    </div>
                    <p class="text-[10px] text-slate-500">Lat: ${place.lat.toFixed(4)}, Lng: ${place.lng.toFixed(4)}</p>
                    <div class="mt-4 flex justify-between items-center text-xs font-semibold text-slate-400">
                        <span>Visits: ${(window.rawTrips || []).filter(t => t.end_place_id === place.id).length} times</span>
                        <button onclick="deleteSavedPlace(${place.id})" class="text-[10px] text-red-400 hover:text-red-300">Delete</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

export function updateDashboardSummary(data) {
    if (window.rawLocations && window.rawLocations.length > 0) {
        const latest = window.rawLocations[window.rawLocations.length - 1];
        const dashLoc = document.getElementById('dashLoc');
        if (dashLoc) dashLoc.innerText = `${latest.lat.toFixed(4)}, ${latest.lng.toFixed(4)}`;
        const dashActivity = document.getElementById('dashActivity');
        if (dashActivity) dashActivity.innerText = latest.mode || "Stationary";
    } else {
        const dashLoc = document.getElementById('dashLoc');
        if (dashLoc) dashLoc.innerText = "Nagpur, IN";
    }

    const distDisplay = document.getElementById('dashDist');
    if (distDisplay) {
        distDisplay.innerText = `${data.analytics.total_distance.toFixed(1)} km`;
    }
}

// Fetch live weather coordinates using free Open-Meteo API
export async function fetchWeatherStatus(lat, lng) {
    try {
        const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true`);
        const result = await response.json();
        const cw = result.current_weather;
        if (cw) {
            const temp = Math.round(cw.temperature);
            const wCode = cw.weathercode;
            
            // Map open-meteo weathercodes to text
            let condition = "Clear";
            if (wCode >= 1 && wCode <= 3) condition = "Partly Cloudy";
            else if (wCode >= 45 && wCode <= 48) condition = "Foggy";
            else if (wCode >= 51 && wCode <= 67) condition = "Rainy";
            else if (wCode >= 71 && wCode <= 77) condition = "Snowy";
            else if (wCode >= 80 && wCode <= 82) condition = "Showers";
            else if (wCode >= 95 && wCode <= 99) condition = "Thunderstorm";

            const weatherDisplay = `${temp}°C ${condition}`;
            const weatherEl = document.getElementById('dashWeather');
            if (weatherEl) weatherEl.innerText = weatherDisplay;
        }
    } catch (err) {
        console.error("Error fetching live open-meteo weather:", err);
        const weatherEl = document.getElementById('dashWeather');
        if (weatherEl) weatherEl.innerText = "26°C Clear";
    }
}

// Achievements Badge Shelf Lock/Unlock States
export function updateAchievementsBadges() {
    const tripCount = window.TRIP_COUNT || 0;
    const totalDistance = window.TOTAL_DISTANCE || 0;
    const placeCount = window.PLACE_COUNT || 0;
    const rawLocations = window.rawLocations || [];

    const hasJourney = tripCount > 0;
    const hasDistance = totalDistance >= 100.0;
    const hasExplorer = placeCount >= 5;
    const hasStreak = rawLocations.length >= 30; // Approximation

    // Badge 1: First Journey
    toggleBadgeUI('first-journey', hasJourney);
    // Badge 2: 100 km Traveled
    toggleBadgeUI('100km', hasDistance);
    // Badge 3: Explorer Badge
    toggleBadgeUI('explorer', hasExplorer);
    // Badge 4: Streak Badge
    toggleBadgeUI('streak', hasStreak);

    // Update Progress Bars
    const distPct = Math.min(100, (totalDistance / 100) * 100);
    const placePct = Math.min(100, (placeCount / 5) * 100);

    const distText = document.getElementById('milestoneDistanceText');
    if (distText) distText.innerText = `${totalDistance.toFixed(1)} / 100 km`;
    const distBar = document.getElementById('milestoneDistanceBar');
    if (distBar) distBar.style.width = `${distPct}%`;

    const placesText = document.getElementById('milestonePlacesText');
    if (placesText) placesText.innerText = `${placeCount} / 5 places`;
    const placesBar = document.getElementById('milestonePlacesBar');
    if (placesBar) placesBar.style.width = `${placePct}%`;
}

export function toggleBadgeUI(id, unlocked) {
    const card = document.getElementById(`badge-${id}`);
    const status = document.getElementById(`status-${id}`);
    if (!card || !status) return;

    const badgeIcon = card.querySelector('.h-16');
    if (!badgeIcon) return;

    if (unlocked) {
        badgeIcon.className = 'h-16 w-16 bg-cyan-400/10 text-cyan-400 border border-cyan-400/30 rounded-full flex items-center justify-center text-3xl mb-4 font-black';
        badgeIcon.classList.remove('opacity-50');
        status.innerText = "Unlocked";
        status.className = "mt-4 text-[10px] font-black uppercase text-cyan-400 bg-cyan-400/10 border border-cyan-400/20 px-2.5 py-0.5 rounded-full";
    } else {
        badgeIcon.className = 'h-16 w-16 bg-slate-800 text-slate-600 border border-slate-700/60 rounded-full flex items-center justify-center text-3xl mb-4 opacity-50';
        status.innerText = "Locked";
        status.className = "mt-4 text-[10px] font-black uppercase text-slate-500 bg-slate-900 border border-slate-800 px-2.5 py-0.5 rounded-full";
    }
}

// Save cluster recommendation discovered via DBSCAN
export async function saveClusteredPlace(lat, lng, defaultName) {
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
            toasts.show("Registered discovered cluster spot!", "success");
            
            // Sync to Firebase Firestore places collection
            if (auth.currentUser) {
                const addDoc = (await import("../firebase/app.js")).addDoc;
                const collection = (await import("../firebase/app.js")).collection;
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

            fetchInitialData();
        } else {
            toasts.show("Could not register cluster stay.", "error");
        }
    } catch (err) {
        console.error("DBSCAN Save cluster spot error:", err);
    }
}

// Delete Places card
export async function deleteSavedPlace(placeId) {
    if (!confirm("Are you sure you want to delete this saved place card?")) return;

    try {
        const response = await fetch(`/places/${placeId}`, {
            method: 'DELETE'
        });
        const result = await response.json();
        if (result.status === 'success') {
            toasts.show("Saved place card deleted.", "warning");
            fetchInitialData();
        } else {
            toasts.show("Could not delete place.", "error");
        }
    } catch (error) {
        console.error("Delete place error:", error);
    }
}

// Auto detect places trigger DBSCAN
export function autoDetectPlaces() {
    toasts.show("Analyzing coordinate density clusters...", "success");
    fetch('/places/autodetect', { method: 'POST' })
        .then(response => response.json())
        .then(data => {
            if (data.status !== 'success') {
                throw new Error(data.message || 'Could not discover stay points.');
            }
            toasts.show(`DBSCAN algorithm identified ${data.created} spot clusters!`, 'success');
            setTimeout(() => {
                window.location.reload();
            }, 1500);
        })
        .catch(err => toasts.show(err.message, "error"));
}

// Load Diary entries list
export async function loadTravelDiaryLogs() {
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

// Delete diary entries
export async function deleteDiaryEntry(id) {
    if (!confirm("Delete this commute diary log?")) return;

    try {
        const response = await fetch(`/api/diary/${id}`, { method: 'DELETE' });
        const result = await response.json();
        if (result.status === 'success') {
            toasts.show("Commute Diary entry deleted.", "warning");
            loadTravelDiaryLogs();
        }
    } catch (err) {
        console.error("Diary delete error:", err);
    }
}

// Delete account action
export async function deleteAccountTrigger() {
    if (!confirm("⚠️ CAUTION: Deleting your account will remove all location histories, place logs, and profile records permanently. This action is irreversible.\n\nAre you sure you want to proceed?")) return;

    try {
        const response = await fetch('/api/delete_account', { method: 'POST' });
        const result = await response.json();
        if (result.status === 'success') {
            toasts.show("Account deleted successfully.", "warning");
            setTimeout(() => {
                window.location.href = '/login';
            }, 1000);
        }
    } catch (err) {
        console.error("Account deletion failed:", err);
    }
}

// Floating chat assistant logic
export function toggleChatAssistant() {
    const win = document.getElementById('chatAssistantWindow');
    if (win) {
        win.classList.toggle('hidden');
    }
}

// Submits chatbot prompts dynamically
export async function sendChatPrompt(text) {
    const input = document.getElementById('chatInputText');
    if (input) input.value = text;
    const mockEvent = { preventDefault: () => {} };
    handleChatSubmit(mockEvent);
}

export async function handleChatSubmit(event) {
    event.preventDefault();
    const input = document.getElementById('chatInputText');
    const logs = document.getElementById('chatMsgLogs');
    if (!input || !logs) return;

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
        const loadBubble = document.getElementById(loadingId);
        if (loadBubble) loadBubble.remove();
        appendChatBubble(result.reply, 'assistant');

    } catch (err) {
        const loadBubble = document.getElementById(loadingId);
        if (loadBubble) loadBubble.remove();
        appendChatBubble("Sorry, I'm experiencing troubles connecting to the AI services right now.", 'assistant');
        console.error("Chat service error:", err);
    }
}

export function appendChatBubble(text, sender, id = null) {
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
export function handleTakeoutUpload(input) {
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
            toasts.show(data.message, 'success');
            setTimeout(() => {
                window.location.reload();
            }, 2000);
        } else {
            toasts.show(data.message || "Import failed.", 'warning');
        }
    })
    .catch(err => {
        if (progress) progress.classList.add('hidden');
        console.error("Google takeout upload failed:", err);
        toasts.show("Takeout file upload failed.", 'warning');
    });
}

// Visual indicator theme/accuracy setting bindings
export function setThemeMode(mode) {
    const settingsVal = document.getElementById('settingsThemeValue');
    if (settingsVal) settingsVal.value = mode;
    
    // Visual indicator active styling switcher
    document.querySelectorAll('.theme-btn').forEach(btn => {
        btn.className = "theme-btn py-3 rounded-xl border border-slate-800 bg-slate-900/40 text-xs font-bold text-slate-400 hover:border-slate-700 transition";
    });
    
    const activeBtn = document.getElementById(`themeBtn-${mode}`);
    if (activeBtn) {
        activeBtn.className = "theme-btn py-3 rounded-xl border border-cyan-400 bg-cyan-400/10 text-xs font-bold text-cyan-400 transition";
    }
}

export function updateAccuracySelection(level) {
    document.querySelectorAll('[id^="accuracy-"]').forEach(card => {
        card.className = "cursor-pointer border border-slate-800 bg-slate-950/20 p-3 rounded-xl flex flex-col items-center text-center transition hover:border-slate-700";
        const titleSpan = card.querySelector('span');
        if (titleSpan) titleSpan.className = "text-xs font-bold text-white";
    });

    const activeCard = document.getElementById(`accuracy-${level}-card`);
    if (activeCard) {
        activeCard.className = "cursor-pointer border border-cyan-400 bg-cyan-400/10 p-3 rounded-xl flex flex-col items-center text-center transition";
        const activeSpan = activeCard.querySelector('span');
        if (activeSpan) activeSpan.className = "text-xs font-bold text-cyan-400";
    }
}

export function applyClientTheme(theme) {
    const html = document.documentElement;
    if (theme === 'dark') {
        html.className = 'dark';
        document.body.className = "bg-[#020617] text-slate-100 min-h-screen relative overflow-x-hidden";
    } else if (theme === 'light') {
        html.className = 'light';
        document.body.className = "bg-slate-50 text-slate-900 min-h-screen relative overflow-x-hidden";
    } else {
        // System preference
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

// Bind to window for general availability across templates
window.toggleSidebar = toggleSidebar;
window.switchTab = switchTab;
window.toggleQuickTracking = toggleQuickTracking;
window.fetchInitialData = fetchInitialData;
window.renderPlacesCards = renderPlacesCards;
window.updateDashboardSummary = updateDashboardSummary;
window.fetchWeatherStatus = fetchWeatherStatus;
window.updateAchievementsBadges = updateAchievementsBadges;
window.toggleBadgeUI = toggleBadgeUI;
window.saveClusteredPlace = saveClusteredPlace;
window.deleteSavedPlace = deleteSavedPlace;
window.autoDetectPlaces = autoDetectPlaces;
window.loadTravelDiaryLogs = loadTravelDiaryLogs;
window.deleteDiaryEntry = deleteDiaryEntry;
window.deleteAccountTrigger = deleteAccountTrigger;
window.toggleChatAssistant = toggleChatAssistant;
window.sendChatPrompt = sendChatPrompt;
window.handleChatSubmit = handleChatSubmit;
window.handleTakeoutUpload = handleTakeoutUpload;
window.setThemeMode = setThemeMode;
window.updateAccuracySelection = updateAccuracySelection;
window.applyClientTheme = applyClientTheme;

// Setup Forms listener when DOM loads
document.addEventListener("DOMContentLoaded", () => {
    const isDashboard = window.location.pathname.includes("/dashboard");
    if (!isDashboard) return;

    // Apply initial settings
    applyClientTheme(window.userTheme || 'dark');
    setThemeMode(window.userTheme || 'dark');
    updateAccuracySelection(window.trackingAccuracy || 'balanced');

    // Add Places manual save form listener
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
                
                toasts.show(`Saved place: "${payload.name}" successfully!`, 'success');
                placesForm.reset();
                
                // Sync to Firebase Firestore places collection
                if (auth.currentUser) {
                    const addDoc = (await import("../firebase/app.js")).addDoc;
                    const collection = (await import("../firebase/app.js")).collection;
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

                // Reload layout data
                fetchInitialData();

            } catch (err) {
                toasts.show(err.message, 'error');
            }
        });
    }

    // Diary manual save form listener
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
                    toasts.show("Commute Diary entry logged!", "success");
                    diaryForm.reset();
                    loadTravelDiaryLogs();
                } else {
                    toasts.show("Error writing diary log.", "error");
                }
            } catch (err) {
                console.error("Diary submit error:", err);
            }
        });
    }

    // Profile details form listener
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
                    toasts.show("User Profile details updated!", "success");
                    
                    // Update elements in DOM
                    const sbName = document.getElementById('sidebarName');
                    if (sbName) sbName.innerText = payload.name;
                    const prName = document.getElementById('profileNameDisplay');
                    if (prName) prName.innerText = payload.name;
                    if (payload.photo_url) {
                        const sbAvatar = document.getElementById('sidebarAvatar');
                        if (sbAvatar) sbAvatar.src = payload.photo_url;
                    }
                } else {
                    toasts.show(result.message || "Profile update failed.", "error");
                }
            } catch (err) {
                console.error("Profile submit error:", err);
            }
        });
    }

    // Platform settings form listener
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
                    toasts.show("Platform Settings committed successfully!", "success");
                    window.trackingAccuracy = payload.tracking_accuracy;
                    window.userTheme = payload.theme;
                    applyClientTheme(window.userTheme);
                }
            } catch (err) {
                console.error("Settings update error:", err);
            }
        });
    }

    // Auto load data on load
    fetchInitialData();
});
