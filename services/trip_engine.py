from collections import Counter

from analytics.distance_calculator import haversine_distance
from models import Trip
from services.place_detection import nearest_saved_place


def detect_trip_segments(locations, places=None):
    try:
        if len(locations) < 2:
            return []

        places = places or []
        ordered = sorted(locations, key=lambda item: item.timestamp or item.id)
        segments = []
        current = [ordered[0]]

        for previous, location in zip(ordered, ordered[1:]):
            gap = (location.timestamp - previous.timestamp).total_seconds() if (location.timestamp and previous.timestamp) else 0
            moved = haversine_distance(
                previous.latitude,
                previous.longitude,
                location.latitude,
                location.longitude,
            )
            if gap > 15 * 60 or (gap > 5 * 60 and moved < 35):
                if len(current) >= 2:
                    trip = _build_trip(current, places)
                    if trip:
                        segments.append(trip)
                current = [location]
            else:
                current.append(location)

        if len(current) >= 2:
            trip = _build_trip(current, places)
            if trip:
                segments.append(trip)

        return [segment for segment in segments if segment and segment.get("distance_km", 0) >= 0.03]
    except Exception as e:
        print(f"Error detecting trip segments: {e}")
        return []


def _build_trip(points, places):
    if not points or len(points) < 2:
        return None
    
    try:
        distance = 0.0
        for previous, current in zip(points, points[1:]):
            segment = haversine_distance(
                previous.latitude,
                previous.longitude,
                current.latitude,
                current.longitude,
            )
            if segment < 1000:
                distance += segment

        modes = [point.transport_mode for point in points if point.transport_mode and point.transport_mode != "Stationary"]
        start_place, _ = nearest_saved_place(points[0].latitude, points[0].longitude, places)
        end_place, _ = nearest_saved_place(points[-1].latitude, points[-1].longitude, places)

        return {
            "start_time": points[0].timestamp,
            "end_time": points[-1].timestamp,
            "distance_km": round(distance / 1000, 2),
            "primary_mode": Counter(modes).most_common(1)[0][0] if modes else "Stationary",
            "duration_minutes": max(1, round((points[-1].timestamp - points[0].timestamp).total_seconds() / 60)),
            "start_place_id": start_place.id if start_place else None,
            "end_place_id": end_place.id if end_place else None,
        }
    except Exception as e:
        print(f"Error building trip: {e}")
        return None


def sync_detected_trips(user_id, locations, places, db):
    try:
        if not locations or len(locations) < 2:
            Trip.query.filter_by(user_id=user_id).delete()
            db.session.commit()
            return []
        
        segments = detect_trip_segments(locations, places)
        Trip.query.filter_by(user_id=user_id).delete()

        for segment in segments:
            trip_data = {
                key: value
                for key, value in segment.items()
                if key in {"start_time", "end_time", "distance_km", "primary_mode", "start_place_id", "end_place_id"}
            }
            db.session.add(Trip(user_id=user_id, **trip_data))

        db.session.commit()
        return Trip.query.filter_by(user_id=user_id).order_by(Trip.start_time.desc()).all()
    except Exception as e:
        print(f"Error syncing trips: {e}")
        db.session.rollback()
        return []
