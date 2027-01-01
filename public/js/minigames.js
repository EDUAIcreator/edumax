// 4 Minigame (2–3 phút) — Đợt 3 (public/js/minigames.js):
// Lật thẻ tìm cặp, Ô chữ, Đuổi hình bắt chữ (ảnh GV tải lên), Đố vui Tết.
import { $, api, html, put, st, modal, toast, esc } from './core.js';

const KIND_META = {
  memory: { icon: '🃏', name: 'Lật thẻ tìm cặp' },
  crossword: { icon: '🔤', name: 'Ô chữ' },
  picword: { icon: '🖼️', name: 'Đuổi hình bắt chữ' },
  tetquiz: { icon: '🏮', name: 'Đố vui Tết' },
};
const isTc = () => st.me && (st.me.role === 'teacher' || st.me.role === 'admin');
const isAdm = () => st.me && st.me.role === 'admin';

/* =========================================================================
 * 1. THẺ MINIGAME TRÊN TRANG HÔM NAY (MỤC d) & TAB SỰ KIỆN
 * ========================================================================= */
export function renderMinigamesShowcase(games) {
  const open = (games || []).filter(g => g.status === 'open');
  if (!open.length && !isTc()) return '';
  return html`
  <section class="hn-sec hn-reveal" id="hnMinigames">
    <div class="row sp" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
      <h2 class="hn-sec-t">🎮 Minigame giải trí 2–3 phút</h2>
      ${isTc() ? html`<button type="button" class="btn min pri" data-a="mgOpenCreate">+ Tạo Minigame</button>` : ''}
    </div>
    ${open.length ? html`
      <div class="mg-grid">
        ${open.map(g => {
          const m = KIND_META[g.kind] || { icon: '🎮', name: g.kind };
          return html`
          <article class="card mg-card">
            <div class="row sp"><span class="tag">${m.icon} ${m.name}</span><span class="mut sm">${g.plays || 0} lượt</span></div>
            <b style="display:block;margin:8px 0 6px" lang="vi">${g.title}</b>
            <div class="row" style="gap:6px;flex-wrap:wrap">
              <button type="button" class="btn pri min" data-a="mgPlay" data-id="${g.id}">Chơi ngay →</button>
              ${isTc() ? html`<button type="button" class="btn min" data-a="mgClose" data-id="${g.id}">Đóng</button>` : ''}
            </div>
          </article>`;
        })}
      </div>
    ` : html`<div class="card"><p class="mut sm" style="margin:0">Chưa mở minigame nào. Bấm "+ Tạo Minigame" để mở nhanh 1 trong 4 trò (có sẵn bộ mẫu).</p></div>`}
  </section>`;
}

/* =========================================================================
 * 2. CHƠI MINIGAME (4 TRÒ)
 * ========================================================================= */
export function openPlayMinigameModal(gameId, onDone) {
  const dlg = modal({
    title: '🎮 Minigame EduMax',
    wide: true,
    foot: false,
    body: html`<div id="mgRoot"><div class="sk"></div></div>`,
  });
  const root = $('#mgRoot', dlg);
  const t0 = Date.now();
  let g = null, result = null;

  const finish = async payload => {
    const durSec = Math.max(1, Math.round((Date.now() - t0) / 1000));
    const r = await api('minigameSubmit', { id: g.id, duration_sec: durSec, ...payload }).catch(e => { toast(e.message, true); return null; });
    if (!r) return;
    result = r;
    drawResult();
    onDone?.();
  };

  const drawResult = () => {
    put(root, html`
      <div class="card" style="text-align:center;padding:20px">
        <div style="font-size:2.6rem">🎉</div>
        <h2 style="margin:6px 0">Hoàn thành: ${result.score}/${result.max_score} điểm</h2>
        ${result.keyword ? html`<p>Từ khóa hàng dọc: <b class="tag ok" style="font-size:1.1em">${result.keyword}</b></p>` : ''}
        ${(result.details || []).length ? html`
          <div class="mt" style="text-align:left">
            ${result.details.map(d => html`
              <div class="cm-item" style="margin-bottom:6px">
                <span class="tag ${d.ok ? 'ok' : 'bad'}">${d.ok ? '✓ Đúng' : '✕ Chưa đúng'}</span>
                <div class="grow sm">Câu ${d.idx + 1}: Đáp án <b>${d.answer}</b>${d.explain ? ` — ${d.explain}` : ''}</div>
              </div>
            `)}
          </div>
        ` : ''}
        <div class="row mt" style="justify-content:center"><button type="button" class="btn pri" id="mgCloseBtn">Đóng</button></div>
      </div>`);
    $('#mgCloseBtn', root).onclick = () => dlg.close();
  };

  const drawMemory = () => {
    const pairs = g.data.pairs || [];
    const cards = [];
    pairs.forEach(([a, b, pid]) => {
      cards.push({ id: `a${pid}`, pid, txt: a, open: false, done: false });
      cards.push({ id: `b${pid}`, pid, txt: b, open: false, done: false });
    });
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    let flipped = [], moves = 0, matched = 0, lock = false;

    const renderMem = () => {
      put(root, html`
        <div class="row sp mb">
          <b>${g.title}</b>
          <span class="mut sm">Đã ghép: <b>${matched}/${pairs.length}</b> · Lượt lật: <b>${moves}</b></span>
        </div>
        <div class="mg-mem-grid">
          ${cards.map((c, idx) => html`
            <button type="button" class="mg-mem-card ${c.done ? 'done' : c.open ? 'open' : ''}" data-ci="${idx}" ${c.done ? 'disabled' : ''}>
              ${c.open || c.done ? esc(c.txt) : '❓'}
            </button>
          `)}
        </div>`);
      root.querySelectorAll('[data-ci]').forEach(btn => btn.onclick = () => {
        if (lock) return;
        const c = cards[+btn.dataset.ci];
        if (c.open || c.done) return;
        c.open = true; flipped.push(c); moves++;
        renderMem();
        if (flipped.length === 2) {
          lock = true;
          const [c1, c2] = flipped;
          if (c1.pid === c2.pid) {
            c1.done = c2.done = true; matched++; flipped = []; lock = false;
            renderMem();
            if (matched === pairs.length) setTimeout(() => finish({ matched }), 350);
          } else {
            setTimeout(() => { c1.open = c2.open = false; flipped = []; lock = false; renderMem(); }, 650);
          }
        }
      });
    };
    renderMem();
  };

  const drawCrossword = () => {
    const rows = g.data.rows || [];
    put(root, html`
      <h3 style="margin-top:0">${g.title}</h3>
      <p class="mut sm">Điền đáp án tiếng Việt không dấu (hoặc có dấu) vào từng hàng ngang:</p>
      <form id="mgCwForm">
        ${rows.map((r, i) => html`
          <label class="f">
            <span><b>Hàng ${i + 1} (${r.len} chữ):</b> ${r.clue}</span>
            <input name="a_${i}" autocomplete="off" placeholder="Nhập ${r.len} chữ cái..." required>
          </label>
        `)}
        <div class="row mt"><button class="btn pri">Kiểm tra & Hoàn thành</button></div>
      </form>`);
    $('#mgCwForm', root).onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      finish({ answers: rows.map((_, i) => String(fd.get('a_' + i) || '')) });
    };
  };

  const drawPicword = () => {
    const items = g.data.items || [];
    put(root, html`
      <h3 style="margin-top:0">${g.title}</h3>
      <form id="mgPwForm">
        ${items.map((it, i) => html`
          <div class="card mb">
            ${it.image_url ? html`<img src="${it.image_url}" alt="Hình câu ${i + 1}" class="mg-pw-img">` : html`<div class="mg-pw-emoji">${it.emoji || '🖼️'}</div>`}
            <div class="mut sm mt">Câu ${i + 1}${it.hint ? ' · ' + it.hint : ` · ${it.len} chữ cái`}</div>
            <input name="p_${i}" class="mt" autocomplete="off" placeholder="Nhập từ/cụm từ bạn đoán được..." required style="width:100%">
          </div>
        `)}
        <div class="row mt"><button class="btn pri">Nộp đáp án</button></div>
      </form>`);
    $('#mgPwForm', root).onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      finish({ answers: items.map((_, i) => String(fd.get('p_' + i) || '')) });
    };
  };

  const drawTetQuiz = () => {
    const qs = g.data.questions || [];
    const AL = 'ABCD';
    put(root, html`
      <h3 style="margin-top:0">${g.title}</h3>
      <form id="mgTqForm">
        ${qs.map((q, i) => html`
          <div class="card mb">
            <b>Câu ${i + 1}: ${q.q}</b>
            <div class="mt" style="display:flex;flex-direction:column;gap:6px">
              ${q.options.map((o, j) => html`
                <label class="chk"><input type="radio" name="q_${i}" value="${j}" required><span><b>${AL[j]}.</b> ${o}</span></label>
              `)}
            </div>
          </div>
        `)}
        <div class="row mt"><button class="btn pri">Chấm điểm</button></div>
      </form>`);
    $('#mgTqForm', root).onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      finish({ answers: qs.map((_, i) => Number(fd.get('q_' + i))) });
    };
  };

  api('minigameGet', { id: gameId }).then(res => {
    g = res;
    if (g.kind === 'memory') drawMemory();
    else if (g.kind === 'crossword') drawCrossword();
    else if (g.kind === 'picword') drawPicword();
    else if (g.kind === 'tetquiz') drawTetQuiz();
  }).catch(e => put(root, html`<p class="note warn">${esc(e.message)}</p>`));
}

/* =========================================================================
 * 3. HỘP THOẠI GIÁO VIÊN TẠO MINIGAME (CHỌN BỘ MẪU HOẶC TỰ NHẬP / TẢI ẢNH)
 * ========================================================================= */
export function openCreateMinigameModal(classes, onCreated) {
  let picB64 = '', picName = '';
  const dlg = modal({
    title: '🎮 Tạo Minigame mới (4 trò)',
    wide: true,
    okText: 'Mở Minigame',
    body: html`
      <div class="fg">
        <label class="f"><span>Chọn trò chơi</span>
          <select name="kind" id="mgKindSel">
            <option value="memory">🃏 Lật thẻ tìm cặp</option>
            <option value="crossword">🔤 Ô chữ</option>
            <option value="picword">🖼️ Đuổi hình bắt chữ (ảnh tải lên)</option>
            <option value="tetquiz">🏮 Đố vui Tết</option>
          </select>
        </label>
        <label class="f"><span>Phạm vi</span>
          <select name="scope">
            ${isAdm() ? html`<option value="school">Toàn trường (Quản trị)</option>` : ''}
            <option value="class" selected>Lớp mình dạy</option>
          </select>
        </label>
      </div>
      <label class="f mt"><span>Tên Minigame (để trống dùng tên mẫu)</span><input name="title" placeholder="VD: Lật thẻ ôn nhanh Chương 1"></label>
      <div class="mt">
        <span class="lab">Chọn lớp tham gia:</span>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:4px">
          ${classes.map(c => html`<label class="chk"><input type="checkbox" name="cid_${c.id}"><span>${c.name}</span></label>`)}
        </div>
      </div>
      <label class="chk mt"><input type="checkbox" name="use_preset" id="mgPresetCb" checked><span>Dùng bộ câu mẫu có sẵn (mở chơi ngay trong 1 bấm)</span></label>
      <div id="mgCustomBox" class="mt" hidden></div>
    `,
    ok: async f => {
      const classIds = classes.filter(c => f['cid_' + c.id]).map(c => c.id);
      const usePreset = !!f.use_preset;
      let content = {};
      if (!usePreset) {
        if (f.kind === 'memory') {
          const pairs = String(f.mem_lines || '').split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0] && p[1]);
          content = { pairs };
        } else if (f.kind === 'crossword') {
          const rows = String(f.cw_lines || '').split('\n').map(l => {
            const [clue, answer] = l.split('|').map(x => (x || '').trim());
            return { clue, answer };
          }).filter(r => r.clue && r.answer);
          content = { keyword: f.cw_key || '', rows };
        } else if (f.kind === 'picword') {
          content = { items: [{ image_b64: picB64 || undefined, image_name: picName || undefined, emoji: '🖼️', hint: f.pw_hint || '', answer: f.pw_ans || '' }] };
        } else if (f.kind === 'tetquiz') {
          const qs = String(f.tq_lines || '').split('\n').map(l => {
            const parts = l.split('|').map(x => x.trim());
            return parts.length >= 6 ? { q: parts[0], options: parts.slice(1, 5), answer: Math.max(0, Number(parts[5]) - 1), explain: parts[6] || '' } : null;
          }).filter(Boolean);
          content = { questions: qs };
        }
      }
      const r = await api('minigameCreate', { kind: f.kind, title: f.title, scope: f.scope, class_ids: classIds, use_preset: usePreset, content });
      toast(`Đã mở Minigame: ${r.title}`);
      await onCreated?.(r.id);
    },
  });

  const kSel = $('#mgKindSel', dlg), pCb = $('#mgPresetCb', dlg), cBox = $('#mgCustomBox', dlg);
  const drawCustom = () => {
    cBox.hidden = pCb.checked;
    if (pCb.checked) return;
    const k = kSel.value;
    if (k === 'memory') {
      put(cBox, html`<label class="f"><span>Mỗi dòng 1 cặp (Mặt 1 | Mặt 2)</span><textarea name="mem_lines" rows="5" placeholder="Axit | Quỳ tím hóa đỏ&#10;Bazơ | Quỳ tím hóa xanh&#10;H2O | Nước"></textarea></label>`);
    } else if (k === 'crossword') {
      put(cBox, html`<label class="f"><span>Từ khóa hàng dọc</span><input name="cw_key" placeholder="VD: XUAN"></label><label class="f"><span>Mỗi dòng 1 hàng ngang (Gợi ý | Đáp án)</span><textarea name="cw_lines" rows="5" placeholder="Mùa đầu năm | XUAN&#10;Bánh vuông ngày Tết | BANHCHUNG"></textarea></label>`);
    } else if (k === 'picword') {
      put(cBox, html`
        <div class="row" style="gap:8px;align-items:center"><label class="btn min" style="cursor:pointer">Tải ảnh câu đố<input type="file" id="mgPwFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label><span class="mut sm" id="mgPwLbl">Chọn ảnh PNG/JPG/WEBP (tối đa 5 MB)</span></div>
        <label class="f mt"><span>Gợi ý (số từ / chữ cái)</span><input name="pw_hint" placeholder="VD: 2 từ (7 chữ cái)"></label>
        <label class="f"><span>Đáp án đúng</span><input name="pw_ans" placeholder="VD: hai loc"></label>`);
      const fi = $('#mgPwFile', cBox);
      if (fi) fi.onchange = () => {
        const f = fi.files?.[0];
        if (!f) return;
        const rd = new FileReader();
        rd.onload = () => { picB64 = String(rd.result || ''); picName = f.name; $('#mgPwLbl', cBox).textContent = f.name; };
        rd.readAsDataURL(f);
      };
    } else if (k === 'tetquiz') {
      put(cBox, html`<label class="f"><span>Mỗi dòng 1 câu: Câu hỏi | A | B | C | D | Đáp án (1-4) | Giải thích</span><textarea name="tq_lines" rows="5" placeholder="Năm 2027 là năm gì? | Bính Ngọ | Đinh Mùi | Mậu Thân | Ất Tỵ | 2 | Năm Đinh Mùi"></textarea></label>`);
    }
  };
  kSel.onchange = drawCustom;
  pCb.onchange = drawCustom;
}
