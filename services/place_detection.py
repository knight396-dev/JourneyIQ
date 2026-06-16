from collections import Counter

from analytics.distance_calculator import haversine_distance


def nearest_saved_place(latitude, longitude, places, radius_meters=120):
    best_place = None
    best_distance = None

    for place in places:
        distance = haversine_distance(latitude, longitude, place.latitude, place.longitude)
        if distance <= radius_meters and (best_distance is None or distance < best_distance):
            best_place = place
            best_distance = distance

    return best_place, best_distance


def suggest_place_name(location, places):
    place, distance = nearest_saved_place(location.latitude, location.longitude, places)
    if place:
        return place.name, round(distance or 0)
    return "New place", None


def detect_places_dbscan(locations, eps_meters=140, min_samples=3):
    """Small haversine DBSCAN implementation for GPS stay/place discovery."""
    try:
        if len(locations) < min_samples:
            return []

        ordered = sorted(locations, key=lambda item: item.timestamp or item.id)
        labels = [None] * len(ordered)
        cluster_id = 0

        for index in range(len(ordered)):
            if labels[index] is not None:
                continue

            neighbors = _region_query(ordered, index, eps_meters)
            if len(neighbors) < min_samples:
                labels[index] = -1
                continue

            labels[index] = cluster_id
            seeds = [neighbor for neighbor in neighbors if neighbor != index]

            while seeds:
                current = seeds.pop(0)
                if labels[current] == -1:
                    labels[current] = cluster_id
                if labels[current] is not None:
                    continue

                labels[current] = cluster_id
                current_neighbors = _region_query(ordered, current, eps_meters)
                if len(current_neighbors) >= min_samples:
                    for neighbor in current_neighbors:
                        if labels[neighbor] in (None, -1) and neighbor not in seeds:
                            seeds.append(neighbor)

            cluster_id += 1

        clusters = []
        for label in sorted(set(labels)):
            if label in (None, -1):
                continue

            points = [location for location, point_label in zip(ordered, labels) if point_label == label]
            if not points:
                continue
                
            lat = sum(point.latitude for point in points) / len(points)
            lng = sum(point.longitude for point in points) / len(points)
            timestamps = [point.timestamp for point in points if point.timestamp]
            first_seen = min(timestamps) if timestamps else None
            last_seen = max(timestamps) if timestamps else None
            mode = Counter(point.transport_mode or "Stationary" for point in points).most_common(1)[0][0]
            
            max_distance = 0
            for point in points:
                d = haversine_distance(lat, lng, point.latitude, point.longitude)
                max_distance = max(max_distance, d)

            clusters.append({
                "cluster_id": label,
                "name": f"Cluster {label + 1}",
                "latitude": round(lat, 7),
                "longitude": round(lng, 7),
                "points": len(points),
                "radius_m": round(max_distance, 1),
                "first_seen": first_seen.isoformat() if first_seen else None,
                "last_seen": last_seen.isoformat() if last_seen else None,
                "dominant_mode": mode,
            })

        return sorted(clusters, key=lambda item: item["points"], reverse=True)
    except Exception as e:
        print(f"Error in detect_places_dbscan: {e}")
        return []


def _region_query(locations, index, eps_meters):
    center = locations[index]
    return [
        other_index
        for other_index, location in enumerate(locations)
        if haversine_distance(
            center.latitude,
            center.longitude,
            location.latitude,
            location.longitude,
        ) <= eps_meters
    ]
