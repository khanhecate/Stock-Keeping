/**
 * API Client & UI Utilities
 */

/**
 * Baca respons JSON. 401 = sesi habis (kembali ke halaman login), 403 = tidak punya izin.
 */
async function parseResponse(res, endpoint) {
    const body = await res.json();
    if (res.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/me' && typeof showLogin === 'function') {
        showLogin();
        showToast(body.message || 'Sesi berakhir. Silakan login kembali.', 'error');
    } else if (res.status === 403) {
        showToast(body.message || 'Anda tidak memiliki hak akses untuk fitur ini.', 'error');
    }
    return body;
}

const API = {
    baseUrl: '/api',

    async get(endpoint) {
        try {
            const res = await fetch(`${this.baseUrl}${endpoint}`);
            return await parseResponse(res, endpoint);
        } catch (err) {
            console.error(`GET ${endpoint} failed:`, err);
            return { success: false, message: 'Gagal menghubungi server: ' + err.message };
        }
    },

    async post(endpoint, data) {
        try {
            const res = await fetch(`${this.baseUrl}${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            return await parseResponse(res, endpoint);
        } catch (err) {
            console.error(`POST ${endpoint} failed:`, err);
            return { success: false, message: 'Gagal mengirim data: ' + err.message };
        }
    },

    async put(endpoint, data = {}) {
        try {
            const res = await fetch(`${this.baseUrl}${endpoint}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            return await parseResponse(res, endpoint);
        } catch (err) {
            console.error(`PUT ${endpoint} failed:`, err);
            return { success: false, message: 'Gagal memperbarui data: ' + err.message };
        }
    },

    async delete(endpoint) {
        try {
            const res = await fetch(`${this.baseUrl}${endpoint}`, {
                method: 'DELETE'
            });
            return await parseResponse(res, endpoint);
        } catch (err) {
            console.error(`DELETE ${endpoint} failed:`, err);
            return { success: false, message: 'Gagal menghapus data: ' + err.message };
        }
    }
};

/**
 * Toast Notification System
 */
function showToast(message, type = 'info') {
    let container = document.getElementById('toastContainer');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    let iconName = 'info';
    if (type === 'success') iconName = 'circle-check';
    if (type === 'error' || type === 'danger' || type === 'warning') iconName = 'triangle-alert';

    toast.innerHTML = `
        <span class="toast-icon">${icon(iconName, 20)}</span>
        <div class="toast-message">${escapeHtml(message)}</div>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(50px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

function escapeHtml(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getStatusBadge(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'tersedia' || s === 'approved' || s === 'kembali') {
        return `<span class="badge badge-success">${status}</span>`;
    }
    if (s === 'dipinjam' || s === 'pending') {
        return `<span class="badge badge-warning">${status}</span>`;
    }
    if (s === 'rusak' || s === 'habis' || s === 'rejected') {
        return `<span class="badge badge-danger">${status}</span>`;
    }
    return `<span class="badge badge-muted">${status}</span>`;
}
