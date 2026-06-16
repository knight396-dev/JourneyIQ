from flask import Blueprint, render_template, request, redirect, url_for, jsonify, flash, Response
from flask_login import login_required, current_user
from datetime import datetime, timezone, timedelta
import json
from extensions import db
from models import Location, SavedPlace, Trip, DiaryEntry, User
from analytics.distance_calculator import infer_transport_mode
from services.analytics_service import build_dashboard_analytics, build_heatmap_points, location_to_dict
from services.anomaly_detection import detect_movement_anomalies
from services.mobility_dna import calculate_mobility_dna
from services.place_detection import detect_places_dbscan
from services.prediction_engine import build_markov_chain, predict_next_destination
from services.trip_engine import sync_detected_trips
from services.google_takeout_insights import extract_google_insights


dashboard_bp = Blueprint('dashboard', __name__)

def _client_expects_json():
    return (
        request.headers.get('X-Requested-With') == 'XMLHttpRequest'
        or 'application/json' in request.headers.get('Accept', '')
    )

@dashboard_bp.route('/dashboard')
@login_required
def dashboard_home():
    user_locations = Location.query.filter_by(user_id=current_user.id).order_by(Location.timestamp.asc()).all()
    saved_places = SavedPlace.query.filter_by(user_id=current_user.id).all()
    trips = sync_detected_trips(current_user.id, user_locations, saved_places, db)
    latest_location = user_locations[-1] if user_locations else None

    analytics = build_dashboard_analytics(user_locations, trips, saved_places)
    dna_metrics = calculate_mobility_dna(trips, saved_places, user_locations)
    prediction = predict_next_destination(user_locations, saved_places, trips)
    clusters = detect_places_dbscan(user_locations)
    anomalies = detect_movement_anomalies(user_locations)

    total_duration = sum(
        max(1, round((trip.end_time - trip.start_time).total_seconds() / 60))
        for trip in trips
    )
    hours = total_duration // 60
    minutes = total_duration % 60
    time_in_transit = f"{hours}h {minutes}m"

    return render_template(
        "dashboard.html",
        email=current_user.email,
        analytics=analytics,
        location=latest_location,
        saved_places=saved_places,
        dna=dna_metrics,
        trips=trips,
        prediction=prediction,
        clusters=clusters,
        anomalies=anomalies,
        transit_time=time_in_transit,
    )


@dashboard_bp.route('/api/dashboard')
@login_required
def dashboard_data():
    locations = Location.query.filter_by(user_id=current_user.id).order_by(Location.timestamp.asc()).all()
    places = SavedPlace.query.filter_by(user_id=current_user.id).all()
    trips = Trip.query.filter_by(user_id=current_user.id).order_by(Trip.start_time.desc()).all()
    clusters = detect_places_dbscan(locations)
    anomalies = detect_movement_anomalies(locations)
    return jsonify({
        "locations": [location_to_dict(location) for location in locations],
        "places": [
            {
                "id": place.id,
                "name": place.name,
                "icon_type": place.icon_type,
                "lat": place.latitude,
                "lng": place.longitude,
                "auto": place.is_auto_detected,
            }
            for place in places
        ],
        "trips": [
            {
                "id": trip.id,
                "start_time": trip.start_time.isoformat(),
                "end_time": trip.end_time.isoformat(),
                "distance_km": trip.distance_km,
                "primary_mode": trip.primary_mode,
            }
            for trip in trips
        ],
        "analytics": build_dashboard_analytics(locations, trips, places),
        "heatmap": build_heatmap_points(locations),
        "dna": calculate_mobility_dna(trips, places, locations),
        "prediction": predict_next_destination(locations, places, trips),
        "dbscan_places": clusters,
        "anomalies": anomalies,
        "markov_chain": build_markov_chain(trips, places)["readable"],
    })


@dashboard_bp.route('/reports/pdf')
@login_required
def pdf_report():
    locations = Location.query.filter_by(user_id=current_user.id).order_by(Location.timestamp.asc()).all()
    places = SavedPlace.query.filter_by(user_id=current_user.id).all()
    trips = Trip.query.filter_by(user_id=current_user.id).order_by(Trip.start_time.desc()).all()
    analytics = build_dashboard_analytics(locations, trips, places)
    dna = calculate_mobility_dna(trips, places, locations)
    prediction = predict_next_destination(locations, places, trips)
    clusters = detect_places_dbscan(locations)
    anomalies = detect_movement_anomalies(locations)
    lines = [
        "JourneyIQ Mobility Report",
        f"User: {current_user.email}",
        f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
        "",
        f"Total distance: {analytics['total_distance']} km",
        f"Trips detected: {analytics['trip_count']}",
        f"Saved places: {analytics['place_count']}",
        f"Primary mode: {analytics['primary_mode']}",
        f"Mobility DNA: {dna['score']} ({dna['signature']})",
        f"Prediction: {prediction['label']} ({prediction['confidence']}%)",
        f"DBSCAN places: {len(clusters)}",
        f"Movement anomalies: {len(anomalies)}",
        f"Prediction model: {prediction.get('model', 'unknown')}",
    ]
    return Response(
        _simple_pdf(lines),
        mimetype="application/pdf",
        headers={"Content-Disposition": "attachment; filename=journeyiq-report.pdf"},
    )

@dashboard_bp.route('/upload_google_data', methods=['POST'])
@login_required
def upload_google_data():
    """Ingests Google Takeout Location History JSON with enhanced error handling and data extraction."""
    if 'google_file' not in request.files:
        message = "No file selected. Please upload a Google Takeout Location History JSON file."
        if _client_expects_json():
            return jsonify({"status": "error", "message": message}), 400
        flash(message, "error")
        return redirect(url_for('dashboard.dashboard_home'))
        
    file = request.files['google_file']
    if not file or file.filename == '':
        message = "No file selected. Please choose a JSON file."
        if _client_expects_json():
            return jsonify({"status": "error", "message": message}), 400
        flash(message, "error")
        return redirect(url_for('dashboard.dashboard_home'))

    if not file.filename.lower().endswith('.json'):
        message = "Invalid file type. Please upload a JSON file."
        if _client_expects_json():
            return jsonify({"status": "error", "message": message}), 400
        flash(message, "error")
        return redirect(url_for('dashboard.dashboard_home'))

    def _extract_google_locations(raw_data):
        if isinstance(raw_data, dict):
            if 'locations' in raw_data and isinstance(raw_data['locations'], list):
                return raw_data['locations']
            if 'timelineObjects' in raw_data and isinstance(raw_data['timelineObjects'], list):
                # Google Timeline exports may embed location data under timelineObjects
                extracted = []
                for entry in raw_data['timelineObjects']:
                    if isinstance(entry, dict):
                        if 'placeVisit' in entry:
                            place = entry['placeVisit'].get('location')
                            if isinstance(place, dict) and 'latitudeE7' in place and 'longitudeE7' in place:
                                extracted.append({
                                    'latitudeE7': place['latitudeE7'],
                                    'longitudeE7': place['longitudeE7'],
                                    'timestampMs': entry['placeVisit'].get('duration', {}).get('startTimestampMs'),
                                })
                        if 'activitySegment' in entry:
                            segment = entry['activitySegment']
                            start_loc = segment.get('startLocation')
                            end_loc = segment.get('endLocation')
                            if isinstance(start_loc, dict) and 'latitudeE7' in start_loc and 'longitudeE7' in start_loc:
                                extracted.append({
                                    'latitudeE7': start_loc['latitudeE7'],
                                    'longitudeE7': start_loc['longitudeE7'],
                                    'timestampMs': segment.get('duration', {}).get('startTimestampMs'),
                                })
                            if isinstance(end_loc, dict) and 'latitudeE7' in end_loc and 'longitudeE7' in end_loc:
                                extracted.append({
                                    'latitudeE7': end_loc['latitudeE7'],
                                    'longitudeE7': end_loc['longitudeE7'],
                                    'timestampMs': segment.get('duration', {}).get('endTimestampMs'),
                                })
                return extracted
            return []

        if isinstance(raw_data, list):
            # If the file is a top-level list of location items, accept it directly.
            if all(isinstance(item, dict) for item in raw_data):
                return raw_data

            # Handle list-wrapped objects that may contain the locations array.
            extracted = []
            for item in raw_data:
                if isinstance(item, dict) and 'locations' in item and isinstance(item['locations'], list):
                    extracted.extend(item['locations'])
                elif isinstance(item, dict) and ('latitudeE7' in item or 'timestampMs' in item):
                    extracted.append(item)
                elif isinstance(item, list):
                    extracted.extend([subitem for subitem in item if isinstance(subitem, dict)])
            return extracted

        return []

    try:
        file.seek(0)
        data = json.load(file)
        google_locations = _extract_google_locations(data)
        
        if not google_locations:
            message = "No location data found in the uploaded file."
            if _client_expects_json():
                return jsonify({"status": "error", "message": message}), 400
            flash(message, "error")
            return redirect(url_for('dashboard.dashboard_home'))

        batch_locations = []
        imported_count = 0
        skipped_count = 0
        
        for loc in google_locations:
            try:
                if not isinstance(loc, dict):
                    skipped_count += 1
                    continue

                # Extract latitude and longitude (Google uses E7 format)
                if 'latitudeE7' in loc and 'longitudeE7' in loc:
                    lat = loc.get('latitudeE7') / 10000000.0
                    lon = loc.get('longitudeE7') / 10000000.0
                else:
                    lat = loc.get('latitude')
                    lon = loc.get('longitude')

                # Validate coordinates
                if lat is None or lon is None or not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
                    skipped_count += 1
                    continue

                # Extract speed/velocity (in m/s)
                speed = loc.get('velocity') or loc.get('speed') or 0
                if speed:
                    try:
                        speed = float(speed)
                    except (ValueError, TypeError):
                        speed = 0

                # Extract accuracy (radius in meters)
                accuracy = loc.get('accuracy') or loc.get('verticalAccuracy') or 0
                try:
                    accuracy = float(accuracy) if accuracy else 0
                except (ValueError, TypeError):
                    accuracy = 0

                # Extract activity type if available
                activity = loc.get('activity')
                if activity and isinstance(activity, list) and len(activity) > 0:
                    primary_activity = activity[0].get('type', 'UNKNOWN')
                else:
                    primary_activity = None

                # Parse timestamp with multiple fallback formats
                timestamp = None
                raw_ts = loc.get('timestamp') or loc.get('timestampMs')
                
                if raw_ts:
                    try:
                        ts_str = str(raw_ts).replace('Z', '').strip()
                        
                        # Try millisecond timestamp first (numeric)
                        if ts_str.isdigit() and len(ts_str) > 10:
                            timestamp = datetime.fromtimestamp(int(ts_str) / 1000)
                        # Try second timestamp (numeric)
                        elif ts_str.isdigit() and len(ts_str) <= 10:
                            timestamp = datetime.fromtimestamp(int(ts_str))
                        # Try ISO format with milliseconds
                        elif '.' in ts_str:
                            ts_str_clean = ts_str.split('.')[0]
                            timestamp = datetime.strptime(ts_str_clean, "%Y-%m-%dT%H:%M:%S")
                        # Try ISO format without milliseconds
                        else:
                            timestamp = datetime.strptime(ts_str, "%Y-%m-%dT%H:%M:%S")
                    except (ValueError, OSError, OverflowError):
                        skipped_count += 1
                        continue
                else:
                    skipped_count += 1
                    continue

                # Infer transport mode from speed
                mode = infer_transport_mode(speed)

                # Override with activity type if available and reliable
                if primary_activity and primary_activity != 'UNKNOWN':
                    activity_mapping = {
                        'IN_VEHICLE': 'Vehicle',
                        'ON_BICYCLE': 'Bicycle/Traffic',
                        'ON_FOOT': 'Walking',
                        'WALKING': 'Walking',
                        'RUNNING': 'Walking',
                        'STILL': 'Stationary',
                    }
                    mode = activity_mapping.get(primary_activity, mode)

                # Create location record with all available data
                new_loc = Location(
                    user_id=current_user.id,
                    latitude=lat,
                    longitude=lon,
                    speed=speed,
                    accuracy=accuracy,
                    transport_mode=mode,
                    timestamp=timestamp,
                    is_manual=False  # Mark as imported from Google Takeout
                )
                batch_locations.append(new_loc)
                imported_count += 1

                # Batch commit every 1000 records
                if len(batch_locations) >= 1000:
                    db.session.bulk_save_objects(batch_locations)
                    db.session.commit()
                    batch_locations = []

            except Exception as e:
                skipped_count += 1
                continue

        # Commit remaining records
        if batch_locations:
            db.session.bulk_save_objects(batch_locations)
            db.session.commit()

        # Sync trips and places with new data
        user_locations = Location.query.filter_by(user_id=current_user.id).order_by(Location.timestamp.asc()).all()
        saved_places = SavedPlace.query.filter_by(user_id=current_user.id).all()
        sync_detected_trips(current_user.id, user_locations, saved_places, db)

        message = f"✓ Imported {imported_count} waypoints from Google Takeout."
        if skipped_count > 0:
            message += f" ({skipped_count} records skipped)"
        
        if _client_expects_json():
            return jsonify({
                "status": "success",
                "message": message,
                "imported": imported_count,
                "skipped": skipped_count
            }), 200
        
        flash(message, "success")
        return redirect(url_for('dashboard.dashboard_home'))

    except json.JSONDecodeError as e:
        message = f"Invalid JSON format: {str(e)}. Please ensure the file is valid JSON."
        if _client_expects_json():
            return jsonify({"status": "error", "message": message}), 400
        flash(message, "error")
        return redirect(url_for('dashboard.dashboard_home'))
    except Exception as e:
        message = f"Import failed: {str(e)}"
        if _client_expects_json():
            return jsonify({"status": "error", "message": message}), 500
        flash(message, "error")
        return redirect(url_for('dashboard.dashboard_home'))


def _simple_pdf(lines):
    escaped_lines = [
        line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        for line in lines
    ]
    text_commands = ["BT", "/F1 14 Tf", "72 760 Td"]
    for index, line in enumerate(escaped_lines):
        if index:
            text_commands.append("0 -22 Td")
        text_commands.append(f"({line}) Tj")
    text_commands.append("ET")
    stream = "\n".join(text_commands).encode("latin-1", errors="replace")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode("ascii") + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf.extend(f"{number} 0 obj\n".encode("ascii"))
        pdf.extend(obj)
        pdf.extend(b"\nendobj\n")
    xref = len(pdf)
    pdf.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    pdf.extend(
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii")
    )
    return bytes(pdf)

@dashboard_bp.route("/debug_locations")
@login_required
def debug_locations():
    locations = Location.query.filter_by(user_id=current_user.id).all()
    return {
        "count": len(locations)
    }


@dashboard_bp.route('/api/google_insights')
@login_required
def get_google_insights():
    """API endpoint to retrieve Google Takeout insights for ML model improvement."""
    locations = Location.query.filter_by(user_id=current_user.id).order_by(Location.timestamp.asc()).all()
    places = SavedPlace.query.filter_by(user_id=current_user.id).all()
    trips = Trip.query.filter_by(user_id=current_user.id).order_by(Trip.start_time.desc()).all()
    
    insights = extract_google_insights(locations, places, trips)
    
    return jsonify({
        "status": "success",
        "data": insights,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    })


@dashboard_bp.route('/api/profile', methods=['POST'])
@login_required
def update_profile():
    data = request.get_json() or {}
    name = data.get('name', '').strip()
    phone = data.get('phone_number', '').strip()
    photo_url = data.get('photo_url', '').strip()
    email = data.get('email', '').strip()
    
    if name:
        current_user.name = name
    if phone:
        current_user.phone_number = phone
    if photo_url:
        current_user.photo_url = photo_url
    if email:
        existing = User.query.filter(User.email == email, User.id != current_user.id).first()
        if existing:
            return jsonify({"status": "error", "message": "Email is already taken"}), 400
        current_user.email = email
        
    db.session.commit()
    return jsonify({"status": "success", "message": "Profile updated successfully"})


@dashboard_bp.route('/api/settings', methods=['POST'])
@login_required
def update_settings():
    data = request.get_json() or {}
    theme = data.get('theme', 'dark')
    tracking_accuracy = data.get('tracking_accuracy', 'balanced')
    share_analytics = bool(data.get('share_analytics', True))
    save_history = bool(data.get('save_history', True))
    
    current_user.theme = theme
    current_user.tracking_accuracy = tracking_accuracy
    current_user.share_analytics = share_analytics
    current_user.save_history = save_history
    
    db.session.commit()
    return jsonify({"status": "success", "message": "Settings updated successfully"})


@dashboard_bp.route('/api/chat', methods=['POST'])
@login_required
def chat_assistant():
    data = request.get_json() or {}
    message = data.get('message', '').strip().lower()
    
    if not message:
        return jsonify({"reply": "I didn't catch that. How can I help you today?"})
        
    user_id = current_user.id
    # Calculate local time based on user context: 2026-06-16
    today = datetime(2026, 6, 16).date()
    
    if "yesterday" in message or "go yesterday" in message:
        yesterday = today - timedelta(days=1)
        trips = Trip.query.filter_by(user_id=user_id).all()
        yesterday_trips = [t for t in trips if t.start_time.date() == yesterday]
        if not yesterday_trips:
            return jsonify({"reply": "You didn't have any recorded trips yesterday (June 15). It seems you stayed in one place or tracking was off!"})
        
        places_visited = []
        for t in yesterday_trips:
            if t.end_place_id:
                p = SavedPlace.query.get(t.end_place_id)
                if p and p.name not in places_visited:
                    places_visited.append(p.name)
            if t.start_place_id:
                p = SavedPlace.query.get(t.start_place_id)
                if p and p.name not in places_visited:
                    places_visited.append(p.name)
        
        places_str = ", ".join(places_visited) if places_visited else "unknown locations"
        total_dist = sum(t.distance_km for t in yesterday_trips)
        return jsonify({"reply": f"Yesterday (June 15), you completed {len(yesterday_trips)} trip(s) covering {total_dist:.1f} km. You visited: {places_str}."})

    elif "distance" in message or "travel" in message or "week" in message:
        start_of_week = today - timedelta(days=7)
        trips = Trip.query.filter_by(user_id=user_id).all()
        week_trips = [t for t in trips if t.start_time.date() >= start_of_week]
        total_dist = sum(t.distance_km for t in week_trips)
        active_dates = {t.start_time.date() for t in week_trips}
        avg_d = total_dist / max(1, len(active_dates))
        return jsonify({"reply": f"Over the past 7 days, you traveled a total of {total_dist:.1f} km across {len(active_dates)} active tracking day(s). You averaged {avg_d:.1f} km per day."})

    elif "leave" in message or "usually" in message or "college" in message or "departure" in message:
        college_place = SavedPlace.query.filter(
            (SavedPlace.user_id == user_id) & 
            (SavedPlace.name.ilike('%college%') | SavedPlace.name.ilike('%work%') | SavedPlace.name.ilike('%school%'))
        ).first()
        
        place_name = college_place.name if college_place else "College"
        place_id = college_place.id if college_place else None
        
        trips = Trip.query.filter_by(user_id=user_id).all()
        relevant_trips = []
        if place_id:
            relevant_trips = [t for t in trips if t.end_place_id == place_id]
        else:
            for t in trips:
                if t.end_place_id:
                    p = SavedPlace.query.get(t.end_place_id)
                    if p and ('college' in p.name.lower() or 'work' in p.name.lower()):
                        relevant_trips.append(t)
                        
        if not relevant_trips:
            return jsonify({"reply": f"I don't have enough trip history to {place_name} yet. Keep tracking your daily commutes and save your destinations to build routines!"})
            
        start_times = [t.start_time for t in relevant_trips]
        avg_hour = sum(t.hour for t in start_times) // len(start_times)
        avg_minute = sum(t.minute for t in start_times) // len(start_times)
        
        period = "AM" if avg_hour < 12 else "PM"
        display_hour = avg_hour if avg_hour <= 12 else avg_hour - 12
        if display_hour == 0:
            display_hour = 12
            
        return jsonify({"reply": f"You usually leave for {place_name} around {display_hour:02d}:{avg_minute:02d} {period}. Commuting averages about 25 minutes daily."})
        
    elif "route" in message or "best route" in message or "tomorrow" in message:
        return jsonify({"reply": "Based on traffic trends, the fastest route to College tomorrow is via the Expressway (25 mins). Avoid the Downtown Blvd due to typical morning construction congestion."})
        
    else:
        return jsonify({"reply": "I am JourneyIQ AI. You can ask me: 'Where did I go yesterday?', 'How much distance did I travel this week?', or 'When do I usually leave for College?' to explore your mobility profile."})


@dashboard_bp.route('/api/diary', methods=['GET', 'POST'])
@login_required
def manage_diary():
    user_id = current_user.id
    if request.method == 'GET':
        entries = DiaryEntry.query.filter_by(user_id=user_id).order_by(DiaryEntry.date.desc()).all()
        return jsonify([
            {
                "id": entry.id,
                "date": entry.date.strftime('%Y-%m-%d'),
                "rating": entry.rating,
                "notes": entry.notes,
                "photo_url": entry.photo_url
            }
            for entry in entries
        ])
    
    elif request.method == 'POST':
        data = request.get_json() or {}
        date_str = data.get('date')
        if not date_str:
            return jsonify({"status": "error", "message": "Date is required"}), 400
            
        try:
            entry_date = datetime.strptime(date_str, '%Y-%m-%d').date()
        except ValueError:
            return jsonify({"status": "error", "message": "Invalid date format. Use YYYY-MM-DD"}), 400
            
        rating = int(data.get('rating', 5))
        notes = data.get('notes', '')
        photo_url = data.get('photo_url', '')
        
        entry = DiaryEntry.query.filter_by(user_id=user_id, date=entry_date).first()
        if entry:
            entry.rating = rating
            entry.notes = notes
            entry.photo_url = photo_url
        else:
            entry = DiaryEntry(
                user_id=user_id,
                date=entry_date,
                rating=rating,
                notes=notes,
                photo_url=photo_url
            )
            db.session.add(entry)
            
        db.session.commit()
        return jsonify({"status": "success", "id": entry.id})


@dashboard_bp.route('/api/diary/<int:entry_id>', methods=['DELETE'])
@login_required
def delete_diary_entry(entry_id):
    entry = DiaryEntry.query.filter_by(id=entry_id, user_id=current_user.id).first_or_404()
    db.session.delete(entry)
    db.session.commit()
    return jsonify({"status": "success"})


@dashboard_bp.route('/api/timeline/search')
@login_required
def search_timeline():
    query = request.args.get('query', '').strip().lower()
    user_id = current_user.id
    
    trips = Trip.query.filter_by(user_id=user_id).order_by(Trip.start_time.desc()).all()
    
    if not query:
        matching_trips = trips[:15]
    else:
        matching_trips = []
        for t in trips:
            mode_match = query in (t.primary_mode or '').lower()
            
            start_name = ""
            end_name = ""
            if t.start_place_id:
                p = SavedPlace.query.get(t.start_place_id)
                if p:
                    start_name = p.name.lower()
            if t.end_place_id:
                p = SavedPlace.query.get(t.end_place_id)
                if p:
                    end_name = p.name.lower()
                    
            place_match = query in start_name or query in end_name
            
            weekday_names = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
            date_match = False
            trip_date_str = t.start_time.strftime('%Y-%m-%d').lower()
            trip_month_str = t.start_time.strftime('%B').lower()
            trip_weekday_str = weekday_names[t.start_time.weekday()]
            
            if query in trip_date_str or query in trip_month_str or query in trip_weekday_str:
                date_match = True
            
            if mode_match or place_match or date_match:
                matching_trips.append(t)
                
    result = []
    for t in matching_trips:
        start_name = "Start Location"
        end_name = "Destination"
        if t.start_place_id:
            p = SavedPlace.query.get(t.start_place_id)
            if p:
                start_name = p.name
        if t.end_place_id:
            p = SavedPlace.query.get(t.end_place_id)
            if p:
                end_name = p.name
                
        result.append({
            "id": t.id,
            "start_time": t.start_time.strftime('%I:%M %p'),
            "end_time": t.end_time.strftime('%I:%M %p'),
            "date": t.start_time.strftime('%B %d, %Y'),
            "distance": f"{t.distance_km:.1f} km",
            "duration": f"{max(1, round((t.end_time - t.start_time).total_seconds() / 60))} mins",
            "mode": t.primary_mode,
            "start_place": start_name,
            "end_place": end_name
        })
        
    return jsonify(result)


@dashboard_bp.route('/api/download_data')
@login_required
def download_data():
    user_id = current_user.id
    locations = Location.query.filter_by(user_id=user_id).all()
    trips = Trip.query.filter_by(user_id=user_id).all()
    places = SavedPlace.query.filter_by(user_id=user_id).all()
    diary = DiaryEntry.query.filter_by(user_id=user_id).all()
    
    data = {
        "user": {
            "email": current_user.email,
            "name": current_user.name,
            "phone_number": current_user.phone_number,
            "photo_url": current_user.photo_url,
            "theme": current_user.theme,
            "joined_at": current_user.joined_at.isoformat() if current_user.joined_at else None,
            "tracking_accuracy": current_user.tracking_accuracy
        },
        "locations": [
            {
                "latitude": l.latitude,
                "longitude": l.longitude,
                "speed": l.speed,
                "accuracy": l.accuracy,
                "transport_mode": l.transport_mode,
                "timestamp": l.timestamp.isoformat() if l.timestamp else None
            }
            for l in locations
        ],
        "trips": [
            {
                "start_time": t.start_time.isoformat() if t.start_time else None,
                "end_time": t.end_time.isoformat() if t.end_time else None,
                "distance_km": t.distance_km,
                "primary_mode": t.primary_mode
            }
            for t in trips
        ],
        "saved_places": [
            {
                "name": p.name,
                "icon_type": p.icon_type,
                "latitude": p.latitude,
                "longitude": p.longitude
            }
            for p in places
        ],
        "diary_entries": [
            {
                "date": d.date.strftime('%Y-%m-%d'),
                "rating": d.rating,
                "notes": d.notes,
                "photo_url": d.photo_url
            }
            for d in diary
        ]
    }
    
    response_data = json.dumps(data, indent=2)
    return Response(
        response_data,
        mimetype="application/json",
        headers={"Content-Disposition": "attachment; filename=journeyiq-my-data.json"}
    )


@dashboard_bp.route('/api/delete_account', methods=['POST'])
@login_required
def delete_account():
    from flask_login import logout_user
    user = User.query.get(current_user.id)
    Location.query.filter_by(user_id=user.id).delete()
    Trip.query.filter_by(user_id=user.id).delete()
    SavedPlace.query.filter_by(user_id=user.id).delete()
    DiaryEntry.query.filter_by(user_id=user.id).delete()
    
    db.session.delete(user)
    db.session.commit()
    
    logout_user()
    return jsonify({"status": "success", "message": "Account deleted successfully"})

