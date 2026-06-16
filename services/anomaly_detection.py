from statistics import mean, pstdev

from analytics.distance_calculator import haversine_distance


def detect_movement_anomalies(locations, z_threshold=2.5):
    ordered = sorted(locations, key=lambda item: item.timestamp)
    segments = []

    for previous, current in zip(ordered, ordered[1:]):
        if not previous.timestamp or not current.timestamp:
            continue
        seconds = max(1, (current.timestamp - previous.timestamp).total_seconds())
        distance_m = haversine_distance(
            previous.latitude,
            previous.longitude,
            current.latitude,
            current.longitude,
        )
        speed_kmh = (distance_m / seconds) * 3.6
        segments.append({
            "from_id": previous.id,
            "to_id": current.id,
            "timestamp": current.timestamp.isoformat(),
            "distance_m": round(distance_m, 1),
            "speed_kmh": round(speed_kmh, 1),
        })

    if len(segments) < 3:
        return []

    speeds = [segment["speed_kmh"] for segment in segments]
    center = mean(speeds)
    spread = pstdev(speeds) or 1
    anomalies = []

    for segment in segments:
        z_score = (segment["speed_kmh"] - center) / spread
        impossible_jump = segment["distance_m"] > 1000 and segment["speed_kmh"] > 160
        if z_score >= z_threshold or impossible_jump:
            segment["z_score"] = round(z_score, 2)
            segment["reason"] = "Impossible jump" if impossible_jump else "Speed outlier"
            anomalies.append(segment)

    return anomalies[:25]
