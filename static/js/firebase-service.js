// static/js/firebase-service.js
// Firebase Web App Initialization & Services Exporter

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-analytics.js";
import { 
    getAuth, 
    signInWithEmailAndPassword, 
    createUserWithEmailAndPassword, 
    signOut, 
    onAuthStateChanged, 
    GoogleAuthProvider, 
    signInWithPopup 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    getFirestore, 
    doc, 
    setDoc, 
    getDoc, 
    collection, 
    addDoc, 
    getDocs, 
    query, 
    where, 
    orderBy, 
    deleteDoc, 
    updateDoc 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Firebase configuration parameters
const firebaseConfig = {
  apiKey: "AIzaSyChECZUNjDjGlhrhLAI6AIzMnnjFAyeU9U",
  authDomain: "journeyiq-a3175.firebaseapp.com",
  projectId: "journeyiq-a3175",
  storageBucket: "journeyiq-a3175.firebasestorage.app",
  messagingSenderId: "1013800371259",
  appId: "1:1013800371259:web:0f789f7c24cce8784c481e",
  measurementId: "G-D8CFSSKN5M"
};

// Initialize app components
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const auth = getAuth(app);
const db = getFirestore(app);

// Expose services globally for access by template components
window.firebaseService = {
  app,
  analytics,
  auth,
  db,
  googleProvider: new GoogleAuthProvider(),
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  doc, 
  setDoc, 
  getDoc, 
  collection, 
  addDoc, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  deleteDoc, 
  updateDoc
};

console.log("Firebase Service initialized successfully.");
