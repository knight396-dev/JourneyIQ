# config.py

class Config:
    SECRET_KEY = "JourneyIQ-EagleVision-Alpha-9938"
    SQLALCHEMY_DATABASE_URI = "sqlite:///journeyiq.db"
    
    # You can add other future settings here (like debug mode, etc.)
    SQLALCHEMY_TRACK_MODIFICATIONS = False