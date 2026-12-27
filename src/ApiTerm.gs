/**
 * ApiTerm.gs — ผลการประเมินรายภาคเรียน และข้อมูลระเบียนรายบุคคลแบบรายภาคเรียน
 * (กิจกรรมพัฒนาผู้เรียน คุณลักษณะฯ การอ่านฯ สมรรถนะ คะแนนเฉลี่ยชั้น ลำดับที่)
 */
/** กติกาของแต่ละช่องประเมิน ใช้ร่วมกันทั้งหน้ากรอก การตรวจ และเอกสาร */
function evalFields_() {
  var pass = ['ผ่าน', 'ไม่ผ่าน'], quality = ['ดีเยี่ยม', 'ดี', 'ผ่าน', 'ไม่ผ่าน'];
  return [
    { k: 'guidance', label: 'แนะแนว', list: pass }, { k: 'scout', label: 'ลูกเสือ-เนตรนารี', list: pass },
    { k: 'club_name', label: 'ชื่อชุมนุม' }, { k: 'club', label: 'ชุมนุม', list: pass },
    { k: 'social', label: 'กิจกรรมเพื่อสังคมฯ', list: pass }, { k: 'character', label: 'คุณลักษณะฯ', list: quality },
    { k: 'reading', label: 'อ่าน คิดวิเคราะห์ เขียน', list: quality },
    { k: 'competency', label: 'สมรรถนะสำคัญ', list: ['ดีเยี่ยม', 'ดี', 'พอใช้', 'ปรับปรุง'] }
  ];
}

function evalKey_(r) { return r.student_id + '|' + r.semester + '|' + r.academic_year; }

function apiEvalLoad_(args, ctx) {
  var t = { semester: String(args.semester || ''), academic_year: String(args.academic_year || '') };
  checkTerm_(t);
  var scope = scopeOf_(ctx.user), have = {}, auto = qualityFromSubjects_(t.semester, t.academic_year), fields = evalFields_();
  readTable_('evaluations').forEach(function (r) { have[evalKey_(r)] = r; });
  var rows = readTable_('students').filter(function (s) {
    return s.class_level === args.class_level && s.room === String(args.room) && inScope_(scope, s) && s.status === STUDENT_STATUS[0];
  }).map(function (s) {
    var old = have[evalKey_({ student_id: s.student_id, semester: t.semester, academic_year: t.academic_year })] || {};
    var o = { student_id: s.student_id, name: fullName_(s), auto: auto[s.student_id] || {} };
    fields.forEach(function (f) { o[f.k] = old[f.k] || ''; });
    return o;
  });
  rows.sort(function (a, b) { return a.student_id < b.student_id ? -1 : 1; });
  return { fields: fields, rows: rows };
}

function apiEvalSave_(args, ctx) {
  var t = { semester: String(args.semester || ''), academic_year: String(args.academic_year || '') };
  checkTerm_(t);
  var scope = scopeOf_(ctx.user), students = {}, have = {}, seen = {}, fields = evalFields_();
  readTable_('students').forEach(function (s) { students[s.student_id] = s; });
  readTable_('evaluations').forEach(function (r) { have[evalKey_(r)] = r; });
  var changes = (args.rows || []).map(function (r) {
    var id = String(r.student_id || ''), st = students[id];
    if (!st || seen[id]) throw userError_('ข้อมูลนักเรียนไม่ถูกต้อง: ' + id);
    seen[id] = true;
    if (!inScope_(scope, st)) throw userError_('นักเรียนรหัส ' + id + ' ไม่อยู่ในห้องที่คุณรับผิดชอบ');
    var o = { student_id: id, semester: t.semester, academic_year: t.academic_year };
    fields.forEach(function (f) {
      o[f.k] = text_(r[f.k], 60);
      if (o[f.k] && f.list) oneOf_(o[f.k], f.list, f.label + 'ของรหัส ' + id + ' ');
    });
    return o;
  });
  if (!changes.length) throw userError_('ไม่มีรายการที่เปลี่ยนแปลง');
  var add = [], upd = [];
  changes.forEach(function (n) {
    var old = have[evalKey_(n)];
    if (!old) { add.push(n); return; }
    fields.forEach(function (f) { old[f.k] = n[f.k]; });
    upd.push(old);
  });
  updateRows_('evaluations', upd);
  appendRows_('evaluations', add);
  audit_(ctx.user, 'บันทึกผลการประเมิน', t.semester + '/' + t.academic_year, changes.map(function (c) { return c.student_id; }).join(', '));
  return { saved: changes.length, fresh: fresh_(apiEvalLoad_, args, ctx) };
}

/** ลำดับที่ในห้อง: คะแนนเท่ากันได้ลำดับเดียวกัน */
function rankOf_(values, id) {
  if (values[id] === undefined) return '';
  return String(1 + Object.keys(values).filter(function (k) { return values[k] > values[id]; }).length);
}

/** ข้อมูลภาคเรียนเดียวของนักเรียน rows = ผลการเรียนของภาคนั้น เรียงแล้ว */
function termReport_(student, year, semester, rows, st, termClass) {
  var mates = {}, sum = {}, count = {}, totals = {}, byMate = {}, gpas = {};
  readTable_('students').forEach(function (s) {
    if (s.student_id === student.student_id || (s.class_level === student.class_level && s.room === student.room && s.status === STUDENT_STATUS[0])) mates[s.student_id] = true;
  });
  readTable_('grades').forEach(function (g) {
    if (!mates[g.student_id] || g.academic_year !== year || g.semester !== semester || !g.grade) return;
    (byMate[g.student_id] = byMate[g.student_id] || []).push(g);
    if (g.total_score === '') return;
    sum[g.subject_code] = (sum[g.subject_code] || 0) + Number(g.total_score);
    count[g.subject_code] = (count[g.subject_code] || 0) + 1;
    totals[g.student_id] = (totals[g.student_id] || 0) + Number(g.total_score);
  });
  Object.keys(byMate).forEach(function (id) {
    var m = summarize_(byMate[id], st).gpa;
    if (m !== '') gpas[id] = Number(m);
  });
  var full = 0, got = 0, avg = 0;
  var list = rows.map(function (r) {
    var a = count[r.code] ? sum[r.code] / count[r.code] : null;
    full += 100; got += Number(r.score || 0); avg += a || 0;
    return { code: r.code, name: r.name, credit: r.credit, score: r.score, avg: a === null ? '' : a.toFixed(2), grade: r.grade };
  });
  var ev = readTable_('evaluations').filter(function (r) {
    return r.student_id === student.student_id && r.academic_year === year && r.semester === semester;
  })[0] || {}, evals = {}, missing = 0, auto = qualityFromSubjects_(semester, year)[student.student_id] || {};
  evalFields_().forEach(function (f) { evals[f.k] = ev[f.k] || auto[f.k] || ''; if (f.list && !evals[f.k]) missing++; });
  // เวลาเรียนรายวันใช้ได้เฉพาะภาคเรียนของชั้นปัจจุบัน เพราะระบบไม่เก็บห้องเก่าของนักเรียน
  var at = !termClass || termClass === student.class_level ?
    attendStats_(attendRows_(student.class_level, student.room, '', semester, year), [student])[student.student_id] : null;
  var t = summarize_(rows, st);
  return { attend: at && at.full ? at : null, semester: semester, year: year, rows: list, registered: t.registered, gpa: t.gpa, full: full,
    got: Math.round(got * 100) / 100, avg: avg.toFixed(2), percent: full ? (got / full * 100).toFixed(2) : '',
    rank_score: rankOf_(totals, student.student_id), rank_gpa: rankOf_(gpas, student.student_id),
    evals: evals, evals_missing: missing };
}
