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
