// static/js/auth/auth-service.js
// Modern Firebase Authentication ES Module with route guards, loaders, and session synchronizers
import { 
    auth, 
    onAuthStateChanged, 
    signOut, 
    signInWithEmailAndPassword, 
    createUserWithEmailAndPassword, 
    signInWithPopup, 
    googleProvider 
} from "../firebase/app.js";
import { toasts } from "../components/toasts.js";
import { errorHandler } from "../utils/errors.js";

// Session synchronization helper to match Flask session with Firebase state
async function syncFirebaseSession(email, displayName, photoURL) {
    try {
        const response = await fetch('/api/firebase_login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, name: displayName, photoURL })
        });
        const result = await response.json();
        if (result.status === 'success') {
            toasts.show("Welcome Back, " + (displayName || email.split('@')[0]) + "!", "success");
            window.location.href = '/dashboard';
        } else {
            toasts.show(result.message || 'Session sync failed.', 'error');
            await signOut(auth);
        }
    } catch (err) {
        errorHandler.handleNetworkError(err);
        await signOut(auth);
    }
}

// Route Guard & Loading Animation controller
function runRouteGuard() {
    const isDashboard = window.location.pathname.includes("/dashboard");
    const isAuthPage = window.location.pathname.includes("/login") || window.location.pathname.includes("/register");
    const overlay = document.getElementById("auth-loading-overlay");

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            // Logged in
            if (isAuthPage) {
                // If on login/register page, sync and redirect
                await syncFirebaseSession(user.email, user.displayName, user.photoURL);
            } else if (isDashboard) {
                // Verify email is verified if settings require it
                if (!user.emailVerified && user.providerId === "password") {
                    toasts.show("Please check your email to verify your account.", "warning");
                }
                // Fade out full screen loading spinner overlay
                if (overlay) {
                    overlay.classList.add("hidden");
                }
            }
        } else {
            // Logged out
            if (isDashboard) {
                // If on dashboard, force redirect to login
                window.location.href = '/login';
            } else {
                if (overlay) {
                    overlay.classList.add("hidden");
                }
            }
        }
    });
}

// Sign in with email/password
export async function loginEmail(email, password) {
    try {
        await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
        errorHandler.handleAuthError(err);
        const overlay = document.getElementById("auth-loading-overlay");
        if (overlay) overlay.classList.add("hidden");
    }
}

// Sign up with email/password
export async function registerEmail(email, password) {
    try {
        const creds = await createUserWithEmailAndPassword(auth, email, password);
        // Send verification email
        if (creds.user) {
            try {
                await creds.user.sendEmailVerification();
                toasts.show("Verification email sent! Please check your inbox.", "success");
            } catch (e) {
                console.error("Verification email send error:", e);
            }
        }
    } catch (err) {
        errorHandler.handleAuthError(err);
        const overlay = document.getElementById("auth-loading-overlay");
        if (overlay) overlay.classList.add("hidden");
    }
}

// Sign in with Google
export async function loginGoogle() {
    try {
        await signInWithPopup(auth, googleProvider);
    } catch (err) {
        errorHandler.handleAuthError(err);
        const overlay = document.getElementById("auth-loading-overlay");
        if (overlay) overlay.classList.add("hidden");
    }
}

// Sign out
export async function logoutUser() {
    try {
        await signOut(auth);
        // Hit Flask server logout to clear local session cookies
        await fetch('/logout', { method: 'GET' });
        toasts.show("Logged out successfully.", "success");
        window.location.href = '/login';
    } catch (err) {
        errorHandler.handleGlobalError(err);
    }
}

// Expose handlers globally for HTML bindings
window.loginEmail = loginEmail;
window.registerEmail = registerEmail;
window.loginGoogle = loginGoogle;
window.logoutUser = logoutUser;

// Run auto guard check on load
runRouteGuard();
export { runRouteGuard };
