// Giao diện Cổng Phụ huynh (/ph/[token]) — 360px ưu tiên điện thoại, chữ >=16px, nút >=48px,
// nút "Chữ to", Sáng/Tối, 3 mục dưới (Hôm nay / Kết quả / Liên hệ), gộp nhiều con trên 1 điện thoại, in PDF 1 trang.
const STORE_KEY = 'edumax-ph-children-v1';
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtDateVn = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso || ''); };
const fmtTs = ms => ms ? new Date(Number(ms)).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

const loadChildren = () => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch { return []; } };
const saveChildren = arr => { try { localStorage.setItem(STORE_KEY, JSON.stringify(arr)); } catch { } };

const postPh = async (ep, body) => {
  const res = await fetch(`/api/ph/${ep}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Không thể kết nối máy chủ.');
  return data;
};

const root = document.getElementById('phApp');
const pathToken = (location.pathname.match(/^\/ph\/([^/?#]+)/) || [])[1] || '';

let state = {
  token: pathToken,
  deviceToken: '',
  tab: 'today',
  data: null,
  err: '',
  big: localStorage.getItem('edumax-ph-big') === '1',
  dark: localStorage.getItem('edumax-ph-dark') === '1',
};

const applyUiPrefs = () => {
  document.documentElement.dataset.big = state.big ? '1' : '0';
  document.documentElement.dataset.dark = state.dark ? '1' : '0';
};
applyUiPrefs();

function findSavedDevice(tok) {
  return loadChildren().find(c => c.token === tok)?.deviceToken || '';
}

function upsertChild(tok, devTok, name, cls) {
  const list = loadChildren().filter(c => c.token !== tok);
  list.unshift({ token: tok, deviceToken: devTok, name: name || 'Con', cls: cls || '' });
  saveChildren(list.slice(0, 6));
}

function renderTopBar() {
  const kids = loadChildren();
  return `
    <div class="hd noprint">
      <div class="brand"><img src="/logo.png" width="32" height="32" alt="" style="border-radius:8px"><span>EduMax · Phụ huynh</span></div>
      <div class="row" style="gap:6px">
        <button type="button" class="btn min" data-act="big">${state.big ? 'Chữ vừa' : 'Chữ to'}</button>
        <button type="button" class="btn min" data-act="dark">${state.dark ? 'Sáng' : 'Tối'}</button>
      </div>
    </div>
    ${kids.length > 1 && state.data ? `
      <div class="row noprint" style="margin-bottom:10px;gap:6px">
        ${kids.map(k => `<button type="button" class="btn min ${k.token === state.token ? 'pri' : ''}" data-act="switch" data-tok="${esc(k.token)}">${esc(k.name)}${k.cls ? ' (' + esc(k.cls) + ')' : ''}</button>`).join('')}
        <button type="button" class="btn min" data-act="addChild">+ Thêm con</button>
      </div>
    ` : ''}`;
}

function renderPinScreen() {
  root.innerHTML = `
    ${renderTopBar()}
    <div class="card">
      <h1 style="margin:0 0 6px;font-size:1.25em">Trang theo dõi dành cho phụ huynh</h1>
      <p class="mut sm" style="margin:0 0 14px">Nhập mã xác nhận 6 số do giáo viên cung cấp để xem tiến độ học tập của con. Thiết bị này sẽ được ghi nhớ trong 90 ngày.</p>
      ${state.err ? `<div class="card" style="background:#fee2e2;color:#991b1b;border-color:#fca5a5">${esc(state.err)}</div>` : ''}
      <form id="pinForm">
        <input id="pinIn" class="pin-in" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="000000" autocomplete="one-time-code" required>
        <button type="submit" class="btn pri" style="width:100%;margin-top:12px">Xác nhận và xem</button>
      </form>
    </div>`;
  const pf = document.getElementById('pinForm');
  pf?.addEventListener('submit', async e => {
    e.preventDefault();
    const pin = (document.getElementById('pinIn')?.value || '').trim();
    state.err = '';
    try {
      const r = await postPh('verify', { token: state.token, pin });
      state.deviceToken = r.device_token;
      await loadOverview();
    } catch (err) {
      state.err = err.message;
      renderPinScreen();
    }
  });
}

function renderDashboard() {
  const d = state.data;
  const s = d.student;
  let body = '';

  if (state.tab === 'today') {
    body = `
      <div class="card" style="border-left:4px solid var(--p)">
        <div class="sm mut">${esc(s.class_name)}${s.school ? ' · ' + esc(s.school) : ''}</div>
        <h1 style="margin:2px 0 6px;font-size:1.25em">${esc(s.name)}</h1>
        <p style="margin:0;font-weight:600">${esc(d.summary_sentence)}</p>
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:1.05em">Việc con cần làm (${d.todo.length})</h2>
        ${d.todo.length ? `<ul class="list">${d.todo.map(t => `
          <li>
            <b>${esc(t.title)}</b>
            <div class="sm mut">${t.due ? 'Hạn: ' + fmtTs(t.due) : 'Không giới hạn'} ${t.late ? '<span class="tag warn">Quá hạn</span>' : ''}</div>
          </li>`).join('')}</ul>` : '<p class="mut sm" style="margin:0">Con không còn bài nào chưa nộp.</p>'}
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:1.05em">Chuyên cần & học trên web</h2>
        <div class="row sp">
          <span>Có mặt: <b>${d.attendance.present}</b></span>
          <span>Muộn: <b>${d.attendance.late}</b></span>
          <span>Vắng: <b>${d.attendance.absent + d.attendance.excused}</b></span>
        </div>
        <p class="mut sm" style="margin:8px 0 0">Vào học trên EduMax 7 ngày qua: <b>${d.attendance.web_days_7d} ngày</b> · Lần gần nhất: ${esc(d.attendance.last_seen)}</p>
      </div>

      ${d.exams.length ? `
        <div class="card">
          <h2 style="margin:0 0 8px;font-size:1.05em">Lịch thi của con</h2>
          <ul class="list">${d.exams.map(e => `
            <li>
              <b>${esc(e.subject_name)}</b> — ${fmtDateVn(e.exam_date)} lúc <b>${esc(e.start_time)}</b> (${e.duration_min} phút)
              <div class="sm mut">Có mặt: ${esc(e.arrive_time)}${e.room_name ? ' · Phòng ' + esc(e.room_name) : ''}${e.sbd ? ' · SBD ' + esc(e.sbd) : ''}${e.seat_no ? ' · Ghế #' + e.seat_no : ''}</div>
              ${e.notes ? `<div class="sm">${esc(e.notes)}</div>` : ''}
            </li>`).join('')}</ul>
        </div>` : ''}

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:1.05em">Góc đồng hành cùng con</h2>
        <ul class="list">${d.tips.map(tp => `<li class="sm">${esc(tp)}</li>`).join('')}</ul>
      </div>`;
  } else if (state.tab === 'results') {
    const chartItems = [...d.results].slice(0, 8).reverse();
    body = `
      <div class="card">
        <div class="row sp">
          <h2 style="margin:0;font-size:1.05em">Tiến bộ của con</h2>
          <button type="button" class="btn min noprint" data-act="printPdf">In / Lưu PDF 1 trang</button>
        </div>
        <p class="sm" style="margin:8px 0 4px"><b>Điểm mạnh:</b> ${esc(d.strengths)}</p>
        <p class="sm" style="margin:0 0 8px"><b>Phần cần ôn:</b> ${esc(d.to_improve)}</p>
        ${chartItems.length >= 2 ? `
          <div class="bars">${chartItems.map(r => `
            <div>
              <small class="sm"><b>${r.score}</b></small>
              <i style="height:${Math.max(8, Math.min(100, Math.round(r.score * 10)))}%"></i>
            </div>`).join('')}</div>` : ''}
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:1.05em">Kết quả đã công bố (${d.results.length})</h2>
        ${d.results.length ? `<ul class="list">${d.results.map(r => `
          <li class="row sp">
            <div><b>${esc(r.title)}</b><div class="sm mut">${fmtTs(r.submitted)}</div>${r.comment ? `<div class="sm">${esc(r.comment)}</div>` : ''}</div>
            <b style="font-size:1.15em;color:var(--p)">${r.score}</b>
          </li>`).join('')}</ul>` : '<p class="mut sm" style="margin:0">Chưa có kết quả nào được công bố.</p>'}
      </div>

      <div class="card noprint">
        <div class="row sp">
          <span><b>Tổng kết tháng ${esc(d.month_key)}</b></span>
          ${d.month_acked
            ? '<span class="tag ok">✓ Đã xác nhận xem kết quả tháng này</span>'
            : '<button type="button" class="btn pri min" data-act="ack">Tôi đã xem kết quả tháng này</button>'}
        </div>
      </div>`;
  } else {
    body = `
      ${d.notices.length ? `
        <div class="card">
          <h2 style="margin:0 0 8px;font-size:1.05em">Thông báo của lớp</h2>
          <ul class="list">${d.notices.map(n => `<li><b>${esc(n.title)}</b><div class="sm mut">${fmtTs(n.created)}</div><p class="sm" style="margin:4px 0 0">${esc(n.body)}</p></li>`).join('')}</ul>
        </div>` : ''}

      <div class="card">
        <h2 style="margin:0 0 6px;font-size:1.05em">Nhắn giáo viên (${esc(s.teacher_name || 'GVCN')})</h2>
        <p class="mut sm" style="margin:0 0 10px">Giờ làm việc: ${esc(d.messaging.work_hours)}. Giáo viên sẽ phản hồi khi rảnh.</p>
        ${d.messaging.enabled ? `
          <form id="msgForm">
            <select id="msgKind" style="margin-bottom:8px">
              <option value="xin-nghi">Xin phép nghỉ</option>
              <option value="hoi-bai">Hỏi bài / tình hình học</option>
              <option value="gop-y">Góp ý</option>
            </select>
            <textarea id="msgBody" placeholder="Nhập lời nhắn ngắn gọn cho giáo viên..." maxlength="600" required></textarea>
            <button type="submit" class="btn pri" style="width:100%;margin-top:8px">Gửi tin nhắn</button>
          </form>
        ` : '<p class="mut sm">Giáo viên hiện đang tạm tắt nhận tin nhắn trực tuyến.</p>'}
      </div>

      ${d.messaging.messages.length ? `
        <div class="card">
          <h2 style="margin:0 0 8px;font-size:1.05em">Tin nhắn gần đây</h2>
          <ul class="list">${d.messaging.messages.map(m => `
            <li>
              <span class="tag">${esc(m.kind)}</span> <span class="sm mut">${fmtTs(m.created_at)}</span>
              <p class="sm" style="margin:4px 0">${esc(m.body)}</p>
              ${m.reply ? `<div class="sm" style="padding:8px;border-radius:8px;background:rgba(29,78,137,.08)"><b>Giáo viên trả lời:</b> ${esc(m.reply)}</div>` : '<div class="sm mut">Chưa có phản hồi</div>'}
            </li>`).join('')}</ul>
        </div>` : ''}

      <div class="card noprint">
        <h2 style="margin:0 0 6px;font-size:1.05em">Tiện ích trên điện thoại</h2>
        <p class="sm mut" style="margin:0 0 8px">Để mở nhanh như ứng dụng: bấm nút <b>Chia sẻ</b> (iPhone) hoặc menu <b>⋮</b> (Android) rồi chọn <b>"Thêm vào màn hình chính"</b>.</p>
        <button type="button" class="btn" data-act="addChild" style="width:100%">+ Thêm con khác trên điện thoại này</button>
      </div>`;
  }

  root.innerHTML = `
    ${renderTopBar()}
    ${body}
    <nav class="bnav noprint" role="tablist">
      <button type="button" data-tab="today" aria-selected="${state.tab === 'today'}">Hôm nay</button>
      <button type="button" data-tab="results" aria-selected="${state.tab === 'results'}">Kết quả</button>
      <button type="button" data-tab="contact" aria-selected="${state.tab === 'contact'}">Liên hệ</button>
    </nav>`;

  document.getElementById('msgForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const kind = document.getElementById('msgKind')?.value || 'hoi-bai';
    const bodyTxt = (document.getElementById('msgBody')?.value || '').trim();
    if (!bodyTxt) return;
    try {
      await postPh('message', { token: state.token, device_token: state.deviceToken, kind, body: bodyTxt });
      await loadOverview();
    } catch (err) { alert(err.message); }
  });
}

async function loadOverview() {
  try {
    state.data = await postPh('overview', { token: state.token, device_token: state.deviceToken });
    upsertChild(state.token, state.deviceToken, state.data.student.name, state.data.student.class_name);
    renderDashboard();
  } catch (err) {
    state.data = null;
    state.err = err.message;
    renderPinScreen();
  }
}

root.addEventListener('click', async e => {
  const tb = e.target.closest('[data-tab]');
  if (tb) { state.tab = tb.dataset.tab; renderDashboard(); window.scrollTo(0, 0); return; }
  const ab = e.target.closest('[data-act]');
  if (!ab) return;
  const act = ab.dataset.act;
  if (act === 'big') { state.big = !state.big; localStorage.setItem('edumax-ph-big', state.big ? '1' : '0'); applyUiPrefs(); state.data ? renderDashboard() : renderPinScreen(); }
  else if (act === 'dark') { state.dark = !state.dark; localStorage.setItem('edumax-ph-dark', state.dark ? '1' : '0'); applyUiPrefs(); state.data ? renderDashboard() : renderPinScreen(); }
  else if (act === 'printPdf') { window.print(); }
  else if (act === 'ack') {
    try { await postPh('ack', { token: state.token, device_token: state.deviceToken, month_key: state.data.month_key }); await loadOverview(); } catch (err) { alert(err.message); }
  } else if (act === 'switch') {
    state.token = ab.dataset.tok;
    state.deviceToken = findSavedDevice(state.token);
    history.replaceState(null, '', `/ph/${state.token}`);
    await loadOverview();
  } else if (act === 'addChild') {
    const rawUrl = prompt('Dán link phụ huynh của con thứ hai (https://edumax.id.vn/ph/...):');
    const m = rawUrl && rawUrl.match(/\/ph\/([^/?#\s]+)/);
    if (m) { state.token = m[1]; state.deviceToken = findSavedDevice(state.token); state.data = null; state.err = ''; history.replaceState(null, '', `/ph/${state.token}`); state.deviceToken ? await loadOverview() : renderPinScreen(); }
  }
});

state.deviceToken = findSavedDevice(state.token);
if (state.deviceToken) loadOverview(); else renderPinScreen();
