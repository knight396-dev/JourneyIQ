// static/js/timeline/renderer.js
// google Timeline style accordion date groups with pagination loader and filtering
import { toasts } from "../components/toasts.js";

let timelineGroups = [];
let timelineLimit = 5;

export function timelineFilterDate(range) {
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

export function filterTimeline() {
    const query = document.getElementById('timelineSearch').value;
    fetchTimelineList(query);
}

export async function fetchTimelineList(query) {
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

        // Reset limits
        timelineLimit = 5;
        renderTimelineGroups();

    } catch (err) {
        console.error("Timeline retrieval error:", err);
    }
}

export function renderTimelineGroups() {
    const container = document.getElementById('timelineContainer');
    if (!container) return;

    const visibleGroups = timelineGroups.slice(0, timelineLimit);
    
    let html = visibleGroups.map((group, groupIdx) => {
        const totalDistance = group.trips.reduce((sum, t) => sum + parseFloat(t.distance), 0).toFixed(1);
        const isCollapsed = groupIdx > 0; // Collapse all except first day's group by default
        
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

export function toggleTimelineGroup(idx) {
    const content = document.getElementById(`timeline-content-${idx}`);
    const arrow = document.getElementById(`timeline-arrow-${idx}`);
    if (content && arrow) {
        content.classList.toggle('hidden');
        arrow.classList.toggle('rotate-180');
    }
}

export function loadMoreTimeline() {
    timelineLimit += 5;
    renderTimelineGroups();
}

// Bind methods globally
window.timelineFilterDate = timelineFilterDate;
window.filterTimeline = filterTimeline;
window.toggleTimelineGroup = toggleTimelineGroup;
window.loadMoreTimeline = loadMoreTimeline;
window.fetchTimelineList = fetchTimelineList;
