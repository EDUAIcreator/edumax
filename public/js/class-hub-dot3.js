// Nâng cấp "Lớp của tôi" — Đợt 3 (public/js/class-hub-dot3.js):
// - C.7 Tổ & hoạt động: chia tổ (ngẫu nhiên / cân bằng trình độ), sơ đồ chỗ ngồi lớp học (riêng khỏi phòng thi),
//   công cụ trên lớp (gọi tên không lặp, đếm giờ, đo tiếng ồn CHỈ xử lý tại máy không ghi âm, bình chọn nhanh, toàn màn hình),
//   ghi nhận việc tốt, thử thách chung, mở Đấu trường.
// - C.8 Phân tích & Cài đặt: phân bố điểm, chủ đề yếu + giao bài ôn, "Cần hỗ trợ" tối đa 10 em (chỉ GV thấy),
//   giáo viên cùng dạy phân quyền từng mục.
// - D.5 Học sinh Lớp em: bình chọn nhanh, thử thách chung, gửi lời cảm ơn bạn.
import { $, api, html, put, modal, toast, dt, num, empty, confirm } from './core.js';

/* =========================================================================
 * 1. TỔ & HOẠT ĐỘNG + CÔNG CỤ TRÊN LỚP + SƠ ĐỒ LỚP HỌC (C.7)
 * ========================================================================= */
export async function renderTeacherTeamsActivitiesTab(host, classId) {
  let sub = 'teams'; // teams | seating | tools | activities
  let noiseStream = null, noiseRaf = 0;
  const stopNoise = () => {
    if (noiseRaf) cancelAnimationFrame(noiseRaf);
    noiseRaf = 0;
    if (noiseStream) { noiseStream.getTracks().forEach(t => t.stop()); noiseStream = null; }
  };

  const draw = async () => {
    stopNoise();
    put(host, html`<div class="card"><p class="mut">Đang tải Tổ & hoạt động...</p></div>`);

    const nav = html`
      <div class="row sp wrap mb" style="gap:8px">
        <div class="row wrap" style="gap:6px">
          <button type="button" class="btn sm ${sub === 'teams' ? 'pri' : ''}" data-t3sub="teams">👥 Chia tổ</button>
          <button type="button" class="btn sm ${sub === 'seating' ? 'pri' : ''}" data-t3sub="seating">🪑 Sơ đồ lớp học</button>
          <button type="button" class="btn sm ${sub === 'tools' ? 'pri' : ''}" data-t3sub="tools">🧰 Công cụ trên lớp</button>
          <button type="button" class="btn sm ${sub === 'activities' ? 'pri' : ''}" data-t3sub="activities">🌟 Việc tốt & Thử thách</button>
        </div>
        <a class="btn sm ok" href="#/dau-truong">⚔ Mở trận Đấu trường</a>
      </div>
    `;

    const bindNav = () => host.querySelectorAll('[data-t3sub]').forEach(b => b.addEventListener('click', () => { sub = b.dataset.t3sub; draw(); }));

    if (sub === 'teams') {
      const seat = await api('classSeatingGet', { class_id: classId });
      const byTeam = {};
      for (const s of seat.students) (byTeam[s.team_name || 'Chưa phân tổ'] ||= []).push(s);
      put(host, html`
        <div class="card">
          ${nav}
          <div class="row sp wrap" style="gap:8px">
            <div>
              <h2 style="margin:0">Chia tổ lớp học</h2>
              <p class="mut sm" style="margin:2px 0 0">Chia ngẫu nhiên hoặc cân bằng trình độ (tiêu chí trình độ chỉ dùng nội bộ, <b>không</b> hiện cho học sinh).</p>
            </div>
            <div class="row wrap" style="gap:6px">
              <label class="row" style="gap:4px"><span class="sm">Số tổ:</span><input id="t3NumTeams" type="number" min="2" max="12" value="4" style="width:64px"></label>
              <button type="button" class="btn sm" id="t3Rand">🎲 Chia ngẫu nhiên</button>
              <button type="button" class="btn sm pri" id="t3Bal">⚖ Chia cân bằng</button>
            </div>
          </div>
          <div class="ch-4col mt">
            ${Object.entries(byTeam).map(([tn, list]) => html`
              <div class="card" style="margin:0">
                <div class="row sp"><b>${tn}</b><span class="badge">${list.length} em</span></div>
                <ul class="list mt">${list.map(s => html`<li><span>${s.name}</span>${s.role_title ? html`<span class="badge ok">${s.role_title}</span>` : ''}</li>`)}</ul>
              </div>
            `)}
          </div>
        </div>
      `);
      bindNav();
      const runSplit = async mode => {
        const n = Number($('#t3NumTeams', host)?.value) || 4;
        const r = await api('classTeamsAutoAssign', { class_id: classId, mode, num_teams: n });
        toast(`Đã chia ${r.assigned} học sinh vào ${r.num_teams} tổ (${mode === 'balanced' ? 'cân bằng' : 'ngẫu nhiên'}).`);
        draw();
      };
      $('#t3Rand', host)?.addEventListener('click', () => runSplit('random'));
      $('#t3Bal', host)?.addEventListener('click', () => runSplit('balanced'));
      return;
    }

    if (sub === 'seating') {
      const seat = await api('classSeatingGet', { class_id: classId });
      let cols = seat.cols || 4, rows = seat.rows || 6, perDesk = seat.per_desk || 2;
      let seats = { ...(seat.seats || {}) };
      let pickedKey = null;
      const stuMap = Object.fromEntries(seat.students.map(s => [s.id, s]));

      const renderChart = () => {
        const seatedIds = new Set(Object.values(seats).filter(Boolean));
        const unseated = seat.students.filter(s => !seatedIds.has(s.id));
        put(host, html`
          <div class="card">
            ${nav}
            <div class="row sp wrap" style="gap:8px">
              <div>
                <h2 style="margin:0">Sơ đồ chỗ ngồi trong lớp</h2>
                <p class="mut sm" style="margin:2px 0 0">Tách riêng hoàn toàn khỏi sơ đồ phòng thi. Chạm 2 ghế để đổi chỗ nhau.</p>
              </div>
              <div class="row wrap" style="gap:6px">
                <label class="sm">Dãy <input id="scCols" type="number" min="1" max="8" value="${cols}" style="width:52px"></label>
                <label class="sm">Bàn/dãy <input id="scRows" type="number" min="1" max="10" value="${rows}" style="width:52px"></label>
                <label class="sm">Ghế/bàn <input id="scPer" type="number" min="1" max="4" value="${perDesk}" style="width:52px"></label>
                <button type="button" class="btn sm" id="scAuto">⚡ Xếp tự động</button>
                <button type="button" class="btn sm ok" id="scSave">💾 Lưu sơ đồ</button>
                <button type="button" class="btn sm" id="scPrint">🖨 In sơ đồ</button>
              </div>
            </div>
            <div class="note mt" style="text-align:center;font-weight:700">BẢNG LỚP · BÀN GIÁO VIÊN</div>
            <div class="ch-seat-board mt" style="grid-template-columns:repeat(${cols},minmax(140px,1fr))">
              ${Array.from({ length: cols }, (_, cIdx) => html`
                <div class="ch-seat-col">
                  <div class="mut sm" style="text-align:center;font-weight:700">Dãy ${cIdx + 1}</div>
                  ${Array.from({ length: rows }, (_, rIdx) => html`
                    <div class="ch-seat-desk" style="grid-template-columns:repeat(${perDesk},1fr)">
                      ${Array.from({ length: perDesk }, (_, sIdx) => {
                        const key = `${cIdx}-${rIdx}-${sIdx}`;
                        const uid = seats[key];
                        const st = uid ? stuMap[uid] : null;
                        return html`
                          <button type="button" class="ch-seat-btn ${pickedKey === key ? 'picked' : ''} ${st ? 'filled' : ''}" data-skey="${key}">
                            ${st ? html`<b>${st.name}</b><small>${st.team_name || ''}</small>` : html`<span class="mut">Trống</span>`}
                          </button>
                        `;
                      })}
                    </div>
                  `)}
                </div>
              `)}
            </div>
            ${unseated.length ? html`<p class="mut sm mt">Chưa xếp chỗ (${unseated.length} em): ${unseated.map(s => s.name).join(', ')}</p>` : ''}
          </div>
        `);
        bindNav();
        $('#scCols', host)?.addEventListener('change', e => { cols = Math.max(1, Math.min(8, Number(e.target.value) || 4)); renderChart(); });
        $('#scRows', host)?.addEventListener('change', e => { rows = Math.max(1, Math.min(10, Number(e.target.value) || 6)); renderChart(); });
        $('#scPer', host)?.addEventListener('change', e => { perDesk = Math.max(1, Math.min(4, Number(e.target.value) || 2)); renderChart(); });
        $('#scAuto', host)?.addEventListener('click', () => {
          seats = {};
          let i = 0;
          for (let cIdx = 0; cIdx < cols; cIdx++)
            for (let rIdx = 0; rIdx < rows; rIdx++)
              for (let sIdx = 0; sIdx < perDesk; sIdx++)
                if (i < seat.students.length) seats[`${cIdx}-${rIdx}-${sIdx}`] = seat.students[i++].id;
          renderChart();
        });
        host.querySelectorAll('[data-skey]').forEach(btn => btn.addEventListener('click', () => {
          const k = btn.dataset.skey;
          if (!pickedKey) { pickedKey = k; renderChart(); return; }
          if (pickedKey === k) { pickedKey = null; renderChart(); return; }
          const tmp = seats[pickedKey] || null;
          seats[pickedKey] = seats[k] || null;
          seats[k] = tmp;
          if (!seats[pickedKey]) delete seats[pickedKey];
          if (!seats[k]) delete seats[k];
          pickedKey = null;
          renderChart();
        }));
        $('#scSave', host)?.addEventListener('click', async () => {
          await api('classSeatingSave', { class_id: classId, cols, rows, per_desk: perDesk, seats });
          toast('Đã lưu sơ đồ chỗ ngồi lớp học.');
        });
        $('#scPrint', host)?.addEventListener('click', () => window.print());
      };
      renderChart();
      return;
    }

    if (sub === 'tools') {
      const [seat, polls] = await Promise.all([
        api('classSeatingGet', { class_id: classId }),
        api('classPollList', { class_id: classId }),
      ]);
      const calledSet = new Set();
      let timerLeft = 180, timerIv = null;

      put(host, html`
        <div class="card" id="t3ToolsRoot">
          ${nav}
          <div class="row sp wrap mb">
            <h2 style="margin:0">Công cụ trên lớp</h2>
            <button type="button" class="btn sm" id="t3Fs">⛶ Chiếu toàn màn hình</button>
          </div>
          <div class="ch-tools-grid">
            <div class="card" style="margin:0">
              <h3 style="margin-top:0">🎯 Gọi tên ngẫu nhiên (không lặp)</h3>
              <div id="t3PickOut" style="font-size:1.5rem;font-weight:800;min-height:42px;color:var(--p);text-align:center;padding:8px 0">—</div>
              <div class="row sp">
                <button type="button" class="btn pri" id="t3PickBtn">Gọi 1 em</button>
                <button type="button" class="btn sm" id="t3PickReset">Làm mới</button>
              </div>
              <div class="mut sm mt" id="t3PickStat">Đã gọi: 0 / ${seat.students.length}</div>
            </div>

            <div class="card" style="margin:0">
              <h3 style="margin-top:0">⏱ Đếm giờ thảo luận</h3>
              <div id="t3TimerOut" style="font-size:2rem;font-weight:800;text-align:center;padding:6px 0">03:00</div>
              <div class="row wrap" style="gap:6px;justify-content:center">
                <button type="button" class="btn sm" data-t3sec="60">1p</button>
                <button type="button" class="btn sm" data-t3sec="180">3p</button>
                <button type="button" class="btn sm" data-t3sec="300">5p</button>
                <button type="button" class="btn sm pri" id="t3TimerStart">▶ Bắt đầu</button>
                <button type="button" class="btn sm" id="t3TimerStop">⏸ Dừng</button>
              </div>
            </div>

            <div class="card" style="margin:0">
              <h3 style="margin-top:0">🔊 Đo tiếng ồn lớp học</h3>
              <p class="mut sm">Chỉ xử lý trực tiếp trên máy của bạn, <b>không ghi âm</b> và không gửi âm thanh lên máy chủ.</p>
              <div style="height:18px;background:var(--soft);border-radius:999px;overflow:hidden;margin:10px 0">
                <div id="t3NoiseBar" style="height:100%;width:0%;background:#16A34A;transition:width .1s"></div>
              </div>
              <div class="row sp">
                <span id="t3NoiseLbl" class="sm mut">Đang tắt</span>
                <button type="button" class="btn sm pri" id="t3NoiseToggle">Bật đo tiếng ồn</button>
              </div>
            </div>

            <div class="card" style="margin:0">
              <div class="row sp"><h3 style="margin:0">📊 Bình chọn nhanh</h3><button type="button" class="btn sm pri" id="t3PollNew">+ Tạo</button></div>
              ${!polls.length ? html`<p class="mut sm mt">Chưa có bình chọn nào.</p>` : html`
                <div class="mt">
                  ${polls.slice(0, 3).map(p => html`
                    <div style="padding:8px 0;border-bottom:1px solid var(--line)">
                      <div class="row sp"><b>${p.question}</b><span class="badge">${p.total_votes} phiếu</span></div>
                      ${p.options.map((opt, idx) => {
                        const pct = p.total_votes ? Math.round((p.counts[idx] / p.total_votes) * 100) : 0;
                        return html`<div class="sm mt">${opt}: <b>${p.counts[idx]}</b> (${pct}%)</div>`;
                      })}
                      ${!p.closed ? html`<button type="button" class="btn sm mt" data-poll-close="${p.id}">Đóng bình chọn</button>` : html`<span class="mut sm">Đã đóng</span>`}
                    </div>
                  `)}
                </div>
              `}
            </div>
          </div>
        </div>
      `);
      bindNav();
      $('#t3Fs', host)?.addEventListener('click', () => {
        const el = $('#t3ToolsRoot', host);
        if (!document.fullscreenElement) el?.requestFullscreen?.().catch(() => {});
        else document.exitFullscreen?.().catch(() => {});
      });
      $('#t3PickBtn', host)?.addEventListener('click', () => {
        const rem = seat.students.filter(s => !calledSet.has(s.id));
        if (!rem.length) { toast('Đã gọi hết danh sách lớp! Bấm Làm mới để bắt đầu vòng mới.'); return; }
        const chosen = rem[Math.floor(Math.random() * rem.length)];
        calledSet.add(chosen.id);
        $('#t3PickOut', host).textContent = chosen.name;
        $('#t3PickStat', host).textContent = `Đã gọi: ${calledSet.size} / ${seat.students.length}`;
      });
      $('#t3PickReset', host)?.addEventListener('click', () => {
        calledSet.clear();
        $('#t3PickOut', host).textContent = '—';
        $('#t3PickStat', host).textContent = `Đã gọi: 0 / ${seat.students.length}`;
      });
      const fmtT = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      host.querySelectorAll('[data-t3sec]').forEach(b => b.addEventListener('click', () => {
        clearInterval(timerIv); timerIv = null; timerLeft = Number(b.dataset.t3sec); $('#t3TimerOut', host).textContent = fmtT(timerLeft);
      }));
      $('#t3TimerStart', host)?.addEventListener('click', () => {
        if (timerIv) return;
        timerIv = setInterval(() => {
          timerLeft = Math.max(0, timerLeft - 1);
          const el = $('#t3TimerOut', host);
          if (el) el.textContent = fmtT(timerLeft);
          if (timerLeft === 0) { clearInterval(timerIv); timerIv = null; toast('Hết giờ thảo luận!'); }
        }, 1000);
      });
      $('#t3TimerStop', host)?.addEventListener('click', () => { clearInterval(timerIv); timerIv = null; });
      $('#t3NoiseToggle', host)?.addEventListener('click', async e => {
        if (noiseStream) {
          stopNoise();
          e.target.textContent = 'Bật đo tiếng ồn';
          $('#t3NoiseLbl', host).textContent = 'Đang tắt';
          $('#t3NoiseBar', host).style.width = '0%';
          return;
        }
        try {
          noiseStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const src = ctx.createMediaStreamSource(noiseStream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          e.target.textContent = 'Tắt đo tiếng ồn';
          const tick = () => {
            if (!noiseStream) return;
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / data.length;
            const pct = Math.min(100, Math.round((avg / 120) * 100));
            const bar = $('#t3NoiseBar', host), lbl = $('#t3NoiseLbl', host);
            if (bar) { bar.style.width = `${pct}%`; bar.style.background = pct > 75 ? '#DC2626' : pct > 45 ? '#F59E0B' : '#16A34A'; }
            if (lbl) lbl.textContent = pct > 75 ? 'Quá ồn! Cần giữ trật tự' : pct > 45 ? 'Mức trao đổi vừa phải' : 'Yên tĩnh tốt';
            noiseRaf = requestAnimationFrame(tick);
          };
          tick();
        } catch { toast('Không truy cập được micro trên thiết bị này.', true); }
      });
      $('#t3PollNew', host)?.addEventListener('click', () => modal({
        title: 'Tạo bình chọn nhanh',
        okText: 'Mở bình chọn',
        body: html`
          <label class="f"><span>Câu hỏi bình chọn</span><input name="question" required maxlength="200" placeholder="VD: Cả lớp đã hiểu bài hôm nay chưa?"></label>
          <label class="f mt"><span>Các lựa chọn (mỗi dòng 1 lựa chọn)</span><textarea name="options" rows="4" required>Rất hiểu\nHiểu cơ bản\nCần giảng lại</textarea></label>
        `,
        ok: async f => {
          const options = String(f.options || '').split('\n').map(x => x.trim()).filter(Boolean);
          await api('classPollCreate', { class_id: classId, question: f.question, options });
          toast('Đã mở bình chọn nhanh.');
          draw();
        },
      }));
      host.querySelectorAll('[data-poll-close]').forEach(b => b.addEventListener('click', async () => {
        await api('classPollClose', { class_id: classId, poll_id: b.dataset.pollClose, closed: true });
        draw();
      }));
      return;
    }

    // activities: Good deeds + Class Challenges
    const [seat, kudos, challenges] = await Promise.all([
      api('classSeatingGet', { class_id: classId }),
      api('classKudosList', { class_id: classId }),
      api('classChallengeList', { class_id: classId }),
    ]);
    put(host, html`
      <div class="card">
        ${nav}
        <div class="row sp wrap">
          <h2 style="margin:0">Thử thách chung của lớp</h2>
          <button type="button" class="btn sm pri" id="t3ChAdd">+ Tạo thử thách</button>
        </div>
        ${!challenges.length ? html`<p class="mut sm mt">Chưa có thử thách chung nào.</p>` : html`
          <div class="mt">
            ${challenges.map(ch => {
              const pct = Math.min(100, Math.round((ch.current / Math.max(1, ch.target)) * 100));
              return html`
                <div class="card" style="margin-bottom:8px">
                  <div class="row sp wrap"><b>🏆 ${ch.title}</b><span><b>${ch.current}/${ch.target}</b> ${ch.unit} (${pct}%)</span></div>
                  <div style="height:10px;background:var(--soft);border-radius:999px;overflow:hidden;margin:6px 0"><div style="height:100%;width:${pct}%;background:var(--p)"></div></div>
                  <div class="row" style="gap:6px">
                    <button type="button" class="btn sm" data-ch-inc="${ch.id}" data-cur="${ch.current}" data-tgt="${ch.target}" data-title="${ch.title}" data-unit="${ch.unit}">+ Cập nhật tiến độ</button>
                    <button type="button" class="btn sm" data-ch-del="${ch.id}">🗑</button>
                  </div>
                </div>
              `;
            })}
          </div>
        `}
        <div class="row sp wrap mt">
          <h2 style="margin:0">Ghi nhận việc tốt & Lời cảm ơn</h2>
          <button type="button" class="btn sm ok" id="t3KudosAdd">+ Ghi nhận việc tốt</button>
        </div>
        ${!kudos.length ? html`<p class="mut sm mt">Chưa có ghi nhận nào.</p>` : html`
          <ul class="list mt">${kudos.map(k => html`<li><div class="grow"><span class="badge ${k.kind === 'good_deed' ? 'ok' : ''}">${k.kind === 'good_deed' ? '🌟 Việc tốt' : '💐 Cảm ơn bạn'}</span> <b>${k.to_name}</b>: ${k.message}<div class="sub">Từ ${k.from_name} · ${dt(k.created)}</div></div></li>`)}</ul>
        `}
      </div>
    `);
    bindNav();
    $('#t3ChAdd', host)?.addEventListener('click', () => modal({
      title: 'Tạo thử thách chung của lớp',
      okText: 'Tạo thử thách',
      body: html`
        <label class="f"><span>Tên thử thách</span><input name="title" required placeholder="VD: Cả lớp đạt 100 lượt luyện tập tuần này"></label>
        <div class="row mt" style="gap:8px">
          <label class="f grow"><span>Mục tiêu</span><input name="target" type="number" min="1" value="100"></label>
          <label class="f grow"><span>Đơn vị</span><input name="unit" value="lượt"></label>
        </div>
      `,
      ok: async f => {
        await api('classChallengeSave', { class_id: classId, title: f.title, target: Number(f.target) || 100, current: 0, unit: f.unit });
        toast('Đã tạo thử thách chung.');
        draw();
      },
    }));
    host.querySelectorAll('[data-ch-inc]').forEach(b => b.addEventListener('click', async () => {
      const next = Number(b.dataset.cur) + 1;
      await api('classChallengeSave', { class_id: classId, id: b.dataset.chInc, title: b.dataset.title, target: Number(b.dataset.tgt), current: next, unit: b.dataset.unit });
      draw();
    }));
    host.querySelectorAll('[data-ch-del]').forEach(b => b.addEventListener('click', async () => {
      if (!await confirm('Xóa thử thách này?')) return;
      await api('classChallengeDelete', { class_id: classId, id: b.dataset.chDel });
      draw();
    }));
    $('#t3KudosAdd', host)?.addEventListener('click', () => modal({
      title: 'Ghi nhận việc tốt',
      okText: 'Lưu ghi nhận',
      body: html`
        <label class="f"><span>Học sinh</span>
          <select name="to_user_id" required>${seat.students.map(s => html`<option value="${s.id}">${s.name}</option>`)}</select>
        </label>
        <label class="f mt"><span>Nội dung khen ngợi</span><textarea name="message" rows="3" required placeholder="VD: Tích cực hỗ trợ bạn học tập trong giờ thực hành"></textarea></label>
      `,
      ok: async f => {
        await api('classKudosAdd', { class_id: classId, to_user_id: f.to_user_id, message: f.message });
        toast('Đã ghi nhận việc tốt.');
        draw();
      },
    }));
  };
  draw();
}

/* =========================================================================
 * 2. PHÂN TÍCH & CÀI ĐẶT + GIÁO VIÊN CÙNG DẠY PHÂN QUYỀN (C.8)
 * ========================================================================= */
export async function renderTeacherAnalyticsSettingsTab(host, classId) {
  put(host, html`<div class="card"><p class="mut">Đang tải phân tích & cài đặt lớp...</p></div>`);
  const [an, coTeachers] = await Promise.all([
    api('classAnalyticsGet', { class_id: classId }).catch(e => ({ error: e.message })),
    api('classCoTeachersList', { class_id: classId }).catch(() => null),
  ]);

  const d = an.distribution || { lt5: 0, b5_65: 0, b65_8: 0, gte8: 0 };
  const totalD = Math.max(1, d.lt5 + d.b5_65 + d.b65_8 + d.gte8);

  put(host, html`
    <div class="card mb">
      <div class="row sp wrap">
        <h2 style="margin:0">Phân tích lớp học (chỉ giáo viên thấy)</h2>
        <a class="btn sm pri" href="#/ky-thi/moi?class=${classId}">+ Giao bài ôn tập</a>
      </div>
      ${an.error ? html`<p class="err mt">${an.error}</p>` : an.insufficient_data ? html`
        <div class="note mt"><b>Chưa đủ dữ liệu:</b> ${an.message}</div>
      ` : html`
        <div class="ch-tools-grid mt">
          <div class="card" style="margin:0">
            <h3 style="margin-top:0">Phân bố điểm số</h3>
            ${[['Giỏi (≥ 8.0)', d.gte8, '#16A34A'], ['Khá (6.5 – 8.0)', d.b65_8, '#2563EB'], ['Trung bình (5.0 – 6.5)', d.b5_65, '#F59E0B'], ['Cần cố gắng (< 5.0)', d.lt5, '#DC2626']].map(([lbl, cnt, clr]) => html`
              <div class="mt">
                <div class="row sp sm"><span>${lbl}</span><b>${cnt} lượt (${Math.round((cnt / totalD) * 100)}%)</b></div>
                <div style="height:8px;background:var(--soft);border-radius:999px;overflow:hidden;margin-top:3px"><div style="height:100%;width:${Math.round((cnt / totalD) * 100)}%;background:${clr}"></div></div>
              </div>
            `)}
          </div>
          <div class="card" style="margin:0">
            <h3 style="margin-top:0">Cần hỗ trợ (tối đa 10 em)</h3>
            <p class="mut sm">Chỉ hiển thị với giáo viên. Ghi rõ lý do cụ thể từ dữ liệu học tập.</p>
            ${!an.support_list.length ? html`<p class="mut sm">Chưa ghi nhận học sinh nào cần hỗ trợ khẩn.</p>` : html`
              <ul class="list mt">
                ${an.support_list.map(s => html`<li><div class="grow"><b>${s.name}</b><div class="sub">${s.reasons.join(' · ')}</div></div></li>`)}
              </ul>
            `}
          </div>
        </div>
        ${an.weak_topics?.length ? html`
          <div class="mt">
            <h3>Bài / Chủ đề điểm trung bình thấp</h3>
            <ul class="list">${an.weak_topics.map(w => html`<li><div class="grow"><b>${w.title}</b> <span class="mut sm">(TB ${num(w.avg)} · ${w.count} bài nộp)</span></div><a class="btn sm pri" href="#/ky-thi/moi?class=${classId}">Giao bài ôn</a></li>`)}</ul>
          </div>
        ` : ''}
      `}
    </div>

    ${coTeachers !== null ? html`
      <div class="card">
        <div class="row sp wrap">
          <div>
            <h2 style="margin:0">Giáo viên cùng dạy & Phân quyền</h2>
            <p class="mut sm" style="margin:2px 0 0">Phân quyền kiểm tra trực tiếp trên máy chủ. Giáo viên cùng dạy chỉ làm được các mục đã cấp.</p>
          </div>
          <button type="button" class="btn sm pri" id="coAddBtn">+ Thêm giáo viên cùng dạy</button>
        </div>
        ${!coTeachers.length ? html`<p class="mut sm mt">Chưa có giáo viên cùng dạy nào.</p>` : html`
          <ul class="list mt">
            ${coTeachers.map(ct => html`
              <li>
                <div class="grow">
                  <b>${ct.name}</b> <span class="mut sm">(${ct.username})</span>
                  <div class="sub">Quyền: ${Object.entries(ct.perms).filter(([, v]) => v).map(([k]) => ({ grade: 'Điểm', attendance: 'Chuyên cần', assign: 'Giao bài/Tài liệu', students: 'Học sinh/Tổ', analytics: 'Phân tích' }[k] || k)).join(', ') || 'Chưa cấp quyền'}</div>
                </div>
                <button type="button" class="btn sm" data-co-del="${ct.teacher_id}">Gỡ</button>
              </li>
            `)}
          </ul>
        `}
      </div>
    ` : ''}
  `);

  $('#coAddBtn', host)?.addEventListener('click', () => modal({
    title: 'Thêm giáo viên cùng dạy',
    okText: 'Cấp quyền',
    body: html`
      <label class="f"><span>Tên đăng nhập của giáo viên</span><input name="username" required placeholder="VD: gv_toan"></label>
      <div class="mt"><b>Chọn quyền được phép:</b></div>
      <label class="row mt" style="gap:8px"><input type="checkbox" name="grade" value="1" checked> <span>Nhập & công bố bảng điểm</span></label>
      <label class="row mt" style="gap:8px"><input type="checkbox" name="attendance" value="1" checked> <span>Điểm danh & duyệt đơn xin nghỉ</span></label>
      <label class="row mt" style="gap:8px"><input type="checkbox" name="assign" value="1" checked> <span>Giao bài, tài liệu & bình chọn</span></label>
      <label class="row mt" style="gap:8px"><input type="checkbox" name="students" value="1"> <span>Quản lý tổ & sơ đồ chỗ ngồi</span></label>
      <label class="row mt" style="gap:8px"><input type="checkbox" name="analytics" value="1" checked> <span>Xem phân tích lớp học</span></label>
    `,
    ok: async f => {
      await api('classCoTeacherSave', {
        class_id: classId, username: f.username,
        perms: { grade: !!f.grade, attendance: !!f.attendance, assign: !!f.assign, students: !!f.students, analytics: !!f.analytics },
      });
      toast('Đã cập nhật giáo viên cùng dạy.');
      renderTeacherAnalyticsSettingsTab(host, classId);
    },
  }));

  host.querySelectorAll('[data-co-del]').forEach(b => b.addEventListener('click', async () => {
    if (!await confirm('Gỡ giáo viên này khỏi danh sách cùng dạy?')) return;
    await api('classCoTeacherRemove', { class_id: classId, teacher_id: b.dataset.coDel });
    toast('Đã gỡ giáo viên cùng dạy.');
    renderTeacherAnalyticsSettingsTab(host, classId);
  }));
}

/* =========================================================================
 * 3. HỌC SINH TAB "LỚP EM": BÌNH CHỌN NHANH, THỬ THÁCH CHUNG & CẢM ƠN BẠN (D.5)
 * ========================================================================= */
export async function mountStudentLopEmExtras(host, classId, classmates = []) {
  if (!host) return;
  const [polls, challenges, kudos] = await Promise.all([
    api('classPollList', { class_id: classId }).catch(() => []),
    api('classChallengeList', { class_id: classId }).catch(() => []),
    api('classKudosList', { class_id: classId }).catch(() => []),
  ]);
  const openPolls = polls.filter(p => !p.closed);
  put(host, html`
    ${openPolls.length ? html`
      <div class="card mb">
        <h3 style="margin-top:0">📊 Bình chọn nhanh của lớp</h3>
        ${openPolls.map(p => html`
          <div class="mb">
            <b>${p.question}</b>
            <div class="row wrap mt" style="gap:6px">
              ${p.options.map((opt, idx) => html`
                <button type="button" class="btn sm ${p.my_vote === idx ? 'pri' : ''}" data-stu-vote="${p.id}" data-idx="${idx}">${opt} (${p.counts[idx]})</button>
              `)}
            </div>
          </div>
        `)}
      </div>
    ` : ''}

    ${challenges.length ? html`
      <div class="card mb">
        <h3 style="margin-top:0">🏆 Thử thách chung của lớp</h3>
        ${challenges.map(ch => {
          const pct = Math.min(100, Math.round((ch.current / Math.max(1, ch.target)) * 100));
          return html`
            <div class="mb">
              <div class="row sp sm"><b>${ch.title}</b><span>${ch.current}/${ch.target} ${ch.unit} (${pct}%)</span></div>
              <div style="height:8px;background:var(--soft);border-radius:999px;overflow:hidden;margin-top:4px"><div style="height:100%;width:${pct}%;background:var(--p)"></div></div>
            </div>
          `;
        })}
      </div>
    ` : ''}

    <div class="card">
      <div class="row sp wrap">
        <h3 style="margin:0">💐 Lời cảm ơn bạn & Việc tốt</h3>
        ${classmates.length ? html`<button type="button" class="btn sm pri" id="stuThankBtn">+ Gửi lời cảm ơn bạn</button>` : ''}
      </div>
      ${!kudos.length ? html`<p class="mut sm mt">Hãy gửi lời cảm ơn đến người bạn đã giúp đỡ em trong học tập nhé!</p>` : html`
        <ul class="list mt">${kudos.slice(0, 10).map(k => html`<li><div class="grow"><span class="badge ${k.kind === 'good_deed' ? 'ok' : ''}">${k.kind === 'good_deed' ? '🌟 Việc tốt' : '💐 Cảm ơn'}</span> <b>${k.to_name}</b>: ${k.message}<div class="sub">Từ ${k.from_name}</div></div></li>`)}</ul>
      `}
    </div>
  `);

  host.querySelectorAll('[data-stu-vote]').forEach(b => b.addEventListener('click', async () => {
    await api('classPollVote', { class_id: classId, poll_id: b.dataset.stuVote, option_idx: Number(b.dataset.idx) });
    toast('Đã ghi nhận bình chọn của em.');
    mountStudentLopEmExtras(host, classId, classmates);
  }));
  $('#stuThankBtn', host)?.addEventListener('click', () => modal({
    title: 'Gửi lời cảm ơn bạn cùng lớp',
    okText: 'Gửi lời cảm ơn',
    body: html`
      <label class="f"><span>Chọn bạn</span>
        <select name="to_user_id" required>${classmates.map(m => html`<option value="${m.id}">${m.name}</option>`)}</select>
      </label>
      <label class="f mt"><span>Lời cảm ơn</span><textarea name="message" rows="3" required maxlength="300" placeholder="VD: Cảm ơn bạn đã giảng giúp mình bài Toán hôm nay!"></textarea></label>
    `,
    ok: async f => {
      await api('classKudosAdd', { class_id: classId, to_user_id: f.to_user_id, message: f.message });
      toast('Đã gửi lời cảm ơn bạn!');
      mountStudentLopEmExtras(host, classId, classmates);
    },
  }));
}
