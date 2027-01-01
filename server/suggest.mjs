import { classifyNearEmpty } from './nearEmpty.mjs';

// Gợi ý chấm tự luận theo từng ý — Chấm hàng loạt P1 (30/12).
//
// Thay cách gợi ý cũ (đếm % từ khóa chung rồi ép về bước 0,25) bằng:
//  - tách hướng dẫn chấm thành từng ý kèm điểm "(0,2 đ)"; tổng phải bằng
//    điểm tối đa của câu, lệch thì báo (không tự ép);
//  - mỗi ý có danh sách từ khóa + cách nói tương đương; khớp theo ý, có đoạn
//    chứng minh và mức chắc chắn Cao / Vừa / Thấp;
//  - bỏ từ chung, từ đã có trong đề bài và câu dặn giáo viên; nhận chữ không
//    dấu, viết tắt, lỗi gõ nhẹ (sửa ≤1 ký tự với từ dài ≥5); phân biệt phủ
//    định ("chuyển tiền" khác "không chuyển tiền");
//  - câu viết chương trình: KHÔNG chạy mã học sinh trên máy chủ, chỉ gợi ý
//    theo cấu trúc và xếp "Cần xem" (total=null);
//  - bước điểm theo hướng dẫn chấm (0,1 / 0,2 / 0,25), không ép về 0,25.
//  - không gửi bài làm ra dịch vụ bên ngoài — mọi tính toán đều cục bộ.
//
// STOP giữ nguyên tập từ dừng của grade-room.mjs cũ, cộng thêm từ chung hay
// gặp trong hướng dẫn chấm ("nêu, đúng, mỗi, điểm") và từ dặn giáo viên
// ("giáo viên, chấm, lưu ý") — xem EXTRA_STOP.
// LƯU Ý: tập từ dừng phải fold trước khi so — bản cũ so token đã fold với
// tập chưa fold nên "của/được/một" (fold thành cua/duoc/mot) lọt qua.
// Ngưỡng giữ từ khóa là ≥2 ký tự sau fold (không phải ≥3): tiếng Việt đơn
// âm tiết fold thành 2 ký tự ("cơ"→co, "sở"→so, "dữ"→du) — giữ ≥3 sẽ làm
// mất 3/4 từ của "cơ sở dữ liệu" ngay trong ví dụ câu 17 của Chloe.
export const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
/** Tách token đã fold (chữ/số), giữ thứ tự để kiểm phủ định theo vị trí. */
export const foldTokens = s => fold(s).split(/[^a-z0-9_]+/).filter(Boolean);
const stopSet = raw => new Set(raw.split(' ').map(fold));
const STOP_RAW = 'và hoặc là của cho với trong khi các một những đã sẽ được không có thể này đó thì mà từ đến về như sau trước sau nếu nên hãy vì bởi tại theo giữa qua lại lên xuống ra vào thì là bị được hãy cứ mỗi từng nào đâu gì ai khi mà rồi nữa cũng chỉ còn lại đã đang sẽ vừa mới ngay cả chỉ vì do nên'.split(' ');
const EXTRA_STOP_RAW = 'nêu đúng mỗi điểm câu bài hãy viết trình bày giáo viên chấm tối đa thang hướng dẫn em học trả lời đáp án trên dưới khái niệm'.split(' ');
export const STOP = new Set([...STOP_RAW, ...EXTRA_STOP_RAW].map(fold));
/** Từ dừng có phân biệt đồng âm sau fold: "cơ"≡"có", "số"≡"sở", "dụ"≡"dữ"
 *  sau khi bỏ dấu — nên từ có dấu chỉ bị chặn khi ĐÚNG là từ dừng đó ("có"
 *  bị chặn, "cơ" không); từ không dấu ("co") chặn theo dạng fold. */
export function isStopWord(w) {
  const f = fold(w);
  if (!STOP.has(f)) return false;
  if (isPlain(w)) return true;
  const lw = String(w).toLowerCase();
  return STOP_RAW.includes(lw) || EXTRA_STOP_RAW.includes(lw);
}
/** Từ không dấu (fold không đổi dạng thường) — không phân biệt được đồng âm. */
export const isPlain = w => fold(w) === String(w).toLowerCase();
export const isStop = w => STOP.has(w);

/** Viết tắt VI–CNTT cố định: token viết tắt ↔ cụm đầy đủ (đã fold). */
export const ABBR = {
  csdl: 'co so du lieu', cntt: 'cong nghe thong tin', hdh: 'he dieu hanh',
  db: 'co so du lieu', ql: 'quan ly', tt: 'thong tin', hdt: 'he dieu hanh',
  sql: 'ngon ngu truy van co cau truc',
};
/** Mở rộng một token viết tắt thành các token của cụm đầy đủ (giữ cả gốc). */
const expandToken = t => (ABBR[t] ? [t, ...ABBR[t].split(' ')] : [t]);

const NEG_WORDS = new Set(['không', 'chưa', 'chẳng', 'chớ', 'đừng', 'khong']);
const NEG_BIGRAMS = new Set(['không phải', 'không có', 'chưa có', 'không được', 'không phải là']);

/** Khoảng cách sửa (Levenshtein) có cắt sớm khi vượt max — từ ngắn thì đắt. */
export function editDist(a, b, max = 1) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i], best = cur[0];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Câu dặn giáo viên / lưu ý trong hướng dẫn — bỏ khỏi phần trích từ khóa
 *  (giữ nguyên text hiển thị của ý). */
const stripTeacherNotes = text => String(text || '')
  .replace(/\([^)]*(giáo viên|lưu ý|chú ý|ghi chú)[^)]*\)/gi, ' ')
  .replace(/(^|[.!?]\s*)(lưu ý|chú ý|giáo viên)[^.!?]*[.!?]?/gi, '$1');

/** Hai từ được coi là cùng từ khi fold bằng nhau VÀ (một trong hai không
 *  dấu, hoặc nguyên dạng giống nhau) — phân biệt đồng âm sau fold. */
export function sameWord(a, b) {
  if (fold(a) !== fold(b)) return false;
  return isPlain(a) || isPlain(b) || String(a).toLowerCase() === String(b).toLowerCase();
}

/**
 * Trích từ khóa từ một đoạn text: từ ≥2 ký tự sau fold, bỏ từ dừng, bỏ từ
 * đã có trong đề bài (questionText — so bằng sameWord để "sở" không bị loại
 * vì đề có "số"), giữ số (đáp án rõ: "3 trường", "10 bản ghi") và từ viết
 * tắt. Trả về nhóm [{terms:[...], display}] — mỗi nhóm một từ; terms giữ
 * DẠNG GỐC có dấu để matchText phân biệt đồng âm sau fold ("dữ" khác "dụ",
 * "số" khác "sở"); nếu là viết tắt thì thêm cụm mở rộng.
 */
export function extractKeywords(text, questionText = '') {
  const qToks = String(questionText || '').split(/[^A-Za-zÀ-ỹ0-9_]+/).filter(Boolean);
  const seen = new Map();
  const add = (folded, display) => {
    if (!folded || seen.has(folded)) return;
    const terms = ABBR[folded] ? [display, ABBR[folded]] : [display];
    seen.set(folded, { terms, display });
  };
  for (const w of String(text || '').split(/[^A-Za-zÀ-ỹ0-9_]+/)) {
    if (!w) continue;
    const n = fold(w);
    if (/^\d+$/.test(n)) { add(n, w); continue; } // số giữ lại làm từ khóa
    if (n.length < 2 || isStopWord(w) || qToks.some(t => sameWord(w, t))) continue;
    add(n, w);
  }
  return [...seen.values()];
}

/** Điểm của một mốc "(0,2 đ)" / "(1 điểm)" — chấp nhận 0,2 và 0.2. */
const MARKER = /\((\d+(?:[.,]\d+)?)\s*(?:đ|điểm)\)/gi;
/**
 * Tách hướng dẫn chấm thành từng ý kèm điểm.
 * Không có mốc → 1 ý duy nhất pts=max, warning 'no-markers' (đường fallback).
 * Guide rỗng → points=[], warnings ['no-guide'].
 * Tổng lệch max quá 0,005 → valid=false + warning 'total-mismatch:<chênh>'.
 */
export function parseGuide(guideText, max) {
  const src = String(guideText || '').trim();
  const warnings = [];
  if (!src) return { points: [], total: 0, valid: false, warnings: ['no-guide'] };
  const marks = [...src.matchAll(MARKER)];
  const mkPoint = (id, text, pts) => ({
    id, text: String(text || '').trim(), pts: Math.round(pts * 100) / 100,
    keywords: extractKeywords(stripTeacherNotes(text)),
  });
  let points;
  if (!marks.length) {
    points = [mkPoint('p1', src, max)];
    warnings.push('no-markers');
  } else {
    points = [];
    let prevEnd = 0;
    marks.forEach((m, i) => {
      const text = src.slice(prevEnd, m.index);
      points.push(mkPoint('p' + (i + 1), text, Number(m[1].replace(',', '.'))));
      prevEnd = m.index + m[0].length;
    });
    // Phần sau mốc cuối (nếu có) là ghi chú chung, không phải một ý — chỉ
    // cảnh báo khi còn chữ (dấu câu thừa như "." sau mốc cuối thì bỏ qua).
    const tail = src.slice(prevEnd).trim();
    if (/[A-Za-zÀ-ỹ]/.test(tail) && !/^(lưu ý|chú ý|ghi chú)/i.test(tail)) warnings.push('tail-ignored');
  }
  const total = Math.round(points.reduce((a, p) => a + p.pts, 0) * 100) / 100;
  const valid = Math.abs(total - max) <= 0.005;
  if (!valid) warnings.push('total-mismatch:' + (total - max > 0 ? '+' : '') + String(Math.round((total - max) * 100) / 100).replace('.', ','));
  return { points, total, valid, warnings };
}

/** Tách bài làm thành câu (giữ câu đủ dài để làm đoạn chứng minh). */
const sentencesOf = text => String(text || '').split(/(?<=[.!?;\n])\s+/).map(s => s.trim()).filter(s => s.length > 1);

/**
 * Khớp một danh sách cách nói (terms, dạng gốc hoặc đã fold) trong bài làm.
 * Trả {met, evidence[], matchedTerms[], kind} — kind: 'exact' | 'value' |
 * 'phrase' | 'abbrev' | 'fuzzy'. Phủ định trong 3 token trước vị trí khớp → KHÔNG tính,
 * evidence ghi 'negated:<term>'.
 */
export function matchText(answerText, terms, questionText = '') {
  // Token bài làm giữ cả dạng fold (f) và dạng gốc (o) — để phân biệt đồng âm
  // sau fold: từ khóa "dữ" chỉ nhận token "dữ" hoặc "du" (không dấu), KHÔNG
  // nhận "dụ"; nhưng từ khóa không dấu ("khoa") thì nhận mọi token cùng fold
  // (không phân biệt được, cho qua theo hướng có lợi cho học sinh).
  const pairs = String(answerText || '').split(/[^A-Za-zÀ-ỹ0-9_]+/).filter(Boolean)
    .flatMap(w => expandToken(fold(w)).map(f => ({ f, o: f === fold(w) ? w : f })));
  const toks = pairs.map(p => p.f);
  const sents = sentencesOf(answerText);
  const foldedSents = sents.map(fold);
  const evidence = [], matchedTerms = [];
  let met = false, kind = null;
  const negatedBefore = idx => {
    for (let k = Math.max(0, idx - 3); k < idx; k++) {
      if (NEG_WORDS.has(toks[k])) return true;
      if (k > 0 && NEG_BIGRAMS.has(toks[k - 1] + ' ' + toks[k])) return true;
    }
    return false;
  };
  const evidenceFor = termFolded => {
    const i = foldedSents.findIndex(s => s.includes(termFolded));
    return i >= 0 ? sents[i].slice(0, 140) : null;
  };
  // Hai token có dấu được coi là cùng từ khi fold bằng nhau VÀ (một trong
  // hai không dấu, hoặc nguyên dạng giống nhau).
  const accentOk = (termRaw, tokenOrig) => sameWord(termRaw, tokenOrig);
  for (const raw of terms || []) {
    const term = fold(raw);
    if (!term) continue;
    const parts = term.split(' ').filter(Boolean);
    if (parts.length > 1) {
      // Cụm: khớp dãy token liên tiếp (sau khi mở rộng viết tắt).
      outer: for (let i = 0; i + parts.length <= toks.length; i++) {
        if (parts.every((p, j) => toks[i + j] === p)) {
          if (negatedBefore(i)) { evidence.push('negated:' + raw); continue outer; }
          met = true; kind = kind || 'phrase'; matchedTerms.push(raw);
          const ev = evidenceFor(term); if (ev) evidence.push(ev);
          break outer;
        }
      }
    } else if (/^\d+$/.test(term)) {
      // Số: khớp đúng giá trị (tránh "3" khớp nhầm trong "13" nhờ tách token).
      const i = toks.indexOf(term);
      if (i >= 0) {
        if (negatedBefore(i)) evidence.push('negated:' + raw);
        else { met = true; kind = kind || 'value'; matchedTerms.push(raw); const ev = evidenceFor(term); if (ev) evidence.push(ev); }
      }
    } else {
      // Từ đơn: khớp đúng (có phân biệt đồng âm), khớp qua mở rộng viết tắt,
      // hoặc lỗi gõ nhẹ.
      let hit = -1, hitKind = null;
      for (let i = 0; i < toks.length; i++) {
        if (toks[i] === term && accentOk(raw, pairs[i].o)) { hit = i; hitKind = 'exact'; break; }
      }
      if (hit < 0) {
        for (let i = 0; i < toks.length; i++) {
          if (toks[i] === term) continue;
          if (toks[i].length >= 5 && term.length >= 5 && toks[i][0] === term[0] && editDist(toks[i], term, 1) <= 1) { hit = i; hitKind = 'fuzzy'; break; }
        }
      }
      if (hit < 0 && ABBR[term]) {
        // Viết tắt trong hướng dẫn, bài làm viết đầy đủ (đã mở rộng ngược).
        const exp = ABBR[term].split(' ');
        for (let i = 0; i + exp.length <= toks.length; i++) {
          if (exp.every((p, j) => toks[i + j] === p)) { hit = i; hitKind = 'abbrev'; break; }
        }
      }
      if (hit >= 0) {
        if (negatedBefore(hit)) evidence.push('negated:' + raw);
        else {
          met = true; kind = kind || hitKind; matchedTerms.push(raw);
          const ev = evidenceFor(term) || evidenceFor(ABBR[term] || term); if (ev) evidence.push(ev);
        }
      }
    }
  }
  return { met, evidence: [...new Set(evidence)], matchedTerms: [...new Set(matchedTerms)], kind };
}

/** Dấu hiệu bài làm là mã chương trình (không phải văn xuôi). */
const CODE_LINE = /^\s*(def\s+\w+\s*\(|class\s+\w+|for\s+.+\s*:\s*$|while\s+.+\s*:\s*$|if\s+.+\s*:\s*$|elif\s+.+\s*:\s*$|else\s*:\s*$|return\b|print\s*\(|import\s+\w+|from\s+\w+\s+import)/;
export function looksLikeCode(answerText) {
  const t = String(answerText || '');
  if (/```/.test(t)) return true;
  const lines = t.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  const codeLines = lines.filter(l => CODE_LINE.test(l) || /:\s*$/.test(l) && /^(def|class|for|while|if|elif|else|try|except|with)\b/.test(l));
  return codeLines.length >= 1 && codeLines.length / lines.length >= 0.5;
}
/** Các dấu hiệu cấu trúc trong mã — làm evidence khi xếp "Cần xem". */
export function codeStructure(answerText) {
  const t = String(answerText || '');
  const has = (re) => re.test(t);
  return {
    hasDef: has(/\bdef\s+\w+\s*\(/), hasClass: has(/\bclass\s+\w+/),
    hasLoop: has(/\b(for|while)\b/), hasBranch: has(/\bif\b.*:/),
    hasReturn: has(/\breturn\b/), hasInput: has(/\binput\s*\(/),
    hasPrint: has(/\bprint\s*\(/), lines: t.split('\n').filter(l => l.trim()).length,
  };
}

/**
 * Gợi ý điểm theo từng ý.
 * q: {guide?, explain?, text?}; guidePoints (đã lưu qua saveGuidePoints) ưu
 * tiên hơn parse từ guide. Trả {perPoint, total, max, confidence, basis,
 * nearEmpty, needsReview, warnings} — total=null khi không đủ dữ kiện chấm
 * (không có hướng dẫn, hoặc bài chỉ là khung mã).
 */
export function suggestPoints(q, answerText, max, guidePoints) {
  const text = String(answerText ?? '');
  const nearEmpty = classifyNearEmpty(text, q?.text || '');
  const warnings = [];
  const hasImage = /!\[.*?\]\(.*?\)/.test(text);
  const cleanText = text.replace(/!\[.*?\]\(.*?\)/g, ' ').trim();
  let parsed, basis;
  if (Array.isArray(guidePoints) && guidePoints.length) {
    parsed = { points: guidePoints, total: guidePoints.reduce((a, p) => a + (Number(p.pts) || 0), 0), valid: true, warnings: [] };
    basis = 'guide-points';
  } else {
    parsed = parseGuide(q?.guide || q?.explain || '', max);
    basis = parsed.warnings.includes('no-markers') ? 'keywords-fallback' : 'guide';
  }
  warnings.push(...parsed.warnings);
  if (!parsed.points.length || parsed.points.every(p => !(p.keywords || []).length)) {
    return { perPoint: [], total: null, max, confidence: 'low', basis: parsed.points.length ? basis : 'no-guide', nearEmpty, needsReview: hasImage, warnings, keywordCoverage: 0 };
  }
  if (!cleanText) {
    return {
      perPoint: parsed.points.map(p => ({ pointId: p.id, text: p.text, pts: p.pts, score: 0, met: false, confidence: 'low', evidence: [], matchedTerms: [] })),
      total: 0, max, confidence: 'low', basis: 'blank', nearEmpty, needsReview: hasImage, warnings, keywordCoverage: 0,
    };
  }
  // Gần như bỏ trống (chép lại đề / quá ngắn): không tự cho điểm — gợi ý 0
  // và xếp "Cần xem" để giáo viên quyết (chép đề có nhiều từ khóa nhưng
  // không chứng minh được gì). Khung mã đã xử lý riêng ở dưới (total=null).
  if (nearEmpty.nearEmpty && (nearEmpty.reason === 'copied-question' || nearEmpty.reason === 'too-short')) {
    warnings.push('near-empty:' + nearEmpty.reason);
    return {
      perPoint: parsed.points.map(p => ({ pointId: p.id, text: p.text, pts: p.pts, score: 0, met: false, confidence: 'low', evidence: [], matchedTerms: [] })),
      total: 0, max, confidence: 'low', basis, nearEmpty, needsReview: true, warnings, keywordCoverage: 0,
    };
  }
  // Đường fallback (hợp đồng): hướng dẫn KHÔNG tách mốc "(x đ)" thì giữ
  // hành vi cũ — điểm theo tỉ lệ phủ từ khóa chung, làm tròn bước 0,25,
  // basis 'keywords-fallback'. Không lọc từ trong đề, không trọng số riêng:
  // guide dạng danh sách từ khóa (vd "Định luật bảo toàn năng lượng và công
  // suất hiệu suất") vẫn chấm được như trước. Chỉ khác cũ ở phép khớp:
  // dùng matchText mới (phân biệt đồng âm, phủ định) thay cho so khớp thô.
  if (basis === 'keywords-fallback') {
    const p = parsed.points[0];
    const groups = p.keywords || [];
    const evidence = [], matchedTerms = [];
    let pointKind = null;
    for (const g of groups) {
      const r = matchText(cleanText, g.terms, '');
      if (r.met) {
        matchedTerms.push(...r.matchedTerms);
        evidence.push(...r.evidence);
        if (!pointKind || (pointKind === 'fuzzy' && r.kind !== 'fuzzy')) pointKind = r.kind;
      } else if (r.evidence.length) evidence.push(...r.evidence);
    }
    const coverage = groups.length ? matchedTerms.length / groups.length : 0;
    const total = Math.min(max, Math.round(max * coverage * 4) / 4);
    const negEv = [...new Set(evidence.filter(e => e.startsWith('negated:')))];
    const plainEv = [...new Set(evidence.filter(e => !e.startsWith('negated:')))];
    const rankEv = ev => matchedTerms.reduce((a, t) => a + (fold(ev).includes(fold(t)) ? 1 : 0), 0);
    plainEv.sort((a, b) => rankEv(b) - rankEv(a));
    const distinctEv = plainEv.slice(0, 2);
    const confidence = pointKind === 'fuzzy' || pointKind === 'abbrev' ? 'low' : distinctEv.length >= 2 ? 'high' : distinctEv.length === 1 ? 'medium' : 'low';
    const allDisplays = groups.map(g => g.display);
    return {
      perPoint: [{ pointId: p.id, text: p.text, pts: p.pts, score: total, met: coverage >= 0.5, confidence, evidence: [...negEv, ...distinctEv].slice(0, 3), matchedTerms: [...new Set(matchedTerms)], keywords: allDisplays }],
      total, max, confidence, basis, nearEmpty, needsReview: hasImage || looksLikeCode(cleanText), warnings,
      keywordCoverage: groups.length ? Math.round(([...new Set(matchedTerms)].length / groups.length) * 100) / 100 : 0,
    };
  }
  // Bài chỉ là khung mã: không tự cho điểm, xếp "Cần xem" kèm cấu trúc.
  const code = looksLikeCode(cleanText);
  const prose = cleanText.split('\n').filter(l => !CODE_LINE.test(l.trim())).join(' ').replace(/\s+/g, ' ').trim();
  if (code && prose.replace(/[^A-Za-zÀ-ỹ0-9]/g, '').length < 20) {
    const st = codeStructure(cleanText);
    const structEv = Object.entries(st).filter(([k, v]) => v === true).map(([k]) => ({ hasDef: 'có hàm def', hasClass: 'có class', hasLoop: 'có vòng lặp', hasBranch: 'có rẽ nhánh', hasReturn: 'có return', hasInput: 'có input', hasPrint: 'có print' }[k]));
    return {
      perPoint: parsed.points.map(p => ({ pointId: p.id, text: p.text, pts: p.pts, score: null, met: false, confidence: 'low', evidence: structEv, matchedTerms: [] })),
      total: null, max, confidence: 'low', basis: 'code-structure', nearEmpty, needsReview: true, warnings, keywordCoverage: 0,
    };
  }
  const qToks = String(q?.text || '').split(/[^A-Za-zÀ-ỹ0-9_]+/).filter(Boolean);
  const usableGroups = groups => {
    const kept = (groups || []).filter(g =>
      // Bỏ nhóm từ khóa mà mọi từ đã có sẵn trong đề bài (học sinh chép lại
      // đề không được tính) — so bằng sameWord để "sở" không bị loại vì đề
      // có "số". parseGuide trích khi chưa biết đề, nên lọc ở đây.
      !g.terms.every(t => String(t).split(' ').every(w => qToks.some(qt => sameWord(w, qt)))));
    // Nếu lọc làm ý mất hết từ khóa (đề nhắc lại toàn bộ hướng dẫn — hay gặp
    // ở đề Tin: "Câu 17: ... Nêu khái niệm CSDL, khóa chính...") thì giữ
    // nguyên: ý đó vẫn chấm được, còn bài chép nguyên đề đã có cờ
    // nearEmpty 'copied-question' để giáo viên xem lại.
    return kept.length ? kept : (groups || []);
  };
  // Trọng số từ khóa theo độ riêng: từ xuất hiện ở nhiều ý (vd "dữ liệu" vừa
  // ở ý khái niệm vừa ở ý số trường/kiểu dữ liệu) chỉ tính nửa — nếu không
  // bài nào nhắc tới "cơ sở dữ liệu" cũng được trọn ý số trường dù không nêu
  // trường nào. Từ chỉ ở một ý tính 1. Đếm trên từ khóa GỐC của các ý (trước
  // khi lọc từ đã có trong đề — nếu không từ chung bị lọc ở ý này sẽ làm từ
  // đó hết "chung" ở ý khác).
  const rawGroups = parsed.points.map(p => p.keywords || []);
  const dfOf = term => rawGroups.reduce((a, gs) => a + (gs.some(g => g.terms.some(t => fold(t) === term)) ? 1 : 0), 0);
  const pointGroups = parsed.points.map(p => usableGroups(p.keywords));
  const weightOf = g => {
    const terms = [...new Set(g.terms.flatMap(t => fold(t).split(' ')))];
    return terms.some(t => dfOf(t) > 1) ? 0.5 : 1;
  };
  // Tích lũy tỉ lệ phủ từ khóa (trọng số) trên mọi ý — để suggestEssay trả
  // coverage theo nghĩa cũ (tỉ lệ phủ từ khóa, xem grade-room.mjs).
  let covNum = 0, covDen = 0;
  const perPoint = parsed.points.map((p, pi) => {
    const groups = pointGroups[pi];
    let matchedW = 0, totalW = 0, matchedCount = 0;
    const evidence = [], matchedTerms = [];
    let pointKind = null;
    for (const g of groups) {
      const w = weightOf(g);
      totalW += w;
      const r = matchText(cleanText, g.terms, q?.text || '');
      if (r.met) {
        matchedW += w;
        matchedCount++;
        evidence.push(...r.evidence);
        matchedTerms.push(...r.matchedTerms);
        if (!pointKind || (pointKind === 'fuzzy' && r.kind !== 'fuzzy') || (pointKind === 'abbrev' && r.kind === 'exact')) pointKind = r.kind;
      } else if (r.evidence.length) evidence.push(...r.evidence);
    }
    const frac = totalW ? matchedW / totalW : 0;
    covNum += matchedW; covDen += totalW;
    const matchedGroups = matchedCount;
    // Mức đạt của một ý: ≥60% từ khóa (trọng số) → đủ điểm; ≥30% VÀ khớp ít
    // nhất 2 nhóm → nửa điểm (một từ chung lẻ như "bảng" không đủ lấy nửa
    // điểm); còn lại 0. Tổng vì thế luôn là bội của (điểm ý nhỏ nhất)/2 —
    // theo bước của hướng dẫn chấm (0,1 / 0,2 / 0,25), không ép về 0,25.
    const met = frac >= 0.6;
    const score = !groups.length ? 0 : met ? p.pts : frac >= 0.3 && matchedGroups >= 2 ? Math.round(p.pts / 2 * 100) / 100 : 0;
    // Đoạn chứng minh: xếp câu chứa nhiều từ khóa khớp của ý này nhất lên đầu.
    const negEv = [...new Set(evidence.filter(e => e.startsWith('negated:')))];
    const plainEv = [...new Set(evidence.filter(e => !e.startsWith('negated:')))];
    const rankEv = ev => matchedTerms.reduce((a, t) => a + (fold(ev).includes(fold(t)) ? 1 : 0), 0);
    plainEv.sort((a, b) => rankEv(b) - rankEv(a));
    const distinctEv = plainEv.slice(0, 2);
    // Mức chắc chắn theo hợp đồng: high = ≥2 đoạn chứng minh khác nhau hoặc
    // khớp giá trị chính xác (số); medium = 1 đoạn; low = chỉ khớp qua lỗi
    // gõ/viết tắt, hoặc ý không đạt.
    const confidence = !met && score === 0 ? 'low'
      : pointKind === 'fuzzy' || pointKind === 'abbrev' ? 'low'
      : distinctEv.length >= 2 || pointKind === 'value' ? 'high' : 'medium';
    return { pointId: p.id, text: p.text, pts: p.pts, score, met, confidence, evidence: [...negEv, ...distinctEv].slice(0, 3), matchedTerms: [...new Set(matchedTerms)] };
  });
  const total = Math.round(perPoint.reduce((a, p) => a + (p.score || 0), 0) * 100) / 100;
  const metPoints = perPoint.filter(p => p.met);
  const confidence = !metPoints.length ? 'low' : metPoints.every(p => p.confidence === 'high') ? 'high' : metPoints.some(p => p.confidence === 'medium' || p.confidence === 'high') ? 'medium' : 'low';
  return { perPoint, total, max, confidence, basis, nearEmpty, needsReview: hasImage || code, warnings, keywordCoverage: covDen ? Math.round((covNum / covDen) * 100) / 100 : 0 };
}
