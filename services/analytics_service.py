from collections import Counter, defaultdict
from datetime import datetime

from analytics.distance_calculator import haversine_distance


def location_to_dict(location):
    return {
        "id": location.id,
        "lat": location.latitude,
        "lng": location.longitude,
        "speed": location.speed or 0,
        "accuracy": location.accuracy or 0,
        "mode": location.transport_mode or "Stationary",
        "timestamp": location.timestamp.isoformat() if location.timestamp else None,
    }


def calculate_total_distance(locations):
    total = 0.0
    for index in range(1, len(locations)):
        previous = locations[index - 1]
        current = locations[index]
        segment = haversine_distance(
            previous.latitude,
            previous.longitude,
            current.latitude,
            current.longitude,
        )
        # Prevent GPS drift by ignoring movements less than 12 meters (micro-drift)
        # or excessive jumps (> 1000m) in consecutive watcher pings
        if 12.0 <= segment < 1000.0:
            total += segment
    return round(total / 1000, 2)


def calculate_place_stay_hours(locations, places):
    stay_hours = {place.id: 0.0 for place in places}
    if not locations or not places:
        return stay_hours

    # Chronologically sorted tracking logs
    sorted_locs = sorted([l for l in locations if l.timestamp], key=lambda x: x.timestamp)
    if len(sorted_locs) < 2:
        return stay_hours

    # Accumulate real hours spent stationary within 150m of each place card
    for i in range(1, len(sorted_locs)):
        prev_loc = sorted_locs[i - 1]
        curr_loc = sorted_locs[i]
        
        # Guard: If gap between logs > 2 hours, tracking was disabled (do not count gap)
        time_diff = (curr_loc.timestamp - prev_loc.timestamp).total_seconds() / 3600.0
        if time_diff > 2.0:
            continue
            
        if prev_loc.transport_mode == 'Stationary':
            closest_place = None
            min_dist = 150.0  # 150m radius
            for place in places:
                d = haversine_distance(prev_loc.latitude, prev_loc.longitude, place.latitude, place.longitude)
                if d <= min_dist:
                    closest_place = place
                    min_dist = d
            if closest_place:
                stay_hours[closest_place.id] += time_diff

    return {pid: round(hours, 1) for pid, hours in stay_hours.items()}


def build_dashboard_analytics(locations, trips, places):
    try:
        if not locations and not trips:
            return {
                "total_distance": 0,
                "trip_count": 0,
                "place_count": len(places),
                "primary_mode": "Stationary",
                "mode_counts": {},
                "hourly_counts": {str(hour): 0 for hour in range(24)},
                "daily_distance": {},
                "place_stay_hours": {place.id: 0.0 for place in places},
                "top_hour": "--",
                "avg_daily_distance": 0,
            }
        
        mode_counts = Counter(location.transport_mode or "Stationary" for location in locations)
        hourly_counts = defaultdict(int)
        daily_distance = defaultdict(float)

        ordered_locations = sorted(locations, key=lambda item: item.timestamp or datetime.utcnow())
        for location in ordered_locations:
            if location.timestamp:
                hourly_counts[location.timestamp.hour] += 1

        for index in range(1, len(ordered_locations)):
            previous = ordered_locations[index - 1]
            current = ordered_locations[index]
            if not previous.timestamp or not current.timestamp:
                continue
            segment = haversine_distance(
                previous.latitude,
                previous.longitude,
                current.latitude,
                current.longitude,
            )
            # Prevent micro-drift distance inflation
            if 12.0 <= segment < 1000.0:
                daily_distance[previous.timestamp.date().isoformat()] += segment / 1000

        total_distance = calculate_total_distance(ordered_locations)
        active_modes = {key: value for key, value in mode_counts.items() if key != "Stationary"}
        primary_mode = max(active_modes, key=active_modes.get) if active_modes else "Stationary"
        top_hour = max(hourly_counts, key=hourly_counts.get) if hourly_counts else None

        return {
            "total_distance": total_distance,
            "trip_count": len(trips),
            "place_count": len(places),
            "primary_mode": primary_mode,
            "mode_counts": dict(mode_counts),
            "hourly_counts": {str(hour): hourly_counts.get(hour, 0) for hour in range(24)},
            "daily_distance": {
                day: round(distance, 2)
                for day, distance in sorted(daily_distance.items())
            },
            "place_stay_hours": calculate_place_stay_hours(ordered_locations, places),
            "top_hour": f"{top_hour:02d}:00" if top_hour is not None else "--",
            "avg_daily_distance": round(
                sum(daily_distance.values()) / max(len(daily_distance), 1),
                2,
            ),
        }
    except Exception as e:
        print(f"Error in build_dashboard_analytics: {e}")
        return {
            "total_distance": 0,
            "trip_count": 0,
            "place_count": 0,
            "primary_mode": "Stationary",
            "mode_counts": {},
            "hourly_counts": {str(hour): 0 for hour in range(24)},
            "daily_distance": {},
            "place_stay_hours": {},
            "top_hour": "--",
            "avg_daily_distance": 0,
        }


def build_heatmap_points(locations):
    points = []
    for location in locations:
        intensity = 0.35
        if location.speed and location.speed > 2:
            intensity = 0.7
        if location.transport_mode == "Stationary":
            intensity = 0.9
        points.append([location.latitude, location.longitude, intensity])
    return points

