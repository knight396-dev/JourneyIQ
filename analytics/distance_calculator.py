import math
from datetime import datetime
from collections import defaultdict

def haversine_distance(lat1, lon1, lat2, lon2):
    """Calculates the distance in meters between two GPS coordinates."""
    R = 6371000 # Radius of Earth in meters
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = math.sin(delta_phi / 2.0)**2 + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c

def infer_transport_mode(speed_mps):
    """Converts meters/second to km/h and infers the transport mode."""
    speed_kmh = (speed_mps or 0) * 3.6
    if speed_kmh < 1.0:
        return "Stationary"
    elif speed_kmh <= 6.0:
        return "Walking"
    elif speed_kmh <= 25.0:
        return "Bicycle/Traffic"
    else:
        return "Vehicle"

def calculate_advanced_analytics(locations):
    """Aggregates total distance and primary mode from a list of Location objects."""
    if not locations or len(locations) < 2:
        return {"total_distance": 0.0, "primary_mode": "Stationary"}

    total_dist = 0.0
    mode_counts = defaultdict(int)

    for i in range(1, len(locations)):
        prev, curr = locations[i-1], locations[i]
        dist = haversine_distance(prev.latitude, prev.longitude, curr.latitude, curr.longitude)
        
        if dist < 1000: # Filter extreme GPS noise jumps
            total_dist += dist
            
        mode_counts[curr.transport_mode] += 1

    active_modes = {k: v for k, v in mode_counts.items() if k != "Stationary"}
    primary = max(active_modes, key=active_modes.get) if active_modes else "Stationary"

    return {
        "total_distance": round(total_dist / 1000, 2),
        "primary_mode": primary
    }

def generate_trips(locations):
    """Slices raw GPS points into distinct Trips based on time gaps."""
    if not locations or len(locations) < 2:
        return []

    trips = []
    current_trip = []
    TIME_GAP_THRESHOLD = 900  # 15 minutes in seconds
    
    for i in range(len(locations)):
        loc = locations[i]
        current_trip.append(loc)
        
        if i < len(locations) - 1:
            next_loc = locations[i+1]
            time_diff = (next_loc.timestamp - loc.timestamp).total_seconds()
            
            if time_diff > TIME_GAP_THRESHOLD:
                if len(current_trip) > 2:
                    trips.append(process_single_trip(current_trip))
                current_trip = []

    if len(current_trip) > 2:
        trips.append(process_single_trip(current_trip))
        
    return trips

def process_single_trip(trip_locations):
    """Calculates metrics for a single segment sequence."""
    start_time = trip_locations[0].timestamp
    end_time = trip_locations[-1].timestamp
    
    dist = 0
    for i in range(1, len(trip_locations)):
        prev, curr = trip_locations[i-1], trip_locations[i]
        dist += haversine_distance(prev.latitude, prev.longitude, curr.latitude, curr.longitude)
        
    modes = [loc.transport_mode for loc in trip_locations if loc.transport_mode != "Stationary"]
    primary_mode = max(set(modes), key=modes.count) if modes else "Walking"
    
    return {
        "start_time": start_time,
        "end_time": end_time,
        "distance_km": round(dist / 1000, 2),
        "primary_mode": primary_mode,
        "duration_minutes": max(1, round((end_time - start_time).total_seconds() / 60))
    }

def calculate_mobility_dna(trips, saved_places):
    """Generates custom mobility scores based on travel diversity."""
    if not trips:
        return {"score": 0, "routine": 0, "explorer": 0}
        
    total_trips = len(trips)
    total_distance = sum(t['distance_km'] for t in trips)
    
    places_count = len(saved_places) if saved_places else 1
    explorer_raw = min((total_distance / places_count) * 2, 99) 
    
    efficient_modes = sum(1 for t in trips if t['primary_mode'] in ['Vehicle', 'Bicycle/Traffic'])
    routine_raw = (efficient_modes / total_trips) * 100 if total_trips > 0 else 50
    
    mobility_score = int((explorer_raw * 0.4) + (routine_raw * 0.6))
    
    return {
        "score": mobility_score,
        "routine": int(routine_raw),
        "explorer": int(explorer_raw)
    }