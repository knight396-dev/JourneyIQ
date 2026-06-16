from flask import Blueprint, request, jsonify
from flask_login import login_required, current_user
from extensions import db
from models import Location, SavedPlace
from services.place_detection import detect_places_dbscan, nearest_saved_place

places_bp = Blueprint('places', __name__)


@places_bp.route('/places')
@login_required
def list_places():
    places = SavedPlace.query.filter_by(user_id=current_user.id).order_by(SavedPlace.name.asc()).all()
    return jsonify([
        {
            "id": place.id,
            "name": place.name,
            "icon_type": place.icon_type,
            "latitude": place.latitude,
            "longitude": place.longitude,
            "is_auto_detected": place.is_auto_detected,
        }
        for place in places
    ])


@places_bp.route('/save_place', methods=['POST'])
@login_required
def save_place():
    data = request.get_json()
    required = ["name", "latitude", "longitude"]
    missing = [field for field in required if data.get(field) in (None, "")]
    if missing:
        return jsonify({"status": "error", "message": f"Missing {', '.join(missing)}"}), 400

    new_place = SavedPlace(
        user_id=current_user.id,
        name=data['name'].strip(),
        icon_type=data.get('icon_type', 'pin'),
        latitude=float(data['latitude']),
        longitude=float(data['longitude']),
        is_auto_detected=bool(data.get('is_auto_detected', False)),
    )
    db.session.add(new_place)
    db.session.commit()
    return jsonify({"status": "success", "id": new_place.id})


@places_bp.route('/places/autodetect', methods=['POST'])
@login_required
def autodetect_places():
    locations = Location.query.filter_by(user_id=current_user.id).order_by(Location.timestamp.asc()).all()
    existing_places = SavedPlace.query.filter_by(user_id=current_user.id).all()
    clusters = detect_places_dbscan(locations)
    created = []

    for cluster in clusters:
        existing, _ = nearest_saved_place(cluster["latitude"], cluster["longitude"], existing_places, radius_meters=180)
        if existing:
            continue

        place = SavedPlace(
            user_id=current_user.id,
            name=f"Detected Place {len(existing_places) + len(created) + 1}",
            icon_type="cluster",
            is_auto_detected=True,
            latitude=cluster["latitude"],
            longitude=cluster["longitude"],
        )
        db.session.add(place)
        created.append(place)
        existing_places.append(place)

    db.session.commit()
    return jsonify({
        "status": "success",
        "created": len(created),
        "clusters": clusters,
    })


@places_bp.route('/places/<int:place_id>', methods=['DELETE'])
@login_required
def delete_place(place_id):
    place = SavedPlace.query.filter_by(id=place_id, user_id=current_user.id).first_or_404()
    db.session.delete(place)
    db.session.commit()
    return jsonify({"status": "success"})
