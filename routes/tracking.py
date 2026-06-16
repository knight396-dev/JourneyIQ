from flask import Blueprint, request, jsonify
from flask_login import login_required, current_user
from extensions import db
from models import Location
from analytics.distance_calculator import infer_transport_mode

tracking_bp = Blueprint('tracking', __name__)

@tracking_bp.route('/save_location', methods=['POST'])
@login_required
def save_location():
    data = request.get_json()
    raw_speed = data.get('speed', 0)
    
    # Speed Detection Engine Trigger
    inferred_mode = infer_transport_mode(raw_speed)

    # GPS Tracking Data Save
    location = Location(
        user_id=current_user.id,
        latitude=float(data['latitude']),
        longitude=float(data['longitude']),
        speed=raw_speed,
        accuracy=data.get('accuracy', 0),
        transport_mode=inferred_mode,
        is_manual=data.get('is_manual', False),
        axis_x=data.get('axis_x', 0.0),
        axis_y=data.get('axis_y', 0.0),
        axis_z=data.get('axis_z', 0.0)
    )
    db.session.add(location)
    db.session.commit()
    return jsonify({
        "status": "success",
        "mode": inferred_mode,
        "id": location.id,
        "timestamp": location.timestamp.isoformat(),
    })

@tracking_bp.route("/update", methods=["POST"])
@login_required
def update_location():
    data = request.get_json()

    lat = data.get("latitude")
    lng = data.get("longitude")

    location = Location(
        user_id=current_user.id,
        latitude=lat,
        longitude=lng
    )

    db.session.add(location)
    db.session.commit()

    return jsonify({
        "status": "success"
    })

@tracking_bp.route("/locations")
@login_required
def get_locations():
    locations = Location.query.filter_by(user_id=current_user.id).order_by(Location.timestamp.asc()).all()
    result = []
    for loc in locations:
        result.append({
            "id": loc.id,
            "lat": loc.latitude,
            "lng": loc.longitude,
            "mode": loc.transport_mode,
            "speed": loc.speed or 0,
            "timestamp": loc.timestamp.isoformat() if loc.timestamp else None,
        })
    return jsonify(result)
