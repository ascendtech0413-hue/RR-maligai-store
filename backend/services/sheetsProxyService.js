function getAppsScriptConfig() {
  const url = (process.env.GOOGLE_APPS_SCRIPT_WEB_APP_URL || '').trim();
  const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
  return {
    url,
    secret,
    configured: Boolean(url && secret)
  };
}

async function callAppsScriptGet(action, params = {}) {
  const { url, secret, configured } = getAppsScriptConfig();
  if (!configured) {
    const err = new Error('Google Apps Script integration is not configured (set GOOGLE_APPS_SCRIPT_WEB_APP_URL and GOOGLE_APPS_SCRIPT_SECRET in backend/.env).');
    err.statusCode = 503;
    throw err;
  }

  const query = new URLSearchParams({ action, secret });
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      query.set(k, String(v));
    }
  });

  const resp = await fetch(`${url}?${query.toString()}`, {
    method: 'GET',
    redirect: 'follow'
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Google Apps Script error (${resp.status}): ${text.slice(0, 200)}`);
  }

  const data = await resp.json();
  if (data && data.success === false) {
    const err = new Error(data.message || 'Google Apps Script returned an error.');
    err.statusCode = data.code === 'NOT_FOUND' ? 404 : 400;
    throw err;
  }
  return data;
}

async function callAppsScriptPost(payload) {
  const { url, secret, configured } = getAppsScriptConfig();
  if (!configured) {
    const err = new Error('Google Apps Script integration is not configured (set GOOGLE_APPS_SCRIPT_WEB_APP_URL and GOOGLE_APPS_SCRIPT_SECRET in backend/.env).');
    err.statusCode = 503;
    throw err;
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({ ...payload, secret })
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Google Apps Script error (${resp.status}): ${text.slice(0, 200)}`);
  }

  const data = await resp.json();
  if (data && data.success === false) {
    const err = new Error(data.message || 'Google Apps Script rejected the request.');
    err.statusCode = 400;
    throw err;
  }
  return data;
}

module.exports = {
  getAppsScriptConfig,
  callAppsScriptGet,
  callAppsScriptPost
};
