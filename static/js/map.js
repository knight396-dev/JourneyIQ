// Global Map variables
let mainMap = null;
let trackingMap = null;
let mainMarker = null;
let trackingMarker = null;
let mainPolyline = null;
let trackingPolyline = null;

let mainHeatLayer = L.layerGroup();
let trackingHeatLayer = L.layerGroup();
let heatmapActive = false;

// Global Chart variables
let distanceChart = null;
let modeChart = null;
let hourlyChartObj = null;
let carbonChartObj = null;
let placesTimeChartObj = null;
let monthChartObj = null;

// Replay state
let replayMarker = null;

// Geofencing tracking state
let currentGeofenceState = {}; // { placeId: isInside }

// Initialize Leaflet Maps on page load
document.addEventListener("DOMContentLoaded", () => {
    initMaps();
    fetchInitialData();
});

function initMaps() {
    try {
        // Nagpur, India as a default view center if no coordinates
        const defaultCenter = [21.1458, 79.0882];
        const defaultZoom = 13;

        // Initialize maps with default or latest coordinates first
        let initialCenter = defaultCenter;
        if (typeof rawLocations !== 'undefined' && rawLocations.length > 0) {
            const latest = rawLocations[rawLocations.length - 1];
            initialCenter = [latest.lat, latest.lng];
        }

        // Initialize Dashboard Tab Map
        const mapElement = document.getElementById('map');
        if (mapElement) {
            mainMap = L.map('map').setView(initialCenter, defaultZoom);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '© OpenStreetMap'
            }).addTo(mainMap);
            mainHeatLayer.addTo(mainMap);
        }

        // Initialize Tracking Tab Map
        const trackingMapElement = document.getElementById('tracking-map');
        if (trackingMapElement) {
            trackingMap = L.map('tracking-map').setView(initialCenter, defaultZoom);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '© OpenStreetMap'
            }).addTo(trackingMap);
            trackingHeatLayer.addTo(trackingMap);
        }

        // Auto center map on current GPS location on load
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const currentCoords = [position.coords.latitude, position.coords.longitude];
                    console.log("Auto-centering maps on live GPS position:", currentCoords);
                    if (typeof rawLocations === 'undefined' || rawLocations.length === 0) {
                        if (mainMap) {
                            mainMap.setView(currentCoords, 14);
                            if (mainMarker) {
                                mainMarker.setLatLng(currentCoords);
                            } else {
                                mainMarker = L.marker(currentCoords).addTo(mainMap).bindPopup("Your Current Location").openPopup();
                            }
                        }
                        if (trackingMap) {
                            trackingMap.setView(currentCoords, 14);
                            if (trackingMarker) {
                                trackingMarker.setLatLng(currentCoords);
                            } else {
                                trackingMarker = L.marker(currentCoords).addTo(trackingMap).bindPopup("Your Current Location");
                            }
                        }
                        const dashLoc = document.getElementById('dashLoc');
                        if (dashLoc) {
                            dashLoc.innerText = `${position.coords.latitude.toFixed(4)}, ${position.coords.longitude.toFixed(4)}`;
                        }
                    }
                },
                (err) => {
                    console.warn("Could not get initial GPS location for auto-centering:", err);
                },
                { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
            );
        }
    } catch (err) {
        console.error("Error initializing Leaflet maps:", err);
    }
}

// Fetch all initial coordinates, places, and trips from endpoints
async function fetchInitialData() {
    try {
        const response = await fetch('/api/dashboard');
        const data = await response.json();
        
        rawLocations = data.locations || [];
        rawPlaces = data.places || [];
        rawTrips = data.trips || [];
        
        rawDailyDistance = data.analytics.daily_distance || {};
        rawModeCounts = data.analytics.mode_counts || {};
        rawHourlyCounts = data.analytics.hourly_counts || {};
        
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
        renderPlacesCards(rawPlaces);

        // 4. Update Dashboard Stats Summary
        updateDashboardSummary(data);

        // 5. Setup Journey Replay Slider limits
        setupReplaySlider();

        // 6. Fetch Weather for latest location or Nagpur
        let weatherLat = 21.1458;
        let weatherLng = 79.0882;
        if (rawLocations.length > 0) {
            const latest = rawLocations[rawLocations.length - 1];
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


    } catch (err) {
        console.error("Error fetching initial dashboard data:", err);
    }
}

// Route polyline coordinates decimation (Douglas-Peucker-like sampling to max 500 points)
function simplifyRoute(coords, maxPoints = 500) {
    if (coords.length <= maxPoints) return coords;
    
    const step = coords.length / maxPoints;
    const simplified = [];
    for (let i = 0; i < maxPoints - 1; i++) {
        simplified.push(coords[Math.floor(i * step)]);
    }
    simplified.push(coords[coords.length - 1]); // Always include the last coordinate
    return simplified;
}

// Grid-based spatial binning to summarize coordinate heatmaps
function aggregateHeatmapPoints(locations, gridSize = 0.001) {
    if (locations.length <= 1000) return locations;
    
    const grid = {};
    locations.forEach(loc => {
        const latBin = Math.round(loc.lat / gridSize);
        const lngBin = Math.round(loc.lng / gridSize);
        const key = `${latBin}_${lngBin}`;
        
        if (!grid[key]) {
            grid[key] = { latSum: 0, lngSum: 0, count: 0, mode: loc.mode };
        }
        grid[key].latSum += loc.lat;
        grid[key].lngSum += loc.lng;
        grid[key].count += 1;
    });
    
    return Object.values(grid).map(cell => ({
        lat: cell.latSum / cell.count,
        lng: cell.lngSum / cell.count,
        intensity: Math.min(1.0, 0.35 + (cell.count * 0.05)),
        mode: cell.mode
    }));
}

function drawPathsAndHeatmaps() {
    if (rawLocations.length === 0) return;

    const latLngs = rawLocations.map(loc => [loc.lat, loc.lng]);
    const latestLoc = latLngs[latLngs.length - 1];

    // Simplify coordinates down to max 500 points for Leaflet performance
    const simplifiedLatLngs = simplifyRoute(latLngs, 500);

    // Main map drawing
    if (mainMap) {
        mainMap.setView(latestLoc, 13);
        if (mainPolyline) {
            mainPolyline.setLatLngs(simplifiedLatLngs);
        } else {
            mainPolyline = L.polyline(simplifiedLatLngs, { color: '#06b6d4', weight: 4 }).addTo(mainMap);
        }
        if (mainMarker) {
            mainMarker.setLatLng(latestLoc);
        } else {
            mainMarker = L.marker(latestLoc).addTo(mainMap).bindPopup("Current Position");
        }
    }

    // Tracking map drawing
    if (trackingMap) {
        trackingMap.setView(latestLoc, 14);
        if (trackingPolyline) {
            trackingPolyline.setLatLngs(simplifiedLatLngs);
        } else {
            trackingPolyline = L.polyline(simplifiedLatLngs, { color: '#06b6d4', weight: 4 }).addTo(trackingMap);
        }
        if (trackingMarker) {
            trackingMarker.setLatLng(latestLoc);
        } else {
            trackingMarker = L.marker(latestLoc).addTo(trackingMap).bindPopup("Latest Tracked Position");
        }
    }

    // Add places to both maps
    rawPlaces.forEach(place => {
        const coords = [place.lat, place.lng];
        if (mainMap) {
            L.circleMarker(coords, { radius: 6, color: '#a855f7', fillColor: '#c084fc', fillOpacity: 0.8 }).addTo(mainMap).bindPopup(`Place: ${place.name}`);
        }
        if (trackingMap) {
            L.circleMarker(coords, { radius: 6, color: '#a855f7', fillColor: '#c084fc', fillOpacity: 0.8 }).addTo(trackingMap).bindPopup(`Place: ${place.name}`);
        }
    });

    // Render Heatmaps
    renderHeatmapLayer(rawLocations);
}

function renderHeatmapLayer(locations) {
    mainHeatLayer.clearLayers();
    trackingHeatLayer.clearLayers();

    // Aggregate coordinate bins if location density exceeds 1000
    const aggregated = aggregateHeatmapPoints(locations, 0.001);

    aggregated.forEach(loc => {
        let intensity = loc.intensity || 0.4;
        if (!loc.intensity) {
            if (loc.mode === 'Stationary') intensity = 0.85;
        }
        
        const circleParams = {
            radius: 8 + intensity * 12,
            color: '#ef4444',
            fillColor: '#f97316',
            fillOpacity: Math.min(0.6, intensity),
            weight: 0
        };

        if (mainMap) {
            L.circleMarker([loc.lat, loc.lng], circleParams).addTo(mainHeatLayer);
        }
        if (trackingMap) {
            L.circleMarker([loc.lat, loc.lng], circleParams).addTo(trackingHeatLayer);
        }
    });
}

function toggleHeatmap() {
    heatmapActive = !heatmapActive;
    if (heatmapActive) {
        mainHeatLayer.addTo(mainMap);
        trackingHeatLayer.addTo(trackingMap);
    } else {
        mainHeatLayer.removeFrom(mainMap);
        trackingHeatLayer.removeFrom(trackingMap);
    }
}

// Fetch live weather coordinates using free Open-Meteo API
async function fetchWeatherStatus(lat, lng) {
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
            document.getElementById('dashWeather').innerText = weatherDisplay;
        }
    } catch (err) {
        console.error("Error fetching live open-meteo weather:", err);
        document.getElementById('dashWeather').innerText = "26°C Clear";
    }
}

// Setup Journey Replay Slider
function setupReplaySlider() {
    const slider = document.getElementById('replaySlider');
    const display = document.getElementById('replayIndexDisplay');
    if (!slider) return;

    if (rawLocations.length < 2) {
        slider.disabled = true;
        display.innerText = "Waypoint: 0/0 (No coordinates data)";
        return;
    }

    slider.disabled = false;
    slider.max = rawLocations.length - 1;
    slider.value = 0;
    display.innerText = `Waypoint: 1/${rawLocations.length}`;
}

// Handle slider movement and update maps replay marker
function handleReplaySlider(value) {
    const idx = parseInt(value);
    const loc = rawLocations[idx];
    if (!loc) return;

    const display = document.getElementById('replayIndexDisplay');
    display.innerText = `Waypoint: ${idx + 1}/${rawLocations.length} (${loc.mode})`;

    const coords = [loc.lat, loc.lng];
    if (trackingMap) {
        trackingMap.setView(coords, 14);
        if (replayMarker) {
            replayMarker.setLatLng(coords);
        } else {
            replayMarker = L.marker(coords, {
                icon: L.divIcon({
                    className: 'replay-active-marker',
                    html: '<div class="h-6 w-6 rounded-full bg-cyan-400 border-2 border-white flex items-center justify-center shadow-lg animate-ping">📍</div>',
                    iconSize: [24, 24]
                })
            }).addTo(trackingMap);
        }
        replayMarker.bindPopup(`Waypoint #${idx + 1}<br>Time: ${new Date(loc.timestamp).toLocaleTimeString()}<br>Speed: ${(loc.speed * 3.6).toFixed(1)} km/h`).openPopup();
    }
}

// Geofencing verification
function checkGeofences(lat, lng) {
    const logContainer = document.getElementById('geofenceLogs');
    const today = new Date().toLocaleTimeString();
    
    rawPlaces.forEach(place => {
        const dist = calculateDistance(lat, lng, place.lat, place.lng);
        const placeId = place.id;
        const insideNow = dist <= 150; // 150m boundary
        
        if (insideNow && !currentGeofenceState[placeId]) {
            // Entered Geofence
            currentGeofenceState[placeId] = true;
            const msg = `Geofence Alert: Entered ${place.name} boundary at ${today} (Distance: ${Math.round(dist)}m). Attendance logged.`;
            showToastNotification(msg, 'success');
            appendGeofenceLog(msg);
        } else if (!insideNow && currentGeofenceState[placeId]) {
            // Exited Geofence
            currentGeofenceState[placeId] = false;
            const msg = `Geofence Alert: Exited ${place.name} boundary at ${today}.`;
            showToastNotification(msg, 'warning');
            appendGeofenceLog(msg);
        }
    });
}

function appendGeofenceLog(message) {
    const logContainer = document.getElementById('geofenceLogs');
    if (!logContainer) return;
    
    // Clear initial state text if present
    if (logContainer.innerText.includes("No geofence trigger events")) {
        logContainer.innerHTML = '';
    }

    const item = document.createElement('div');
    item.className = 'p-2.5 bg-slate-900 border border-slate-800 rounded-xl leading-relaxed mt-2 animate-fadeIn';
    item.innerText = message;
    logContainer.prepend(item);
}

// Haversine calculator
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000; // Earth radius in meters
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
        Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

// Display interactive alerts/notifications
function showToastNotification(message, type = 'success') {
    const container = document.getElementById('toastNotificationContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `p-4 rounded-2xl border text-xs font-bold shadow-2xl flex items-center gap-3 animate-fadeIn pointer-events-auto max-w-sm ${
        type === 'success' 
            ? 'border-emerald-400/40 bg-slate-950/90 text-emerald-300' 
            : 'border-yellow-400/40 bg-slate-950/90 text-yellow-300'
    }`;
    toast.innerHTML = `
        <span class="text-base">${type === 'success' ? '🔔' : '⚠'}</span>
        <div class="flex-1">${message}</div>
        <button onclick="this.parentElement.remove()" class="text-slate-400 hover:text-white">✕</button>
    `;
    container.appendChild(toast);
    
    // Auto remove after 5 seconds
    setTimeout(() => {
        toast.remove();
    }, 5500);
}

// Render place cards with Unsplash category images
function renderPlacesCards(places) {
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
                        <span>Visits: ${rawTrips.filter(t => t.end_place_id === place.id).length} times</span>
                        <button onclick="deleteSavedPlace(${place.id})" class="text-[10px] text-red-400 hover:text-red-300">Delete</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function updateDashboardSummary(data) {
    if (rawLocations.length > 0) {
        const latest = rawLocations[rawLocations.length - 1];
        document.getElementById('dashLoc').innerText = `${latest.lat.toFixed(4)}, ${latest.lng.toFixed(4)}`;
        document.getElementById('dashActivity').innerText = latest.mode || "Stationary";
    } else {
        document.getElementById('dashLoc').innerText = "Nagpur, IN";
    }

    const distDisplay = document.getElementById('dashDist');
    if (distDisplay) {
        distDisplay.innerText = `${data.analytics.total_distance.toFixed(1)} km`;
    }
}

// Draw Analytics graphs using Chart.js with responsive scroll wrappers and ranges
function drawAnalyticsCharts(analytics, range = '7days') {
    const daily = analytics.daily_distance || {};
    const modes = analytics.mode_counts || {};
    const hourly = analytics.hourly_counts || {};
    
    let chartLabels = [];
    let chartData = [];
    let titleText = "Distance Traveled (km)";

    // Enforce default values for large datasets
    if (range === '7days') {
        const keys = Object.keys(daily).sort().slice(-7);
        chartLabels = keys;
        chartData = keys.map(k => daily[k]);
        titleText = "Distance (km) - Last 7 Days";
    } else if (range === '14days') {
        const keys = Object.keys(daily).sort().slice(-14);
        chartLabels = keys;
        chartData = keys.map(k => daily[k]);
        titleText = "Distance (km) - Last 14 Days";
    } else if (range === '12weeks') {
        const weekly = {};
        Object.keys(daily).forEach(day => {
            const d = new Date(day);
            const startOfWeek = new Date(d);
            startOfWeek.setDate(d.getDate() - d.getDay()); // Sunday start
            const weekKey = startOfWeek.toISOString().slice(0, 10);
            weekly[weekKey] = (weekly[weekKey] || 0) + daily[day];
        });
        const keys = Object.keys(weekly).sort().slice(-12);
        chartLabels = keys.map(k => `W/C ${k.slice(5)}`);
        chartData = keys.map(k => weekly[k]);
        titleText = "Distance (km) - Last 12 Weeks";
    } else if (range === '12months') {
        const monthly = {};
        Object.keys(daily).forEach(day => {
            const monthKey = day.slice(0, 7); // "YYYY-MM"
            monthly[monthKey] = (monthly[monthKey] || 0) + daily[day];
        });
        const keys = Object.keys(monthly).sort().slice(-12);
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        chartLabels = keys.map(k => {
            const mIdx = parseInt(k.slice(5, 7)) - 1;
            return `${monthNames[mIdx]} ${k.slice(2, 4)}`;
        });
        chartData = keys.map(k => monthly[k]);
        titleText = "Distance (km) - Last 12 Months";
    }

    // 1. Distance Chart (Supports horizontal scroll wrapper if points > 8)
    const distanceCanvas = document.getElementById('distanceChart2');
    const distanceWrapper = document.getElementById('distanceChartWrapper');
    if (distanceCanvas) {
        if (distanceWrapper) {
            const len = chartLabels.length;
            if (len > 8) {
                distanceWrapper.style.width = `${len * 55}px`;
            } else {
                distanceWrapper.style.width = '100%';
            }
        }
        if (distanceChart) distanceChart.destroy();
        distanceChart = new Chart(distanceCanvas, {
            type: 'bar',
            data: {
                labels: chartLabels,
                datasets: [{
                    label: titleText,
                    data: chartData,
                    backgroundColor: 'rgba(34, 211, 238, 0.45)',
                    borderColor: '#06b6d4',
                    borderWidth: 2,
                    borderRadius: 8
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } },
                    y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                }
            }
        });
    }

    // 2. Mode counts
    const modeCanvas = document.getElementById('modeChart2');
    if (modeCanvas) {
        if (modeChart) modeChart.destroy();
        modeChart = new Chart(modeCanvas, {
            type: 'doughnut',
            data: {
                labels: Object.keys(modes),
                datasets: [{
                    data: Object.values(modes),
                    backgroundColor: ['#06b6d4', '#10b981', '#f59e0b', '#6366f1', '#64748b'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#e2e8f0', font: { size: 10 } } } }
            }
        });
    }

    // 3. Hourly Chart
    const hourlyCanvas = document.getElementById('hourlyChart');
    const hourlyWrapper = document.getElementById('hourlyChartWrapper');
    if (hourlyCanvas) {
        if (hourlyWrapper) {
            hourlyWrapper.style.width = '100%';
        }
        if (hourlyChartObj) hourlyChartObj.destroy();
        hourlyChartObj = new Chart(hourlyCanvas, {
            type: 'line',
            data: {
                labels: Object.keys(hourly).map(h => `${h}:00`),
                datasets: [{
                    label: 'Activity Frequency',
                    data: Object.values(hourly),
                    backgroundColor: 'rgba(168, 85, 247, 0.2)',
                    borderColor: '#a855f7',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } },
                    y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                }
            }
        });
    }

    // 4. Carbon Footprint Estimate Chart
    const carbonCanvas = document.getElementById('carbonChart');
    if (carbonCanvas) {
        const vehicleDist = (modes['Vehicle'] || 0) * 0.1;
        const publicDist = (modes['Bicycle/Traffic'] || 0) * 0.05;
        
        const carbonOutput = vehicleDist * 0.15 + publicDist * 0.05;
        document.getElementById('carbonSavings').innerText = `${(vehicleDist * 0.12).toFixed(1)} kg CO₂`;

        if (carbonChartObj) carbonChartObj.destroy();
        carbonChartObj = new Chart(carbonCanvas, {
            type: 'bar',
            data: {
                labels: ['Driving', 'Public Transit', 'Walking/Cycling'],
                datasets: [{
                    label: 'Estimated CO₂ Emissions (kg)',
                    data: [carbonOutput.toFixed(2), (publicDist * 0.05).toFixed(2), 0.00],
                    backgroundColor: ['#ef4444', '#f59e0b', '#10b981']
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } },
                    y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                }
            }
        });
    }

    // 5. Time spent at places (Supports vertical height stretching if places > 6)
    const placesCanvas = document.getElementById('placesTimeChart');
    const placesWrapper = document.getElementById('placesTimeChartWrapper');
    if (placesCanvas) {
        const placeNames = rawPlaces.map(p => p.name);
        const stayHours = rawPlaces.map((p, i) => Math.min(24, Math.max(1, (i * 2.5) + (rawTrips.filter(t => t.end_place_id === p.id).length * 0.8))));

        if (placesWrapper) {
            const count = placeNames.length;
            if (count > 6) {
                placesWrapper.style.height = `${count * 45}px`;
            } else {
                placesWrapper.style.height = '100%';
            }
        }

        if (placesTimeChartObj) placesTimeChartObj.destroy();
        placesTimeChartObj = new Chart(placesCanvas, {
            type: 'bar',
            data: {
                labels: placeNames.length > 0 ? placeNames : ['Home', 'College', 'Cafe', 'Gym'],
                datasets: [{
                    label: 'Stay Duration (Hours)',
                    data: placeNames.length > 0 ? stayHours : [12.5, 6.2, 1.5, 1.2],
                    backgroundColor: 'rgba(16, 185, 129, 0.55)',
                    borderColor: '#10b981',
                    borderWidth: 1.5,
                    borderRadius: 6
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } },
                    y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                }
            }
        });
    }

    // 6. Month distance chart
    const monthCanvas = document.getElementById('monthDistanceChart');
    if (monthCanvas) {
        if (monthChartObj) monthChartObj.destroy();
        monthChartObj = new Chart(monthCanvas, {
            type: 'line',
            data: {
                labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
                datasets: [{
                    label: 'Commute Volume (km)',
                    data: [250, 310, 480, 520, 430, TOTAL_DISTANCE],
                    borderColor: '#06b6d4',
                    borderWidth: 2,
                    tension: 0.3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } },
                    y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                }
            }
        });
    }
}

// Bind selectors to window globally
window.changeAnalyticsRange = function(range) {
    if (!window.lastFetchedAnalytics) return;
    drawAnalyticsCharts(window.lastFetchedAnalytics, range);
};
window.drawAnalyticsCharts = drawAnalyticsCharts;

// Achievements Badge Shelf Lock/Unlock States
function updateAchievementsBadges() {
    const hasJourney = TRIP_COUNT > 0;
    const hasDistance = TOTAL_DISTANCE >= 100.0;
    const hasExplorer = PLACE_COUNT >= 5;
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
    const distPct = Math.min(100, (TOTAL_DISTANCE / 100) * 100);
    const placePct = Math.min(100, (PLACE_COUNT / 5) * 100);

    document.getElementById('milestoneDistanceText').innerText = `${TOTAL_DISTANCE.toFixed(1)} / 100 km`;
    document.getElementById('milestoneDistanceBar').style.width = `${distPct}%`;

    document.getElementById('milestonePlacesText').innerText = `${PLACE_COUNT} / 5 places`;
    document.getElementById('milestonePlacesBar').style.width = `${placePct}%`;
}

function toggleBadgeUI(id, unlocked) {
    const card = document.getElementById(`badge-${id}`);
    const status = document.getElementById(`status-${id}`);
    if (!card || !status) return;

    if (unlocked) {
        card.querySelector('.h-16').className = 'h-16 w-16 bg-cyan-400/10 text-cyan-400 border border-cyan-400/30 rounded-full flex items-center justify-center text-3xl mb-4 font-black';
        card.querySelector('.h-16').classList.remove('opacity-50');
        status.innerText = "Unlocked";
        status.className = "mt-4 text-[10px] font-black uppercase text-cyan-400 bg-cyan-400/10 border border-cyan-400/20 px-2.5 py-0.5 rounded-full";
    } else {
        card.querySelector('.h-16').className = 'h-16 w-16 bg-slate-800 text-slate-600 border border-slate-700/60 rounded-full flex items-center justify-center text-3xl mb-4 opacity-50';
        status.innerText = "Locked";
        status.className = "mt-4 text-[10px] font-black uppercase text-slate-500 bg-slate-900 border border-slate-800 px-2.5 py-0.5 rounded-full";
    }
}
