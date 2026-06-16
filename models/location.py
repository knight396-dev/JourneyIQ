from extensions import db
from datetime import datetime

class Location(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    latitude = db.Column(db.Float, nullable=False)
    longitude = db.Column(db.Float, nullable=False)
    speed = db.Column(db.Float, default=0)
    accuracy = db.Column(db.Float, default=0)
    transport_mode = db.Column(db.String(50), default="Stationary") 
    
    is_manual = db.Column(db.Boolean, default=False) 
    axis_x = db.Column(db.Float, default=0.0)
    axis_y = db.Column(db.Float, default=0.0)
    axis_z = db.Column(db.Float, default=0.0)
    
    timestamp = db.Column(db.DateTime, default=datetime.utcnow)
