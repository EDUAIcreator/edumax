// Thẻ "Nhiệm vụ hôm nay" — mục 3 đợt nâng cấp chuỗi học tập.
// Vẽ từ kết quả action `dailyTasks` của máy chủ (server/tasks.mjs).
// Module này KHÔNG tự tính nhiệm vụ hay tự đánh dấu xong, chỉ trình bày:
// hoàn thành do máy chủ suy ra từ hoạt động thật. Không phụ thuộc DOM nên
// test được bằng Node thuần. Tiêu đề việc chứa nội dung người dùng (tên bài,
// tên chủ đề, tên môn) nên giữ nguyên tiếng Việt, không dịch — giống quy
// tắc song ngữ: đề thi, đáp án, học liệu, tên không dịch.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
import { tStr, tHtml, fmtDate } from './i18n.js';
import frag from '../i18n/frag.student.js';
/* Dịch qua từ điển; khi test Node chưa tải từ điển thì dùng lại câu tiếng
 * Việt trong fragment làm dự phòng (không viết cứng câu VI trong code) —
 * cùng cách làm của public/js/streak-ui.js. */
const sub = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (_, n) => { const v = vars[n]; if (v === undefined) return _; return v && v.__edumax_raw === true ? v.s : String(v); });
const pickVi = (k, vars = {}) => { const c = vars.count; if (c !== undefined) { const k1 = c === 1 ? k + '_one' : k + '_other'; if (frag.vi[k1] !== undefined) return frag.vi[k1]; } return frag.vi[k]; };
const th = (k, vars = {}) => tHtml(k, vars) || sub(pickVi(k, vars) ?? '', vars);
const ts = (k, vars = {}) => tStr(k, vars) || sub(pickVi(k, vars) ?? '', vars);

const KIND_KEY = { 'due-contest': 'task.kind_due_contest', 'due-essay': 'task.kind_due_essay', mistakes: 'task.kind_mistakes', weak: 'task.kind_weak', code: 'task.kind_code', practice: 'task.kind_practice' };
const kindLabel = k => ts(KIND_KEY[k] || 'task.kind_practice');

/** Tiêu đề dạng chữ thường (cho aria-label). Nội dung người dùng để thô ở
 * đây, nơi chèn sẽ esc() một lần. */
export function taskTitleText(t) {
  if (t.kind === 'mistakes') {
    return t.title
      ? ts('task.mistakes_title', { count: t.need || 5, subject: t.title })
      : ts('task.mistakes_title_plain', { count: t.need || 5 });
  }
  if (t.kind === 'code' || t.kind === 'practice') return kindLabel(t.kind);
  return `${kindLabel(t.kind)}: ${t.title || ''}`;
}

/** Tiêu đề một nhiệm vụ để chèn vào HTML: nhãn loại + tên việc (nội dung
 * người dùng đã esc — tStr không tự esc biến, giống cách daily.js dùng
 * t() với esc() cho biến người dùng). */
export function taskTitle(t) {
  if (t.kind === 'mistakes') {
    return t.title
      ? ts('task.mistakes_title', { count: t.need || 5, subject: esc(t.title) })
      : ts('task.mistakes_title_plain', { count: t.need || 5 });
  }
  if (t.kind === 'code' || t.kind === 'practice') return kindLabel(t.kind);
  return `${kindLabel(t.kind)}: ${esc(t.title || '')}`;
}

/** Dòng phụ: hạn nộp / số câu đến hạn / số câu luyện — kèm ước lượng phút. */
export function taskDetail(t) {
  const mins = th('task.minutes', { count: t.minutes || 10, mins: t.minutes || 10 });
  if (t.kind === 'due-contest' || t.kind === 'due-essay') {
    const due = t.dueAt ? th('task.due_by', { date: fmtDate(t.dueAt) }) : ts('task.no_due');
    return `${due} · ${mins}`;
  }
  if (t.kind === 'mistakes') return `${th('task.mistakes_detail', { count: t.count || t.need || 5 })} · ${mins}`;
  if (t.kind === 'weak') return th('task.weak_detail');
  if (t.kind === 'code') return th('task.code_detail');
  return th('task.practice_detail');
}

/** Nút "vào đúng việc": chủ đề yếu mở bộ luyện qua practiceReq (bộ đề tạo
 * khi bấm, không tạo sẵn); các việc khác là liên kết thẳng tới nơi làm. */
function taskAction(t) {
  if (t.done) return `<span class="task-done-mark" role="status">✓ ${th('task.done_label')}</span>`;
  const label = th('task.go');
  const aria = esc(ts('task.go_aria', { title: taskTitleText(t) }));
  if (t.action === 'practiceReq') return `<button type="button" class="btn pri task-go" data-a="taskPractice" data-req="${esc(t.ref)}" aria-label="${aria}">${label}</button>`;
  return `<a class="btn pri task-go" href="${esc(t.href || '#/luyen-de')}" aria-label="${aria}">${label}</a>`;
}

/** Thẻ nhiệm vụ hôm nay. `tk` là kết quả action `dailyTasks` (null khi tải
 * lỗi). Trả về chuỗi HTML thuần — trang gọi bọc bằng raw() của core.js. */
export function tasksCardHtml(tk) {
  if (!tk) return `<section class="card span-r task-card"><h2>${th('task.title')}</h2><p class="mut">${th('task.load_fail')}</p></section>`;
  const tasks = tk.tasks || [];
  const doneCount = tk.doneCount ?? tasks.filter(t => t.done).length;
  const total = tk.total ?? tasks.length;
  const pct = total ? Math.round(doneCount / total * 100) : 0;
  const rows = tasks.map(t => {
    const swapBtn = !t.done && tk.canSwap
      ? `<button type="button" class="btn min task-swap" data-a="taskSwap" data-slot="${t.slot}" aria-label="${esc(ts('task.swap_aria'))}">${th('task.swap')}</button>`
      : '';
    return `<li class="task-item${t.done ? ' done' : ''}"><span class="task-ic" aria-hidden="true">${t.done ? '✓' : '○'}</span><span class="grow"><b lang="vi" data-user-content>${taskTitle(t)}</b><small class="mut">${taskDetail(t)}</small></span><span class="task-acts">${taskAction(t)}${swapBtn}</span></li>`;
  }).join('');
  return `<section class="card span-r task-card" aria-label="${esc(ts('task.title'))}"><div class="row sp"><h2>${th('task.title')}</h2><span class="mut sm">${th('task.done_count', { done: doneCount, total })}</span></div>
  <div class="prog task-prog" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(ts('task.done_count', { done: doneCount, total }))}"><i style="width:${pct}%"></i></div>
  ${total === 0
    ? `<p class="mut">${th('task.empty')}</p><a class="btn" href="#/luyen-de">${th('task.kind_practice')}</a>`
    : `<ul class="task-list">${rows}</ul>
  ${doneCount === total ? `<p class="task-alldone" role="status">${th('task.done_all')}</p>` : ''}
  <p class="mut sm task-swap-note">${tk.canSwap ? th('task.swap_once') : th('task.swapped_today')}</p>`}
  </section>`;
}
