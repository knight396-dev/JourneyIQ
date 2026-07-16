# services/seed_service.py
from extensions import db
from models.user import User
from models.location import Location
from models.place import SavedPlace
from models.trip import Trip
from models.diary import DiaryEntry
from werkzeug.security import generate_password_hash
from datetime import datetime, timedelta, timezone

def seed_database():
    # Check if a user already exists to prevent duplicate seeding
    if User.query.first() is not None:
        return
        
    print("Database is empty. Seeding demo mobility datasets...")
    
    # Create demo user
    demo_email = "demo@journeyiq.com"
    demo_pwd = generate_password_hash("password123")
    user = User(
        email=demo_email,
        password=demo_pwd,
        name="Alex Explorer",
        phone_number="+15550199",
        photo_url="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80",
        theme="dark",
        tracking_accuracy="balanced",
        share_analytics=True,
        save_history=True
    )
    db.session.add(user)
    db.session.flush() # flush to generate the user.id
    
    # Seed saved places (Nagpur, India area coordinates for standard demo maps)
    places_data = [
        {"name": "Home Base", "icon_type": "home", "lat": 21.1458, "lng": 79.0882},
        {"name": "Tech Hub", "icon_type": "college", "lat": 21.1685, "lng": 79.0620},
        {"name": "Urban Cafe", "icon_type": "cafe", "lat": 21.1520, "lng": 79.0750},
        {"name": "Iron Gym", "icon_type": "gym", "lat": 21.1390, "lng": 79.0980}
    ]
    
    places = []
    for p in places_data:
        place = SavedPlace(
            user_id=user.id,
            name=p["name"],
            icon_type=p["icon_type"],
            latitude=p["lat"],
            longitude=p["lng"],
            is_auto_detected=False
        )
        db.session.add(place)
        places.append(place)
    db.session.flush()
    
    # Seed GPS locations (commute tracking trace logs)
    now = datetime.now(timezone.utc)
    locations_to_add = []
    steps = 15
    
    # Route 1: Home to Cafe
    for i in range(steps):
        t = i / (steps - 1)
        lat = 21.1458 + t * (21.1520 - 21.1458)
        lng = 79.0882 + t * (79.0750 - 79.0882)
        loc_time = now - timedelta(days=2) + timedelta(minutes=i * 2)
        locations_to_add.append(Location(
            user_id=user.id,
            latitude=lat,
            longitude=lng,
            speed=15.0 if 0 < i < steps - 1 else 0.0,
            accuracy=5.0,
            transport_mode="Driving" if 0 < i < steps - 1 else "Stationary",
            timestamp=loc_time
        ))
        
    # Route 2: Cafe to Tech Hub
    for i in range(steps):
        t = i / (steps - 1)
        lat = 21.1520 + t * (21.1685 - 21.1520)
        lng = 79.0750 + t * (79.0620 - 79.0750)
        loc_time = now - timedelta(days=2) + timedelta(hours=2) + timedelta(minutes=i * 2)
        locations_to_add.append(Location(
            user_id=user.id,
            latitude=lat,
            longitude=lng,
            speed=20.0 if 0 < i < steps - 1 else 0.0,
            accuracy=5.0,
            transport_mode="Driving" if 0 < i < steps - 1 else "Stationary",
            timestamp=loc_time
        ))

    # Route 3: Tech Hub to Gym
    for i in range(steps):
        t = i / (steps - 1)
        lat = 21.1685 + t * (21.1390 - 21.1685)
        lng = 79.0620 + t * (79.0980 - 79.0620)
        loc_time = now - timedelta(days=1) + timedelta(hours=4) + timedelta(minutes=i * 2)
        locations_to_add.append(Location(
            user_id=user.id,
            latitude=lat,
            longitude=lng,
            speed=25.0 if 0 < i < steps - 1 else 0.0,
            accuracy=5.0,
            transport_mode="Driving" if 0 < i < steps - 1 else "Stationary",
            timestamp=loc_time
        ))

    # Route 4: Gym to Home
    for i in range(steps):
        t = i / (steps - 1)
        lat = 21.1390 + t * (21.1458 - 21.1390)
        lng = 79.0980 + t * (79.0882 - 79.0980)
        loc_time = now - timedelta(hours=5) + timedelta(minutes=i * 2)
        locations_to_add.append(Location(
            user_id=user.id,
            latitude=lat,
            longitude=lng,
            speed=12.0 if 0 < i < steps - 1 else 0.0,
            accuracy=5.0,
            transport_mode="Walking" if 0 < i < steps - 1 else "Stationary",
            timestamp=loc_time
        ))
        
    db.session.add_all(locations_to_add)
    db.session.flush()
    
    # Seed Trips
    trip1 = Trip(
        user_id=user.id,
        start_time=now - timedelta(days=2),
        end_time=now - timedelta(days=2) + timedelta(minutes=30),
        distance_km=3.4,
        primary_mode="Driving",
        start_place_id=places[0].id,
        end_place_id=places[2].id
    )
    trip2 = Trip(
        user_id=user.id,
        start_time=now - timedelta(days=2) + timedelta(hours=2),
        end_time=now - timedelta(days=2) + timedelta(hours=2, minutes=30),
        distance_km=4.8,
        primary_mode="Driving",
        start_place_id=places[2].id,
        end_place_id=places[1].id
    )
    trip3 = Trip(
        user_id=user.id,
        start_time=now - timedelta(days=1) + timedelta(hours=4),
        end_time=now - timedelta(days=1) + timedelta(hours=4, minutes=40),
        distance_km=7.2,
        primary_mode="Driving",
        start_place_id=places[1].id,
        end_place_id=places[3].id
    )
    trip4 = Trip(
        user_id=user.id,
        start_time=now - timedelta(hours=5),
        end_time=now - timedelta(hours=5) + timedelta(minutes=30),
        distance_km=1.8,
        primary_mode="Walking",
        start_place_id=places[3].id,
        end_place_id=places[0].id
    )
    db.session.add_all([trip1, trip2, trip3, trip4])
    
    # Seed Diary Entries
    diary1 = DiaryEntry(
        user_id=user.id,
        date=(now - timedelta(days=2)).date(),
        rating=5,
        notes="Had a productive coding session at the Tech Hub after a great coffee at the Urban Cafe!"
    )
    diary2 = DiaryEntry(
        user_id=user.id,
        date=(now - timedelta(days=1)).date(),
        rating=4,
        notes="Hit a new PR on squats at the Iron Gym today! Commuted back home under the evening stars."
    )
    db.session.add_all([diary1, diary2])
    db.session.commit()
    print("Database seeding completed successfully! Account demo@journeyiq.com created (password: password123).")
