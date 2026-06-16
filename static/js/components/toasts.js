// static/js/components/toasts.js
// Modern Toast Notification Component with animation transitions

class ToastManager {
  constructor() {
    this.container = null;
  }

  _initContainer() {
    this.container = document.getElementById("toastNotificationContainer");
    if (!this.container) {
      this.container = document.createElement("div");
      this.container.id = "toastNotificationContainer";
      this.container.className = "fixed top-20 right-6 z-50 space-y-2 pointer-events-none";
      document.body.appendChild(this.container);
    }
  }

  show(message, type = "success") {
    this._initContainer();
    const toast = document.createElement("div");
    
    // Status border and bg coloring classes
    let colorClass = "border-emerald-400/40 bg-slate-950/90 text-emerald-300";
    let emoji = "🔔";
    
    if (type === "warning") {
      colorClass = "border-yellow-400/40 bg-slate-950/90 text-yellow-300";
      emoji = "⚠";
    } else if (type === "error") {
      colorClass = "border-red-500/40 bg-slate-950/95 text-red-300";
      emoji = "❌";
    }

    toast.className = `p-4 rounded-2xl border text-xs font-bold shadow-2xl flex items-center gap-3 transition-all duration-300 transform translate-y-2 opacity-0 pointer-events-auto max-w-sm ${colorClass}`;
    toast.innerHTML = `
        <span class="text-base">${emoji}</span>
        <div class="flex-1 leading-relaxed">${message}</div>
        <button class="text-slate-400 hover:text-white transition focus:outline-none">✕</button>
    `;

    toast.querySelector("button").onclick = () => this.dismiss(toast);
    this.container.appendChild(toast);

    // Trigger transition entry animation
    setTimeout(() => {
      toast.classList.remove("translate-y-2", "opacity-0");
    }, 10);

    // Auto delete after 5.5s
    const timeout = setTimeout(() => {
      this.dismiss(toast);
    }, 5500);

    toast.dataset.timeout = timeout;
  }

  dismiss(toast) {
    if (toast.dataset.timeout) {
      clearTimeout(parseInt(toast.dataset.timeout));
    }
    toast.classList.add("translate-y-2", "opacity-0");
    setTimeout(() => {
      toast.remove();
    }, 300);
  }
}

export const toasts = new ToastManager();
window.showToastNotification = (msg, type) => toasts.show(msg, type); // Keep global compatibility
