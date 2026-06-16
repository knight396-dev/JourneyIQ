from collections import Counter, defaultdict

from analytics.distance_calculator import haversine_distance


def calculate_mobility_dna(trips, saved_places, locations=None):
    features = engineer_mobility_features(trips, saved_places, locations or [])
    if not trips and not locations:
        return {
            "score": 0,
            "routine": 0,
            "explorer": 0,
            "consistency": 0,
            "signature": "No movement profile yet",
            "most_visited": "--",
            "features": features,
        }

    total_distance = features["total_distance_km"]
    unique_places = max(len(saved_places), 1)
    mode_counts = Counter()
    hour_counts = Counter()

    for trip in trips:
        mode_counts[getattr(trip, "primary_mode", "Stationary")] += 1
        start_time = getattr(trip, "start_time", None)
        if start_time:
            hour_counts[start_time.hour] += 1

    if locations:
        for location in locations:
            mode_counts[location.transport_mode or "Stationary"] += 1
            if location.timestamp:
                hour_counts[location.timestamp.hour] += 1

    routine = int(features["routine_index"] * 100)
    explorer = int(features["exploration_index"] * 100)
    consistency = int(features["mode_consistency"] * 100)
    score = int((routine * 0.35) + (explorer * 0.35) + (consistency * 0.30))

    if explorer >= 65:
        signature = "Explorer"
    elif routine >= 65:
        signature = "Routine optimizer"
    elif consistency >= 65:
        signature = "Mode loyalist"
    else:
        signature = "Balanced mover"

    most_visited = saved_places[0].name if saved_places else "--"

    return {
        "score": score,
        "routine": routine,
        "explorer": explorer,
        "consistency": consistency,
        "signature": signature,
        "most_visited": most_visited,
        "features": features,
    }


def engineer_mobility_features(trips, saved_places, locations):
    ordered = sorted(locations or [], key=lambda item: item.timestamp)
    total_distance = sum(getattr(trip, "distance_km", 0) for trip in trips)
    trip_durations = [
        max(1, (trip.end_time - trip.start_time).total_seconds() / 60)
        for trip in trips
        if trip.start_time and trip.end_time
    ]
    hour_counts = Counter(location.timestamp.hour for location in ordered if location.timestamp)
    weekday_counts = Counter(location.timestamp.weekday() for location in ordered if location.timestamp)
    mode_counts = Counter(location.transport_mode or "Stationary" for location in ordered)

    bounding_distance = 0.0
    if ordered:
        min_lat = min(location.latitude for location in ordered)
        max_lat = max(location.latitude for location in ordered)
        min_lng = min(location.longitude for location in ordered)
        max_lng = max(location.longitude for location in ordered)
        bounding_distance = haversine_distance(min_lat, min_lng, max_lat, max_lng) / 1000

    daily_distance = defaultdict(float)
    for index in range(1, len(ordered)):
        previous = ordered[index - 1]
        current = ordered[index]
        if not previous.timestamp:
            continue
        segment = haversine_distance(
            previous.latitude,
            previous.longitude,
            current.latitude,
            current.longitude,
        )
        if segment < 1000:
            daily_distance[previous.timestamp.date().isoformat()] += segment / 1000

    dominant_hour_share = max(hour_counts.values()) / max(sum(hour_counts.values()), 1) if hour_counts else 0
    dominant_mode_share = max(mode_counts.values()) / max(sum(mode_counts.values()), 1) if mode_counts else 0
    active_days = len(daily_distance)

    return {
        "total_distance_km": round(total_distance, 2),
        "avg_trip_duration_min": round(sum(trip_durations) / max(len(trip_durations), 1), 1),
        "avg_daily_distance_km": round(sum(daily_distance.values()) / max(active_days, 1), 2),
        "active_days": active_days,
        "unique_places": len(saved_places),
        "location_points": len(ordered),
        "top_hour": max(hour_counts, key=hour_counts.get) if hour_counts else None,
        "top_weekday": max(weekday_counts, key=weekday_counts.get) if weekday_counts else None,
        "dominant_mode": max(mode_counts, key=mode_counts.get) if mode_counts else "Stationary",
        "mode_consistency": round(dominant_mode_share, 3),
        "routine_index": round(min(1, dominant_hour_share * 1.8), 3),
        "exploration_index": round(min(1, (bounding_distance / 20) + (len(saved_places) / 25)), 3),
        "spatial_range_km": round(bounding_distance, 2),
    }
