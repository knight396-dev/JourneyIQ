from collections import Counter, defaultdict

from services.place_detection import nearest_saved_place


def predict_next_destination(locations, places, trips):
    try:
        if not locations:
            return {
                "label": "Waiting for GPS",
                "confidence": 0,
                "reason": "Start tracking or import Google Takeout data.",
            }

        latest = locations[-1]
        nearby_place, distance = nearest_saved_place(latest.latitude, latest.longitude, places)
        if nearby_place:
            return {
                "label": nearby_place.name,
                "confidence": 92,
                "reason": f"Current position is within {round(distance or 0)} m.",
                "model": "nearest_place",
            }

        if not trips or not places:
            return {
                "label": "Unknown",
                "confidence": 0,
                "reason": "Save places and make trips to unlock prediction.",
                "model": "unavailable",
            }

        markov = build_markov_chain(trips, places)
        current_place_id = None
        ordered_trips = sorted(trips, key=lambda trip: trip.start_time or trip.id)
        if ordered_trips:
            current_place_id = ordered_trips[-1].end_place_id

        if current_place_id and current_place_id in markov.get("transitions", {}) and markov["transitions"][current_place_id]:
            target_id, probability = markov["transitions"][current_place_id][0]
            target = next((place for place in places if place.id == target_id), None)
            if target:
                return {
                    "label": target.name,
                    "confidence": int(probability * 100),
                    "reason": "Markov chain transition from your latest known place.",
                    "model": "markov_chain",
                }

        end_place_ids = [trip.end_place_id for trip in trips if trip.end_place_id]
        if end_place_ids:
            target_id, count = Counter(end_place_ids).most_common(1)[0]
            target = next((place for place in places if place.id == target_id), None)
            if target:
                return {
                    "label": target.name,
                    "confidence": min(82, 42 + (count * 8)),
                    "reason": "Fallback to most frequent historical endpoint.",
                    "model": "frequency_baseline",
                }

        if places:
            return {
                "label": places[0].name,
                "confidence": 45,
                "reason": "Defaulting to your first saved place until more trips are learned.",
                "model": "cold_start",
            }

        return {
            "label": "Unknown",
            "confidence": 0,
            "reason": "Save places to unlock destination prediction.",
            "model": "unavailable",
        }
    except Exception as e:
        print(f"Error in predict_next_destination: {e}")
        return {
            "label": "Error",
            "confidence": 0,
            "reason": "Unable to generate prediction.",
            "model": "error",
        }


def build_markov_chain(trips, places):
    try:
        if not trips or not places:
            return {"transitions": {}, "readable": {}}
        
        place_ids = {place.id for place in places}
        transition_counts = defaultdict(Counter)
        ordered = sorted(trips, key=lambda trip: trip.start_time or trip.id)

        for previous, current in zip(ordered, ordered[1:]):
            if (previous.end_place_id in place_ids and 
                current.end_place_id in place_ids and 
                previous.end_place_id is not None and 
                current.end_place_id is not None):
                transition_counts[previous.end_place_id][current.end_place_id] += 1

        transitions = {}
        for source, counts in transition_counts.items():
            total = sum(counts.values())
            transitions[source] = [
                (target, round(count / total, 3))
                for target, count in counts.most_common()
            ]

        labels = {place.id: place.name for place in places}
        readable = {
            labels.get(source, str(source)): [
                {"place": labels.get(target, str(target)), "probability": probability}
                for target, probability in targets
            ]
            for source, targets in transitions.items()
        }

        return {"transitions": transitions, "readable": readable}
    except Exception as e:
        print(f"Error building Markov chain: {e}")
        return {"transitions": {}, "readable": {}}
