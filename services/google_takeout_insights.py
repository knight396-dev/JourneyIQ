"""Google Takeout data extraction and ML model insights."""

from collections import Counter, defaultdict
from datetime import datetime, timedelta
from analytics.distance_calculator import haversine_distance


def extract_google_insights(locations, places, trips):
    """Extract advanced insights from Google Takeout data for ML model improvement."""
    if not locations:
        return {
            "data_quality": {"score": 0},
            "travel_patterns": {},
            "activity_insights": {},
            "location_clustering": {},
            "temporal_patterns": {},
            "ml_training_data": {},
        }

    # Data Quality Assessment
    data_quality = assess_data_quality(locations)

    # Travel Pattern Analysis
    travel_patterns = analyze_travel_patterns(locations, trips)

    # Activity Type Insights
    activity_insights = analyze_activity_types(locations)

    # Temporal Patterns for ML Training
    temporal_patterns = extract_temporal_patterns(locations)

    # Location Clustering for Better Place Detection
    location_clustering = analyze_location_clustering(locations, places)

    # Prepare ML Training Dataset
    ml_training_data = prepare_ml_training_data(locations, trips, places)

    return {
        "data_quality": data_quality,
        "travel_patterns": travel_patterns,
        "activity_insights": activity_insights,
        "location_clustering": location_clustering,
        "temporal_patterns": temporal_patterns,
        "ml_training_data": ml_training_data,
    }


def assess_data_quality(locations):
    """Evaluate GPS data quality metrics."""
    if not locations:
        return {"score": 0, "coverage": 0, "accuracy_avg": 0, "gaps": 0}

    total = len(locations)
    with_accuracy = sum(1 for loc in locations if loc.accuracy and loc.accuracy > 0)
    with_timestamp = sum(1 for loc in locations if loc.timestamp)
    with_mode = sum(1 for loc in locations if loc.transport_mode and loc.transport_mode != "Stationary")

    accuracy_values = [loc.accuracy for loc in locations if loc.accuracy and loc.accuracy > 0]
    avg_accuracy = sum(accuracy_values) / len(accuracy_values) if accuracy_values else None

    # Count time gaps > 1 hour
    gaps = 0
    sorted_locs = sorted(locations, key=lambda x: x.timestamp or datetime.max)
    for i in range(1, len(sorted_locs)):
        if sorted_locs[i].timestamp and sorted_locs[i - 1].timestamp:
            gap = (sorted_locs[i].timestamp - sorted_locs[i - 1].timestamp).total_seconds()
            if gap > 3600:
                gaps += 1

    quality_score = int(
        (with_timestamp / total * 40) +
        (with_accuracy / total * 30) +
        (with_mode / total * 20) +
        (max(0, 10 - gaps / 10) if gaps > 0 else 10)
    )

    return {
        "score": min(100, quality_score),
        "total_points": total,
        "with_accuracy": with_accuracy,
        "with_timestamp": with_timestamp,
        "with_transport_mode": with_mode,
        "avg_accuracy_meters": round(avg_accuracy, 2) if avg_accuracy else None,
        "time_gaps_1h": gaps,
    }


def analyze_travel_patterns(locations, trips):
    """Analyze travel behavior for ML model improvement."""
    if not locations or not trips:
        return {"avg_trip_distance": 0, "max_trip_distance": 0, "common_routes": []}

    trip_distances = [trip.distance_km for trip in trips if hasattr(trip, "distance_km")]
    trip_durations = [
        (trip.end_time - trip.start_time).total_seconds() / 60
        for trip in trips
        if hasattr(trip, "start_time") and hasattr(trip, "end_time") and trip.start_time and trip.end_time
    ]

    mode_transitions = analyze_mode_transitions(locations)

    return {
        "avg_trip_distance_km": round(sum(trip_distances) / len(trip_distances), 2) if trip_distances else 0,
        "max_trip_distance_km": round(max(trip_distances), 2) if trip_distances else 0,
        "min_trip_distance_km": round(min(trip_distances), 2) if trip_distances else 0,
        "total_trips": len(trips),
        "avg_trip_duration_min": round(sum(trip_durations) / len(trip_durations), 1) if trip_durations else 0,
        "mode_transitions": mode_transitions,
    }


def analyze_mode_transitions(locations):
    """Detect transport mode transitions for pattern learning."""
    sorted_locs = sorted(locations, key=lambda x: x.timestamp or datetime.max)
    transitions = defaultdict(int)

    for i in range(1, len(sorted_locs)):
        prev_mode = sorted_locs[i - 1].transport_mode or "Stationary"
        curr_mode = sorted_locs[i].transport_mode or "Stationary"

        if prev_mode != curr_mode:
            transitions[f"{prev_mode} → {curr_mode}"] += 1

    return dict(sorted(transitions.items(), key=lambda x: x[1], reverse=True)[:10])


def analyze_activity_types(locations):
    """Analyze activity type distribution."""
    modes = Counter(loc.transport_mode or "Stationary" for loc in locations)
    stationary_count = modes.get("Stationary", 0)
    active_count = len(locations) - stationary_count

    return {
        "mode_distribution": dict(modes),
        "activity_ratio": round(active_count / len(locations), 3) if locations else 0,
        "dominant_mode": modes.most_common(1)[0][0] if modes else "Unknown",
        "mode_diversity": len(modes),
    }


def extract_temporal_patterns(locations):
    """Extract time-based patterns for ML training."""
    if not locations:
        return {"hourly_activity": {}, "daily_pattern": {}, "peak_hours": []}

    hourly_counts = defaultdict(int)
    daily_counts = defaultdict(int)
    hourly_speed = defaultdict(list)

    for loc in locations:
        if loc.timestamp:
            hour = loc.timestamp.hour
            day = loc.timestamp.weekday()
            hourly_counts[hour] += 1
            daily_counts[day] += 1

            if loc.speed and loc.speed > 0:
                hourly_speed[hour].append(loc.speed * 3.6)  # Convert m/s to km/h

    peak_hours = sorted(hourly_counts.items(), key=lambda x: x[1], reverse=True)[:5]

    return {
        "hourly_activity": {f"{h:02d}:00": count for h, count in hourly_counts.items()},
        "daily_pattern": {
            "Mon": daily_counts.get(0, 0),
            "Tue": daily_counts.get(1, 0),
            "Wed": daily_counts.get(2, 0),
            "Thu": daily_counts.get(3, 0),
            "Fri": daily_counts.get(4, 0),
            "Sat": daily_counts.get(5, 0),
            "Sun": daily_counts.get(6, 0),
        },
        "peak_hours": [{"hour": f"{h:02d}:00", "activity": count} for h, count in peak_hours],
        "avg_speed_by_hour": {
            f"{h:02d}:00": round(sum(speeds) / len(speeds), 1) if speeds else 0
            for h, speeds in hourly_speed.items()
        },
    }


def analyze_location_clustering(locations, places):
    """Analyze location clusters for improved place detection."""
    if not locations:
        return {"clusters": [], "recommended_places": []}

    sorted_locs = sorted(locations, key=lambda x: x.timestamp or datetime.max)
    stationary_points = [
        loc for loc in sorted_locs
        if loc.transport_mode == "Stationary" or (loc.speed and loc.speed < 0.5)
    ]

    clusters = defaultdict(list)
    cluster_id = 0

    for i, loc in enumerate(stationary_points):
        if i == 0:
            clusters[cluster_id].append(loc)
        else:
            prev_loc = stationary_points[i - 1]
            if prev_loc.timestamp and loc.timestamp:
                time_gap = (loc.timestamp - prev_loc.timestamp).total_seconds()
                dist = haversine_distance(
                    prev_loc.latitude, prev_loc.longitude, loc.latitude, loc.longitude
                )

                if time_gap < 600 and dist < 200:  # 10 min gap and 200m distance
                    clusters[cluster_id].append(loc)
                else:
                    cluster_id += 1
                    clusters[cluster_id].append(loc)

    recommended_places = []
    for cid, cluster in clusters.items():
        if len(cluster) >= 3:  # At least 3 points
            avg_lat = sum(loc.latitude for loc in cluster) / len(cluster)
            avg_lng = sum(loc.longitude for loc in cluster) / len(cluster)
            duration_minutes = 0

            if cluster[0].timestamp and cluster[-1].timestamp:
                duration_minutes = (cluster[-1].timestamp - cluster[0].timestamp).total_seconds() / 60

            # Check if already saved
            is_saved = any(
                place
                for place in places
                if haversine_distance(avg_lat, avg_lng, place.latitude, place.longitude) < 150
            )

            recommended_places.append({
                "cluster_id": cid,
                "latitude": round(avg_lat, 7),
                "longitude": round(avg_lng, 7),
                "points": len(cluster),
                "duration_minutes": round(duration_minutes, 1),
                "already_saved": is_saved,
                "confidence": min(100, len(cluster) * 15),  # 15% per point up to 100%
            })

    return {
        "total_clusters": len(clusters),
        "stationary_points": len(stationary_points),
        "recommended_places": sorted(recommended_places, key=lambda x: x["points"], reverse=True)[:10],
    }


def prepare_ml_training_data(locations, trips, places):
    """Prepare structured data for ML model training and improvement."""
    if not locations:
        return {
            "features": {},
            "training_records": 0,
            "data_points": 0,
            "ready_for_training": False,
        }

    sorted_locs = sorted(locations, key=lambda x: x.timestamp or datetime.max)
    training_records = []

    for i in range(1, len(sorted_locs)):
        prev_loc = sorted_locs[i - 1]
        curr_loc = sorted_locs[i]

        if not prev_loc.timestamp or not curr_loc.timestamp:
            continue

        time_diff = (curr_loc.timestamp - prev_loc.timestamp).total_seconds()
        if time_diff <= 0:
            continue

        dist = haversine_distance(
            prev_loc.latitude, prev_loc.longitude, curr_loc.latitude, curr_loc.longitude
        )

        record = {
            "prev_lat": prev_loc.latitude,
            "prev_lng": prev_loc.longitude,
            "curr_lat": curr_loc.latitude,
            "curr_lng": curr_loc.longitude,
            "distance_m": dist,
            "time_s": time_diff,
            "speed_kmh": (dist / 1000) / (time_diff / 3600) if time_diff > 0 else 0,
            "prev_mode": prev_loc.transport_mode or "Stationary",
            "curr_mode": curr_loc.transport_mode or "Stationary",
            "hour": curr_loc.timestamp.hour,
            "day_of_week": curr_loc.timestamp.weekday(),
            "accuracy_m": curr_loc.accuracy or 0,
        }
        training_records.append(record)

    ready_for_training = len(training_records) >= 100

    return {
        "features": {
            "total_features": 9,
            "feature_names": [
                "prev_lat", "prev_lng", "curr_lat", "curr_lng", "distance_m",
                "time_s", "speed_kmh", "hour", "day_of_week"
            ],
        },
        "training_records": len(training_records),
        "data_points": len(locations),
        "trips_count": len(trips),
        "ready_for_training": ready_for_training,
        "recommendation": "Sufficient data for ML model training" if ready_for_training else f"Need {max(0, 100 - len(training_records))} more records",
    }
