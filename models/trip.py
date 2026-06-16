from extensions import db

class Trip(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    start_time = db.Column(db.DateTime, nullable=False)
    end_time = db.Column(db.DateTime, nullable=False)
    distance_km = db.Column(db.Float, nullable=False)
    primary_mode = db.Column(db.String(50), nullable=False)
    start_place_id = db.Column(db.Integer, db.ForeignKey('saved_place.id'), nullable=True)
    end_place_id = db.Column(db.Integer, db.ForeignKey('saved_place.id'), nullable=True)
