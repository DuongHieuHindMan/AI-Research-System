// The sign-in gate served until the browser is signed in with a Gmail allowed by the owner.
const $ = id => document.getElementById(id);

async function call(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Lỗi ${res.status}`);
  return data;
}

function showError(message) {
  $('gateError').textContent = message;
  $('gateError').hidden = false;
}

const reload = () => location.reload();

function canUseGoogleOrigin() {
  return location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
}

function drawGoogleButton(clientId) {
  $('gateGoogle').hidden = false;
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = () => {
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: ({ credential }) => call('/api/auth/google', { credential }).then(reload, err => showError(err.message)),
    });
    window.google.accounts.id.renderButton($('gateGoogle'), {
      theme: 'filled_black',
      shape: 'pill',
      locale: 'vi',
      size: 'large',
      text: 'signin_with',
      width: 280,
    });
  };
  script.onerror = () => showError('Không tải được nút đăng nhập Google. Kiểm tra mạng hoặc trình chặn quảng cáo rồi thử lại.');
  document.head.append(script);
}

function showLanForm(requirePasscode) {
  const form = $('gateLan');
  form.hidden = false;
  if (requirePasscode) {
    $('gatePasscode').hidden = false;
    $('gatePasscode').required = true;
  }
  form.addEventListener('submit', async e => {
    e.preventDefault();
    $('gateError').hidden = true;
    const email = form.elements.email.value.trim();
    const passcode = form.elements.passcode.value;
    try {
      await call('/api/auth/lan', { email, passcode });
      reload();
    } catch (err) {
      showError(err.message);
    }
  });
}

try {
  const { clientId, user, lanPasscodeRequired } = await call('/api/me');
  if (user) {
    $('gateTitle').textContent = `Tài khoản ${user.email} chưa được cấp quyền`;
    $('gateGoogle').hidden = true;
    $('gateLan').hidden = true;
    $('gateSignOut').hidden = false;
    $('gateSignOut').addEventListener('click', () => call('/api/auth/logout', {}).then(reload, err => showError(err.message)));
  } else if (clientId && clientId !== 'local-demo' && canUseGoogleOrigin()) {
    drawGoogleButton(clientId);
  } else {
    showLanForm(Boolean(lanPasscodeRequired));
  }
} catch (err) {
  showError(err.message);
}
