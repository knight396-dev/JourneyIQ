from extensions import db
from datetime import datetime

class DiaryEntry(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    date = db.Column(db.Date, nullable=False)
    rating = db.Column(db.Integer, default=5) # 1 to 5 stars
    notes = db.Column(db.Text, nullable=True)
    photo_url = db.Column(db.String(255), nullable=True)
    
    # Relationship to user
    user = db.relationship('User', backref=db.backref('diary_entries', lazy=True, cascade="all, delete-orphan"))
