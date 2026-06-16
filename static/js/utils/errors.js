// static/js/utils/errors.js
// Global error handling and logging wrapper utilities
import { toasts } from "../components/toasts.js";

class ErrorHandler {
  constructor() {
    this._setupGlobalListeners();
  }

  _setupGlobalListeners() {
    // Uncaught Javascript errors
    window.onerror = (message, source, lineno, colno, error) => {
      console.error("Uncaught runtime error logged:", { message, source, lineno, colno, error });
      this.handleGlobalError(error || new Error(message));
      return false; // Let browser standard processing proceed
    };

    // Unhandled promise rejections
    window.onunhandledrejection = (event) => {
      console.error("Unhandled promise rejection logged:", event.reason);
      this.handleGlobalError(event.reason);
    };
  }

  handleGlobalError(err) {
    const message = err?.message || "An unexpected system error occurred.";
    toasts.show(`Error: ${message}`, "error");
  }

  handleAuthError(err) {
    console.error("Firebase Auth Exception:", err);
    let friendlyMessage = "Authentication failed. Please check your connection.";
    
    if (err && err.code) {
      switch (err.code) {
        case "auth/invalid-email":
          friendlyMessage = "The email address is invalid.";
          break;
        case "auth/user-disabled":
          friendlyMessage = "This user account has been disabled.";
          break;
        case "auth/user-not-found":
        case "auth/wrong-password":
        case "auth/invalid-credential":
          friendlyMessage = "Incorrect email address or password.";
          break;
        case "auth/email-already-in-use":
          friendlyMessage = "An account with this email address already exists.";
          break;
        case "auth/weak-password":
          friendlyMessage = "The password is too weak (min 6 characters).";
          break;
        case "auth/operation-not-allowed":
          friendlyMessage = "Sign-in provider is disabled in the Firebase Console settings.";
          break;
        case "auth/unauthorized-domain":
          friendlyMessage = "Authorized Domains error: Please access via http://localhost:5000/ instead of 127.0.0.1.";
          break;
      }
    }
    toasts.show(friendlyMessage, "error");
    return friendlyMessage;
  }

  handleFirestoreError(err) {
    console.error("Firestore Database Exception:", err);
    let friendlyMessage = "Database operations failed.";
    
    if (err && err.code) {
      switch (err.code) {
        case "permission-denied":
          friendlyMessage = "Access Denied: Insufficient Firestore security permissions.";
          break;
        case "unavailable":
          friendlyMessage = "Database service is offline or unavailable right now.";
          break;
        case "not-found":
          friendlyMessage = "Requested data document not found.";
          break;
      }
    }
    toasts.show(friendlyMessage, "error");
  }

  handleNetworkError(err) {
    console.error("Network Fetch Exception:", err);
    toasts.show("No Internet connection or server backend is unreachable.", "error");
  }

  handleGPSError(err) {
    console.error("GPS Telemetry Exception:", err);
    let friendlyMessage = "GPS tracking failed.";
    
    switch (err.code) {
      case err.PERMISSION_DENIED:
        friendlyMessage = "Location permission denied. Please allow GPS access in settings.";
        break;
      case err.POSITION_UNAVAILABLE:
        friendlyMessage = "Location information is unavailable or GPS signal lost.";
        break;
      case err.TIMEOUT:
        friendlyMessage = "GPS coordinate acquisition timed out.";
        break;
    }
    toasts.show(friendlyMessage, "warning");
  }

  handleMapError(err) {
    console.error("Map Leaflet Exception:", err);
    toasts.show("Map failed to load or render layers properly.", "warning");
  }
}

export const errorHandler = new ErrorHandler();
