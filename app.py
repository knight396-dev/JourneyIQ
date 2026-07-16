from flask import Flask
from extensions import db, login_manager
from config import Config
from routes.auth import auth_bp
from routes.dashboard import dashboard_bp
from routes.places import places_bp
from routes.tracking import tracking_bp

# Import models so db.create_all() registers their tables
from models import User, Location, SavedPlace, Trip

app = Flask(__name__)
app.config.from_object(Config)

# Initialize extensions
db.init_app(app)
login_manager.init_app(app)
login_manager.login_view = 'auth.login'

@login_manager.user_loader
def load_user(user_id):
    return User.query.get(int(user_id))

# Register blueprints
app.register_blueprint(auth_bp)
app.register_blueprint(dashboard_bp)
app.register_blueprint(places_bp)
app.register_blueprint(tracking_bp, url_prefix='/tracking')

@app.route('/sw.js')
def serve_sw():
    return app.send_static_file('js/sw.js'), 200, {'Content-Type': 'application/javascript'}

@app.route('/manifest.json')
def serve_manifest():
    return app.send_static_file('manifest.json'), 200, {'Content-Type': 'application/json'}


# Import models so db.create_all() registers their tables
from models import User, Location, SavedPlace, Trip, DiaryEntry

with app.app_context():
    # Detect if schema needs recreation due to new columns
    try:
        db.session.execute(db.text("SELECT name, theme, tracking_accuracy FROM user LIMIT 1"))
    except Exception:
        # Schema mismatch, drop and recreate database
        print("Schema mismatch detected in 'user' table. Recreating SQLite database...")
        db.drop_all()
    db.create_all()
    
    # Auto-seed database if empty (great for deployment)
    from services.seed_service import seed_database
    seed_database()

if __name__ == '__main__':
    app.run(
        host="127.0.0.1",  # Forces local loopback secure context
        port=5000,
        debug=True
    )