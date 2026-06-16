from extensions import db
from flask_login import UserMixin
from datetime import datetime

class User(UserMixin, db.Model):
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(150), unique=True, nullable=False)
    password = db.Column(db.String(150), nullable=False)
    
    # Profile information
    name = db.Column(db.String(100), nullable=True)
    phone_number = db.Column(db.String(20), nullable=True)
    photo_url = db.Column(db.String(255), nullable=True)
    theme = db.Column(db.String(20), default="dark")
    joined_at = db.Column(db.DateTime, default=datetime.utcnow)
    
    # Tracking settings
    tracking_accuracy = db.Column(db.String(20), default="balanced")
    
    # Privacy settings
    share_analytics = db.Column(db.Boolean, default=True)
    save_history = db.Column(db.Boolean, default=True)
    
    locations = db.relationship('Location', backref='user', lazy=True)
    places = db.relationship('SavedPlace', backref='user', lazy=True)
    trips = db.relationship('Trip', backref='user', lazy=True)

