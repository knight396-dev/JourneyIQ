// functions/index.js
// Firebase Cloud Functions for JourneyIQ background processing and database aggregations

const functions = require("firebase-functions");
const admin = require("firebase-admin");
admin.initializeApp();

const db = admin.firestore();

/**
 * Triggered on location log creation.
 * Aggregates logs to calculate and update daily_stats in real time, avoiding heavy client side queries.
 */
exports.aggregateDailyStats = functions.firestore
    .document("location_logs/{logId}")
    .onCreate(async (snap, context) => {
        const logData = snap.data();
        const uid = logData.uid;
        const timestamp = logData.timestamp; // Expect ISO string
        if (!uid || !timestamp) return null;
        
        const dateStr = timestamp.split("T")[0]; // YYYY-MM-DD
        const userLogRef = db.collection("location_logs")
            .where("uid", "==", uid)
            .where("timestamp", ">=", dateStr + "T00:00:00")
            .where("timestamp", "<=", dateStr + "T23:59:59");
            
        const snapshot = await userLogRef.get();
        let totalDistance = 0.0;
        let points = [];
        
        snapshot.forEach(doc => {
            const data = doc.data();
            points.push({ lat: data.latitude, lng: data.longitude });
        });
        
        // Calculate cumulative distance using Haversine algorithm
        for (let i = 1; i < points.length; i++) {
            const p1 = points[i - 1];
            const p2 = points[i];
            const dist = haversine(p1.lat, p1.lng, p2.lat, p2.lng);
            if (dist < 1.0) { // Ignore GPS jump errors
                totalDistance += dist;
            }
        }
        
        // Update daily stats document
        const statsRef = db.collection("daily_stats").doc(`${uid}_${dateStr}`);
        await statsRef.set({
            uid: uid,
            date: dateStr,
            distance: parseFloat(totalDistance.toFixed(2)),
            journeyCount: Math.ceil(points.length / 10), // approximate trip counts
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        
        console.log(`Successfully aggregated ${totalDistance.toFixed(2)} km for user ${uid} on ${dateStr}`);
        return null;
    });

// Helper Haversine formula
function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth Radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
        Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}
