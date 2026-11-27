/* Deployment controls are independent of graph state and never contact the PC from Pages. */
(function () {
  'use strict';
  const config = globalThis.LEGAL_SOURCE_CONFIG || {};
  const byId = id => document.getElementById(id);
  const bar = byId('deployment-bar'), label = byId('deployment-label');
  const description = byId('deployment-description'), status = byId('deployment-status');
  const button = byId('deployment-check'), link = byId('deployment-link');
  const offlineNote = byId('deployment-offline-note');
  if (![bar, label, description, status, button, link, offlineNote].every(Boolean)) return;
  const PAGES = 'https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/';

  function safeURL(value, relative = false) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = relative ? new URL(value, location.href) : new URL(value);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) return null;
      return url;
    } catch { return null; }
  }
  function setLink(value, text) {
    const url = safeURL(value);
    link.hidden = !url;
    link.textContent = text;
    if (url) link.href = url.href;
    else link.removeAttribute('href');
  }

  if (config.deploymentMode !== 'docker') {
    bar.dataset.deployment = 'pages';
    bar.dataset.apiState = 'not-needed';
    label.textContent = 'Bản xem nhanh';
    description.textContent = 'Khám phá bộ dữ liệu đã công bố; nhập và xuất JSON trong trình duyệt.';
    status.hidden = true; button.hidden = true; offlineNote.hidden = true;
    setLink(config.fullAppUrl, 'Mở bản đầy đủ');
    return;
  }

  bar.dataset.deployment = 'docker';
  label.textContent = 'Bản đầy đủ';
  description.textContent = 'Đọc nguồn trực tiếp và khám phá graph khi dịch vụ hoạt động.';
  setLink(config.pagesUrl || PAGES, 'Bản xem nhanh');
  status.hidden = false; button.hidden = false;
  status.title = 'Kiểm tra dịch vụ của ứng dụng; chưa xác nhận kết nối tới VBPL.';
  button.title = 'Kiểm tra dịch vụ đọc URL, không tải văn bản từ VBPL.';
  let pending = null;

  function showState(state) {
    bar.dataset.apiState = state;
    status.textContent = state === 'checking' ? 'Dịch vụ đọc URL: Đang kiểm tra'
      : state === 'ready' ? 'Dịch vụ đọc URL: Sẵn sàng' : 'Dịch vụ đọc URL: Chưa kết nối';
    button.disabled = state === 'checking';
    offlineNote.hidden = state !== 'unavailable';
  }
  async function runCheck() {
    showState('checking');
    const url = safeURL(config.healthUrl || '/healthz', true);
    if (!url || url.origin !== new URL(location.href).origin || url.pathname !== '/healthz' || url.search || url.hash) {
      showState('unavailable'); return;
    }
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort(); reject(new Error('Healthcheck timed out'));
      }, 3000);
    });
    const work = async () => {
      const response = await fetch(url.href, { method: 'GET', credentials: 'omit', cache: 'no-store',
        redirect: 'error', mode: 'same-origin', signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok || response.status !== 200 || response.redirected
        || (response.url && response.url !== url.href)
        || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '')) throw new Error('Invalid health response');
      const length = Number(response.headers.get('Content-Length'));
      if (length > 2048) throw new Error('Health response too large');
      const text = await response.text();
      if (text.length > 2048) throw new Error('Health response too large');
      const body = JSON.parse(text);
      if (body?.status !== 'ok' || body?.service !== 'legal-kg-source-api') throw new Error('Unexpected service');
    };
    try { await Promise.race([work(), deadline]); showState('ready'); }
    catch { showState('unavailable'); }
    finally { clearTimeout(timer); controller.abort(); }
  }
  function check() {
    if (!pending) pending = runCheck().finally(() => { pending = null; });
    return pending;
  }
  button.addEventListener('click', check);
  void check();
})();
