function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapPage(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — TestGenAI</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #e2e8f0; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 28px; max-width: 440px; width: 100%; box-shadow: 0 20px 50px rgba(0,0,0,0.4); }
    h1 { margin: 0 0 8px; font-size: 22px; color: #f8fafc; }
    p { margin: 0 0 18px; color: #94a3b8; line-height: 1.5; font-size: 14px; }
    label { display: block; font-size: 13px; color: #cbd5e1; margin-bottom: 6px; font-weight: 600; }
    input[type="text"] { width: 100%; box-sizing: border-box; padding: 12px; font-size: 18px; letter-spacing: 2px; text-transform: uppercase; text-align: center; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #f8fafc; margin-bottom: 16px; font-family: monospace; }
    .btn { display: block; width: 100%; padding: 12px 16px; border: none; border-radius: 8px; font-size: 15px; font-weight: 600; cursor: pointer; margin-bottom: 10px; }
    .btn-github { background: #24292f; color: #fff; border: 1px solid #475569; }
    .btn-github:hover { background: #2f363d; }
    .btn-google { background: #fff; color: #0f172a; }
    .btn-google:hover { background: #e2e8f0; }
    .btn-approve { background: #16a34a; color: #fff; }
    .btn-approve:hover { background: #15803d; }
    .btn-deny { background: transparent; color: #f87171; border: 1px solid #7f1d1d; }
    .btn-deny:hover { background: rgba(239, 68, 68, 0.1); }
    .meta { background: #0f172a; border: 1px solid #334155; border-radius: 8px; padding: 12px 14px; margin-bottom: 18px; font-size: 13px; }
    .meta div { margin-bottom: 6px; }
    .meta div:last-child { margin-bottom: 0; }
    .meta strong { color: #f8fafc; }
    .alert { background: rgba(239,68,68,0.15); border: 1px solid #ef4444; color: #fca5a5; padding: 10px 12px; border-radius: 8px; margin-bottom: 16px; font-size: 13px; }
    .ok { color: #4ade80; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">${body}</div>
</body>
</html>`;
}

export function renderActivatePage(options: {
  prefillCode?: string;
  error?: string;
  githubEnabled: boolean;
  googleEnabled: boolean;
}): string {
  const errorBlock = options.error
    ? `<div class="alert">${escapeHtml(options.error)}</div>`
    : '';
  const codeValue = options.prefillCode ? escapeHtml(options.prefillCode) : '';

  const githubBtn = options.githubEnabled
    ? `<button class="btn btn-github" type="submit" name="provider" value="github">Continue with GitHub</button>`
    : '';
  const googleBtn = options.googleEnabled
    ? `<button class="btn btn-google" type="submit" name="provider" value="google">Continue with Google</button>`
    : '';
  const noProviders =
    !options.githubEnabled && !options.googleEnabled
      ? `<div class="alert">No OAuth providers are configured on this server.</div>`
      : '';

  return wrapPage(
    'Device Activation',
    `<h1>Authorize TestGenAI</h1>
     <p>Enter the 8-character code displayed in your CLI or VS Code extension and choose how to sign in.</p>
     ${errorBlock}
     ${noProviders}
     <form method="POST" action="/auth/device/start-oauth">
       <label for="user_code">Device Code</label>
       <input id="user_code" name="user_code" type="text" maxlength="9" placeholder="XXXX-XXXX" value="${codeValue}" required autocomplete="off" />
       ${githubBtn}
       ${googleBtn}
     </form>`,
  );
}

export function renderConfirmPage(options: {
  userCode: string;
  clientType: string;
  deviceLabel: string;
  accountLogin: string;
  provider: string;
  ip: string;
  timestampIso: string;
  csrfNonce: string;
}): string {
  return wrapPage(
    'Confirm Authorization',
    `<h1>Confirm Device Sign-In</h1>
     <p>Only click <strong>Approve</strong> if you initiated this sign-in on the device shown below.</p>
     <div class="meta">
       <div>Signed in as: <strong>${escapeHtml(options.accountLogin)}</strong> (${escapeHtml(options.provider)})</div>
       <div>Client: <strong>${escapeHtml(options.clientType.toUpperCase())}</strong></div>
       <div>Device: <strong>${escapeHtml(options.deviceLabel)}</strong></div>
       <div>Code: <strong>${escapeHtml(options.userCode)}</strong></div>
       <div>Request IP: <strong>${escapeHtml(options.ip)}</strong></div>
       <div>Time (UTC): <strong>${escapeHtml(options.timestampIso)}</strong></div>
     </div>
     <form method="POST" action="/auth/device/approve">
       <input type="hidden" name="csrf_nonce" value="${escapeHtml(options.csrfNonce)}" />
       <button class="btn btn-approve" type="submit" name="decision" value="approve">Approve</button>
       <button class="btn btn-deny" type="submit" name="decision" value="deny">Deny</button>
     </form>`,
  );
}

export function renderStatusPage(options: {
  title: string;
  heading: string;
  message: string;
  success?: boolean;
}): string {
  const cls = options.success ? ' class="ok"' : '';
  return wrapPage(
    options.title,
    `<h1${cls}>${escapeHtml(options.heading)}</h1>
     <p>${escapeHtml(options.message)}</p>`,
  );
}
