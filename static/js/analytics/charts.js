// static/js/analytics/charts.js
// Chart.js render engine with dynamic horizontal scrolling and range aggregators (7d, 14d, 12w, 12m)

let distanceChart = null;
let modeChart = null;
let hourlyChartObj = null;
let carbonChartObj = null;
let placesTimeChartObj = null;
let monthChartObj = null;

export function drawAnalyticsCharts(analytics, range = '7days') {
    const daily = analytics.daily_distance || {};
    const modes = analytics.mode_counts || {};
    const hourly = analytics.hourly_counts || {};
    
    let chartLabels = [];
    let chartData = [];
    let titleText = "Distance Traveled (km)";

    // Client-side range aggregation logic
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
            startOfWeek.setDate(d.getDate() - d.getDay()); // Sunday-based week start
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
            const monthKey = day.slice(0, 7); // YYYY-MM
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

    // 1. Distance Chart (Supports horizontal scrolling wrapper for large datasets)
    const distanceCanvas = document.getElementById('distanceChart2');
    const distanceWrapper = document.getElementById('distanceChartWrapper');
    if (distanceCanvas) {
        if (distanceWrapper) {
            const len = chartLabels.length;
            if (len > 8) {
                distanceWrapper.style.width = `${len * 55}px`; // Force horizontal scroll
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

    // 2. Mode Distribution Chart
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

    // 3. Hourly Activity Chart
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
        const savingsTextEl = document.getElementById('carbonSavings');
        if (savingsTextEl) savingsTextEl.innerText = `${(vehicleDist * 0.12).toFixed(1)} kg CO₂`;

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

    // 5. Time Spent at Places Chart (Supports vertical scroll height stretching)
    const placesCanvas = document.getElementById('placesTimeChart');
    const placesWrapper = document.getElementById('placesTimeChartWrapper');
    if (placesCanvas) {
        const placeNames = window.rawPlaces ? window.rawPlaces.map(p => p.name) : [];
        const stayHoursDict = analytics.place_stay_hours || {};
        const stayHours = window.rawPlaces ? window.rawPlaces.map(p => stayHoursDict[p.id] || 0.0) : [];

        if (placesWrapper) {
            const count = placeNames.length;
            if (count > 6) {
                placesWrapper.style.height = `${count * 45}px`; // Expose vertical scroll
            } else {
                placesWrapper.style.height = '100%';
            }
        }

        if (placesTimeChartObj) placesTimeChartObj.destroy();
        placesTimeChartObj = new Chart(placesCanvas, {
            type: 'bar',
            data: {
                labels: placeNames.length > 0 ? placeNames : [],
                datasets: [{
                    label: 'Stay Duration (Hours)',
                    data: placeNames.length > 0 ? stayHours : [],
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
        // Build real month chart labels and values based on the current year's months up to today
        const currentYear = new Date().getFullYear();
        const currentMonth = new Date().getMonth(); // 0-indexed
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        
        const monthLabels = [];
        const monthData = [];
        
        for (let m = 0; m <= currentMonth; m++) {
            const monthStr = `${currentYear}-${String(m + 1).padStart(2, '0')}`;
            monthLabels.push(monthNames[m]);
            
            let total = 0;
            Object.keys(daily).forEach(day => {
                if (day.startsWith(monthStr)) {
                    total += daily[day];
                }
            });
            monthData.push(parseFloat(total.toFixed(1)));
        }

        if (monthChartObj) monthChartObj.destroy();
        monthChartObj = new Chart(monthCanvas, {
            type: 'line',
            data: {
                labels: monthLabels,
                datasets: [{
                    label: 'Commute Volume (km)',
                    data: monthData,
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

export function changeAnalyticsRange(range) {
    if (!window.lastFetchedAnalytics) return;
    drawAnalyticsCharts(window.lastFetchedAnalytics, range);
}

// Bind selectors to window globally
window.changeAnalyticsRange = changeAnalyticsRange;
window.drawAnalyticsCharts = drawAnalyticsCharts;
