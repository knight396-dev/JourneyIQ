import os

class Config:
    SECRET_KEY = "JourneyIQ-EagleVision-Alpha-9938"
    
    # Check for Vercel Postgres database connection
    postgres_url = os.environ.get('POSTGRES_URL')
    if postgres_url:
        # Use pure-python pg8000 driver for PostgreSQL on serverless functions
        if postgres_url.startswith("postgres://"):
            postgres_url = postgres_url.replace("postgres://", "postgresql+pg8000://", 1)
        elif postgres_url.startswith("postgresql://"):
            postgres_url = postgres_url.replace("postgresql://", "postgresql+pg8000://", 1)
        SQLALCHEMY_DATABASE_URI = postgres_url
    # SQLite fallback for local development or sandbox testing
    elif os.environ.get('VERCEL') == '1' or os.environ.get('VERCEL_ENV'):
        SQLALCHEMY_DATABASE_URI = "sqlite:////tmp/journeyiq.db"
    else:
        SQLALCHEMY_DATABASE_URI = "sqlite:///journeyiq.db"
    
    SQLALCHEMY_TRACK_MODIFICATIONS = False