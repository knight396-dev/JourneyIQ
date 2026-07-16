// static/js/maps/map-renderer.js
// Leaflet Map layers renderer with decimation route polyline and grid heatmaps clustering
import { toasts } from "../components/toasts.js";

export let mainMap = null;
export let trackingMap = null;
let mainPolyline = null;
let trackingPolyline = null;
let mainMarker = null;
let trackingMarker = null;
let mainHeatLayer = typeof L !== 'undefined' ? L.layerGroup() : null;
let trackingHeatLayer = typeof L !== 'undefined' ? L.layerGroup() : null;
let heatmapActive = false;
let replayMarker = null;
let currentGeofenceState = {};

// Douglas-Peucker-like decimation to simplify coordinates to max 500 nodes
export function simplifyRoute(coords, maxPoints = 500) {
    if (coords.length <= maxPoints) return coords;
    
    const step = coords.length / maxPoints;
    const simplified = [];
    for (let i = 0; i < maxPoints - 1; i++) {
        simplified.push(coords[Math.floor(i * step)]);
    }
    simplified.push(coords[coords.length - 1]);
    return simplified;
}

// 2D geographic binning grid cluster for heatmaps (> 1000 markers)
export function aggregateHeatmapPoints(locations, gridSize = 0.001) {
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

export function initMaps() {
    if (typeof L === 'undefined') return;
    try {
        const defaultCenter = [21.1458, 79.0882];
        const defaultZoom = 13;

        // Initialize maps with default or latest coordinates first
        let initialCenter = defaultCenter;
        if (window.rawLocations && window.rawLocations.length > 0) {
            const latest = window.rawLocations[window.rawLocations.length - 1];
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
            if (mainHeatLayer) mainHeatLayer.addTo(mainMap);
        }

        // Initialize Tracking Tab Map
        const trackingMapElement = document.getElementById('tracking-map');
        if (trackingMapElement) {
            trackingMap = L.map('tracking-map').setView(initialCenter, defaultZoom);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '© OpenStreetMap'
            }).addTo(trackingMap);
            if (trackingHeatLayer) trackingHeatLayer.addTo(trackingMap);
        }

        // Auto center map on current GPS location on load
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const currentCoords = [position.coords.latitude, position.coords.longitude];
                    console.log("Auto-centering maps on live GPS position:", currentCoords);
                    if (!window.rawLocations || window.rawLocations.length === 0) {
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

export function drawPathsAndHeatmaps() {
    if (window.rawLocations.length === 0) return;

    const latLngs = window.rawLocations.map(loc => [loc.lat, loc.lng]);
    const latestLoc = latLngs[latLngs.length - 1];

    // Route polyline decimation down to max 500 points for Leaflet performance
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
    window.rawPlaces.forEach(place => {
        const coords = [place.lat, place.lng];
        if (mainMap) {
            L.circleMarker(coords, { radius: 6, color: '#a855f7', fillColor: '#c084fc', fillOpacity: 0.8 }).addTo(mainMap).bindPopup(`Place: ${place.name}`);
        }
        if (trackingMap) {
            L.circleMarker(coords, { radius: 6, color: '#a855f7', fillColor: '#c084fc', fillOpacity: 0.8 }).addTo(trackingMap).bindPopup(`Place: ${place.name}`);
        }
    });

    // Render Heatmaps
    renderHeatmapLayer(window.rawLocations);
}

export function renderHeatmapLayer(locations) {
    if (mainHeatLayer) mainHeatLayer.clearLayers();
    if (trackingHeatLayer) trackingHeatLayer.clearLayers();

    // Summarize coordinate density if locations exceed 1000 points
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

        if (mainMap && mainHeatLayer) {
            L.circleMarker([loc.lat, loc.lng], circleParams).addTo(mainHeatLayer);
        }
        if (trackingMap && trackingHeatLayer) {
            L.circleMarker([loc.lat, loc.lng], circleParams).addTo(trackingHeatLayer);
        }
    });
}

export function toggleHeatmap() {
    heatmapActive = !heatmapActive;
    if (heatmapActive) {
        if (mainHeatLayer) mainHeatLayer.addTo(mainMap);
        if (trackingHeatLayer) trackingHeatLayer.addTo(trackingMap);
    } else {
        if (mainHeatLayer) mainHeatLayer.removeFrom(mainMap);
        if (trackingHeatLayer) trackingHeatLayer.removeFrom(trackingMap);
    }
}

export function setupReplaySlider() {
    const slider = document.getElementById('replaySlider');
    const display = document.getElementById('replayIndexDisplay');
    if (!slider) return;

    if (window.rawLocations.length < 2) {
        slider.disabled = true;
        display.innerText = "Waypoint: 0/0 (No coordinates data)";
        return;
    }

    slider.disabled = false;
    slider.max = window.rawLocations.length - 1;
    slider.value = 0;
    display.innerText = `Waypoint: 1/${window.rawLocations.length}`;
}

export function handleReplaySlider(value) {
    const idx = parseInt(value);
    const loc = window.rawLocations[idx];
    if (!loc) return;

    const display = document.getElementById('replayIndexDisplay');
    display.innerText = `Waypoint: ${idx + 1}/${window.rawLocations.length} (${loc.mode})`;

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
export function checkGeofences(lat, lng) {
    const today = new Date().toLocaleTimeString();
    
    window.rawPlaces.forEach(place => {
        const dist = calculateDistance(lat, lng, place.lat, place.lng);
        const placeId = place.id;
        const insideNow = dist <= 150; // 150m boundary
        
        if (insideNow && !currentGeofenceState[placeId]) {
            currentGeofenceState[placeId] = true;
            const msg = `Geofence Alert: Entered ${place.name} boundary at ${today} (Distance: ${Math.round(dist)}m). Attendance logged.`;
            toasts.show(msg, 'success');
            appendGeofenceLog(msg);
        } else if (!insideNow && currentGeofenceState[placeId]) {
            currentGeofenceState[placeId] = false;
            const msg = `Geofence Alert: Exited ${place.name} boundary at ${today}.`;
            toasts.show(msg, 'warning');
            appendGeofenceLog(msg);
        }
    });
}

function appendGeofenceLog(message) {
    const logContainer = document.getElementById('geofenceLogs');
    if (!logContainer) return;
    
    if (logContainer.innerText.includes("No geofence trigger events")) {
        logContainer.innerHTML = '';
    }

    const item = document.createElement('div');
    item.className = 'p-2.5 bg-slate-900 border border-slate-800 rounded-xl leading-relaxed mt-2 animate-fadeIn';
    item.innerText = message;
    logContainer.prepend(item);
}

// Haversine calculator
export function calculateDistance(lat1, lon1, lat2, lon2) {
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

// Expose variables globally for compatibility
window.mainMap = mainMap;
window.trackingMap = trackingMap;
window.drawPathsAndHeatmaps = drawPathsAndHeatmaps;
window.renderHeatmapLayer = renderHeatmapLayer;
window.toggleHeatmap = toggleHeatmap;
window.setupReplaySlider = setupReplaySlider;
window.handleReplaySlider = handleReplaySlider;
window.checkGeofences = checkGeofences;
window.calculateDistance = calculateDistance;

// Autoload maps
document.addEventListener("DOMContentLoaded", () => {
    initMaps();
});
