// static/js/auth/auth-service.js
// Modern Local Authentication ES Module

// Route Guard - since Flask handles page authorization via @login_required,
// we don't need any client-side route guarding redirect logic.
function runRouteGuard() {
    console.log("Local Authentication active. Session managed by Flask.");
}

// Sign out
export async function logoutUser() {
    try {
        window.location.href = '/logout';
    } catch (err) {
        console.error("Logout failed:", err);
    }
}

// Expose handlers globally for HTML bindings
window.logoutUser = logoutUser;

// Run auto guard check on load
runRouteGuard();
export { runRouteGuard };
