from flask import Blueprint, render_template, request, redirect, url_for, flash, jsonify
from flask_login import login_user, logout_user, login_required
from werkzeug.security import generate_password_hash, check_password_hash
from extensions import db
from models.user import User

auth_bp = Blueprint('auth', __name__)

@auth_bp.route('/')
def home():
    return redirect(url_for('auth.login'))

@auth_bp.route('/register', methods=['GET', 'POST'])
def register():
    if request.method == 'POST':
        email = request.form['email']
        password = request.form['password']
        
        existing_user = User.query.filter_by(email=email).first()
        if existing_user:
            flash("User already exists", "error")
            return redirect(url_for('auth.register'))
        hashed_password = generate_password_hash(password)
        new_user = User(email=email, password=hashed_password)
        db.session.add(new_user)
        db.session.commit()
        return redirect(url_for('auth.login'))
    return render_template('register.html')

@auth_bp.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        email = request.form['email']
        password = request.form['password']
        
        user = User.query.filter_by(email=email).first()
        if user and check_password_hash(user.password, password):
            login_user(user)
            return redirect(url_for('dashboard.dashboard_home'))
        flash("Invalid credentials", "error")
        return redirect(url_for('auth.login'))
    return render_template('login.html')

@auth_bp.route('/logout')
@login_required
def logout():
    logout_user()
    return redirect(url_for('auth.login'))

@auth_bp.route('/api/firebase_login', methods=['POST'])
def firebase_login():
    data = request.get_json() or {}
    email = data.get('email')
    name = data.get('name')
    photo_url = data.get('photoURL')
    
    if not email:
        return jsonify({"status": "error", "message": "Email is required"}), 400
        
    user = User.query.filter_by(email=email).first()
    if not user:
        import uuid
        temp_pwd = generate_password_hash(str(uuid.uuid4()))
        user = User(email=email, password=temp_pwd, name=name, photo_url=photo_url)
        db.session.add(user)
        db.session.commit()
    else:
        updated = False
        if name and not user.name:
            user.name = name
            updated = True
        if photo_url and not user.photo_url:
            user.photo_url = photo_url
            updated = True
        if updated:
            db.session.commit()
            
    login_user(user)
    return jsonify({"status": "success", "message": "Session synchronized successfully"})

