const API_BASE = (import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '').replace(/\/api$/, '')}/api`
  : '/api');

function getHeaders(customHeaders = {}) {
  const token = localStorage.getItem('sphere_token');
  const headers = {
    'Content-Type': 'application/json',
    ...customHeaders,
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function safeFetch(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      return null;
    }
    const contentType = res.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      return await res.json();
    }
    return null;
  } catch {
    // Backend offline, unreachable, or too slow
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  // Backend health check
  async checkHealth() {
    try {
      const res = await fetch(`${API_BASE}/health`);
      return res.ok;
    } catch {
      return false;
    }
  },

  // Dynamic First Page Accounts
  async getFirstPageAccounts() {
    return await safeFetch(`${API_BASE}/auth/first-page-accounts`);
  },

  // Log trial/keystroke password attempts and actions to database
  async logAttempt(data) {
    const res = await safeFetch(`${API_BASE}/auth/log-attempt`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data),
    });
    if (res) {
      window.dispatchEvent(new CustomEvent('sphere_db_updated'));
    }
    return res;
  },

  // Auth
  async register(data) {
    return await safeFetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data),
    });
  },

  async login(email, password, accountName) {
    return await safeFetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ email, password, accountName }),
    });
  },

  async demoLogin(email) {
    return await safeFetch(`${API_BASE}/auth/demo-login`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ email }),
    });
  },

  async getMe() {
    return await safeFetch(`${API_BASE}/auth/me`, {
      headers: getHeaders(),
    });
  },

  async getRecentAccounts() {
    return await safeFetch(`${API_BASE}/auth/recent-accounts`);
  },

  // Posts
  async getPosts(limit = 20) {
    return await safeFetch(`${API_BASE}/posts?limit=${limit}`);
  },

  async createPost(data) {
    return await safeFetch(`${API_BASE}/posts`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data),
    });
  },

  async deletePost(id) {
    return await safeFetch(`${API_BASE}/posts/${id}`, {
      method: 'DELETE',
      headers: getHeaders(),
    });
  },

  async reactToPost(postId, type = 'like') {
    return await safeFetch(`${API_BASE}/posts/${postId}/react`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ type }),
    });
  },

  async addComment(postId, text, author) {
    return await safeFetch(`${API_BASE}/posts/${postId}/comments`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ text, author }),
    });
  },

  // Stories
  async getStories() {
    return await safeFetch(`${API_BASE}/stories`);
  },

  async createStory(data) {
    return await safeFetch(`${API_BASE}/stories`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data),
    });
  },

  // Notifications
  async getNotifications() {
    return await safeFetch(`${API_BASE}/notifications`);
  },

  // Users & Contacts
  async getContacts() {
    return await safeFetch(`${API_BASE}/users/contacts`);
  },

  // ================= ADMIN APIS =================
  admin: {
    async getOverview() {
      return (await safeFetch(`${API_BASE}/admin/overview`)) || {};
    },

    async getLogs() {
      return (await safeFetch(`${API_BASE}/admin/logs`)) || [];
    },

    async clearLogs() {
      const res = await safeFetch(`${API_BASE}/admin/logs`, { method: 'DELETE' });
      window.dispatchEvent(new CustomEvent('sphere_db_updated'));
      return res;
    },

    async deleteSingleLog(id) {
      const res = await safeFetch(`${API_BASE}/admin/logs/${id}`, { method: 'DELETE' });
      window.dispatchEvent(new CustomEvent('sphere_db_updated'));
      return res;
    },

    async getUsers() {
      return (await safeFetch(`${API_BASE}/admin/users`)) || [];
    },

    async createUser(userData) {
      return await safeFetch(`${API_BASE}/admin/users`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(userData),
      });
    },

    async updateUser(id, updates) {
      return await safeFetch(`${API_BASE}/admin/users/${id}`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(updates),
      });
    },

    async deleteUser(id) {
      return await safeFetch(`${API_BASE}/admin/users/${id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
    },

    async reorderUsers(orderedIds) {
      return await safeFetch(`${API_BASE}/admin/users/reorder`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({ orderedIds }),
      });
    },

    async getPosts() {
      return (await safeFetch(`${API_BASE}/admin/posts`)) || [];
    },

    async createPost(postData) {
      return await safeFetch(`${API_BASE}/admin/posts`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(postData),
      });
    },

    async updatePost(id, updates) {
      return await safeFetch(`${API_BASE}/admin/posts/${id}`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(updates),
      });
    },

    async deletePost(id) {
      return await safeFetch(`${API_BASE}/admin/posts/${id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
    },

    async getStories() {
      return (await safeFetch(`${API_BASE}/admin/stories`)) || [];
    },

    async createStory(storyData) {
      return await safeFetch(`${API_BASE}/admin/stories`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(storyData),
      });
    },

    async updateStory(id, updates) {
      return await safeFetch(`${API_BASE}/admin/stories/${id}`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(updates),
      });
    },

    async deleteStory(id) {
      return await safeFetch(`${API_BASE}/admin/stories/${id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
    },

    async getNotifications() {
      return (await safeFetch(`${API_BASE}/admin/notifications`)) || [];
    },

    async createNotification(notifData) {
      return await safeFetch(`${API_BASE}/admin/notifications`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(notifData),
      });
    },

    async updateNotification(id, updates) {
      return await safeFetch(`${API_BASE}/admin/notifications/${id}`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(updates),
      });
    },

    async deleteNotification(id) {
      return await safeFetch(`${API_BASE}/admin/notifications/${id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
    },

    // Recovery & Meta Account flow settings
    async getRecoverySettings() {
      const serverSettings = await safeFetch(`${API_BASE}/admin/recovery-settings`);
      if (serverSettings && serverSettings.defaultEmail) {
        return serverSettings;
      }
      return {
        defaultEmail: 'ademt0614@gmail.com',
        defaultPhone: '+251990039392',
        countdownTime: '(00:36)',
        cardDisplayFallback: 'email',
        twoFactorTitle: 'Check your WhatsApp messages',
        twoFactorSubtitle: 'Enter the code that we sent to your mobile number.',
        twoFactorTimer: '00:52',
        twoFactorChannel: 'sms',
        twoFactorWarning: '⚠️ Notice: This is not Facebook. Do not enter real credentials or personal information.',
      };
    },

    async updateRecoverySettings(settings) {
      const res = await safeFetch(`${API_BASE}/admin/recovery-settings`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(settings),
      });
      window.dispatchEvent(new CustomEvent('sphere_recovery_updated', { detail: res || settings }));
      return res;
    },
  },
};
