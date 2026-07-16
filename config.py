import os

class Config:
    SECRET_KEY = "JourneyIQ-EagleVision-Alpha-9938"
    
    # SQLite is read-only in Vercel functions, so use /tmp/ on Vercel
    if os.environ.get('VERCEL') == '1' or os.environ.get('VERCEL_ENV'):
        SQLALCHEMY_DATABASE_URI = "sqlite:////tmp/journeyiq.db"
    else:
        SQLALCHEMY_DATABASE_URI = "sqlite:///journeyiq.db"
    
    SQLALCHEMY_TRACK_MODIFICATIONS = False