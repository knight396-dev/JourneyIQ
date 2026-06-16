from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path

from app import app
from extensions import db
from models import Location, SavedPlace, Trip, User
from services.analytics_service import build_dashboard_analytics
from services.anomaly_detection import detect_movement_anomalies
from services.mobility_dna import calculate_mobility_dna
from services.place_detection import detect_places_dbscan
from services.prediction_engine import build_markov_chain
from services.trip_engine import sync_detected_trips


def run_batch_jobs():
    try:
        result = _run_with_pyspark()
    except Exception as exc:
        print(f"PySpark unavailable, using local batch engine: {exc}")
        result = _run_locally()
    _load_batch_summary(result)
    return result


def _run_with_pyspark():
    from pyspark.sql import SparkSession

    spark = SparkSession.builder.appName("JourneyIQBatch").getOrCreate()
    with app.app_context():
        rows = [
            {
                "user_id": location.user_id,
                "mode": location.transport_mode or "Stationary",
                "hour": location.timestamp.hour if location.timestamp else None,
                "lat": location.latitude,
                "lng": location.longitude,
            }
            for location in Location.query.all()
        ]
    frame = spark.createDataFrame(rows)
    mode_summary = frame.groupBy("user_id", "mode").count().collect() if rows else []
    spark.stop()
    return {"engine": "pyspark", "mode_summary_rows": len(mode_summary)}


def _run_locally():
    results = []
    with app.app_context():
        for user in User.query.all():
            locations = Location.query.filter_by(user_id=user.id).order_by(Location.timestamp.asc()).all()
            places = SavedPlace.query.filter_by(user_id=user.id).all()
            trips = sync_detected_trips(user.id, locations, places, db)
            analytics = build_dashboard_analytics(locations, trips, places)
            clusters = detect_places_dbscan(locations)
            anomalies = detect_movement_anomalies(locations)
            dna = calculate_mobility_dna(trips, places, locations)
            markov = build_markov_chain(trips, places)
            results.append({
                "user": user.email,
                "locations": len(locations),
                "trips": len(trips),
                "distance_km": analytics["total_distance"],
                "primary_mode": analytics["primary_mode"],
                "dbscan_places": len(clusters),
                "anomalies": len(anomalies),
                "mobility_features": dna["features"],
                "markov_states": len(markov["transitions"]),
            })
    return {"engine": "local", "generated_at": datetime.now(timezone.utc).isoformat(), "users": results}


def _load_batch_summary(result):
    output_path = Path(__file__).resolve().parent / "instance" / "batch_summary.json"
    output_path.parent.mkdir(exist_ok=True)
    output_path.write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    print(run_batch_jobs())
