/**
 * ApiGrades.gs — บันทึกผลการเรียนรายวิชา
 */
function findSubject_(args) {
  var key = subjectKey_({ subject_code: String(args.subject_code || ''), semester: String(args.semester || ''), academic_year: String(args.academic_year || '') });
  var s = readTable_('subjects').filter(function (r) { return subjectKey_(r) === key; })[0];
  if (!s) throw userError_('ไม่พบรายวิชาในภาคเรียนที่เลือก');
  return s;
}

/** รายชื่อทั้งห้องพร้อมคะแนนของวิชาที่เลือก */
function apiGradesLoad_(args, ctx) {
  var sub = findSubject_(args), scope = scopeOf_(ctx.user), g = {}, room = args.class_level + '/' + args.room;
  requireSubject_(ctx, sub, room, 'read');
  readTable_('grades').forEach(function (r) { if (subjectKey_(r) === subjectKey_(sub)) g[r.student_id] = r; });
  var rows = readTable_('students').filter(function (s) {
    return s.class_level === args.class_level && s.room === String(args.room) && inScope_(scope, s) &&
      (s.status === STUDENT_STATUS[0] || g[s.student_id]);
  }).map(function (s) {
    var r = g[s.student_id] || {};
    return { student_id: s.student_id, name: fullName_(s), midterm_score: r.midterm_score || '',
      final_score: r.final_score || '', total_score: r.total_score || '', grade: r.grade || '' };
  });
  rows.sort(function (a, b) { return a.student_id < b.student_id ? -1 : 1; });
  return { subject: sub, rows: rows, uses_plan: planOf_(sub).items.length > 0,
    can_edit: subjectAccess_(ctx.user, sub)(room) === 'edit', teachers: subjectTeachers_(sub, room) };
}

function parseScore_(v, label, id) {
  if (v === '' || v === null || v === undefined) return '';
  var n = Number(v);
  if (isNaN(n) || n < 0 || n > 100) throw userError_(label + 'ของรหัส ' + id + ' ต้องอยู่ระหว่าง 0–100');
  return Math.round(n * 100) / 100;
}

/**
 * rows: [{student_id, midterm_score, final_score, grade}]
 * grade = '' คือให้ระบบตัดเกรดจากคะแนนรวม, หรือระบุเอง เช่น ร, มส หรือผลหลังแก้ตัว
 */
function apiGradesSave_(args, ctx) {
  var sub = findSubject_(args), scope = scopeOf_(ctx.user), students = {}, existing = {}, seen = {}, access = subjectAccess_(ctx.user, sub);
  readTable_('students').forEach(function (s) { students[s.student_id] = s; });
  readTable_('grades').forEach(function (r) { if (subjectKey_(r) === subjectKey_(sub)) existing[r.student_id] = r; });

  if (planOf_(sub).items.length) throw userError_('วิชานี้ใช้คะแนนย่อย กรุณาบันทึกที่เมนูสมุดรายวิชา');

  // ตรวจทุกแถวให้ผ่านก่อน แล้วจึงเขียน จะไม่เกิดการบันทึกครึ่ง ๆ กลาง ๆ
  var changes = (args.rows || []).map(function (r) {
    var id = String(r.student_id || ''), st = students[id];
    if (!st || seen[id]) throw userError_('ข้อมูลนักเรียนไม่ถูกต้อง: ' + id);
    seen[id] = true;
    if (!inScope_(scope, st)) throw userError_('นักเรียนรหัส ' + id + ' ไม่อยู่ในห้องที่คุณรับผิดชอบ');
    if (access(st.class_level + '/' + st.room) !== 'edit') requireSubject_(ctx, sub, st.class_level + '/' + st.room, 'edit');
    var mid = parseScore_(r.midterm_score, 'คะแนนกลางภาค', id), fin = parseScore_(r.final_score, 'คะแนนปลายภาค', id);
    var total = mid === '' && fin === '' ? '' : Math.round((Number(mid) + Number(fin)) * 100) / 100;
    if (total !== '' && total > 100) throw userError_('คะแนนรวมของรหัส ' + id + ' เกิน 100');
    var grade = String(r.grade || '');
    if (grade && GRADE_VALUES.indexOf(grade) < 0) throw userError_('ผลการเรียนของรหัส ' + id + ' ไม่ถูกต้อง');
    if (!grade && mid !== '' && fin !== '') grade = scoreToGrade_(total);
    return { student_id: id, subject_code: sub.subject_code, midterm_score: mid, final_score: fin, total_score: total,
      grade: grade, credit: sub.credit, semester: sub.semester, academic_year: sub.academic_year };
  });
  if (!changes.length) throw userError_('ไม่มีรายการที่เปลี่ยนแปลง');

  var add = [], remove = [], log = [], upd = [];
  changes.forEach(function (n) {
    var old = existing[n.student_id], blank = n.total_score === '' && !n.grade;
    if (blank) { if (old) { remove.push(old._row); log.push(n.student_id + ':' + old.grade + '→ลบ'); } return; }
    if (old) {
      log.push(n.student_id + ':' + (old.grade || '-') + '→' + (n.grade || '-'));
      Object.keys(n).forEach(function (f) { old[f] = n[f]; });
      upd.push(old);
    } else { add.push(n); log.push(n.student_id + ':' + (n.grade || '-')); }
  });
  updateRows_('grades', upd);
  appendRows_('grades', add);
  remove.sort(function (a, b) { return b - a; }).forEach(function (row) { deleteRow_('grades', row); });
  recalcGpa_(changes.map(function (c) { return c.student_id; }));
  audit_(ctx.user, 'บันทึกผลการเรียน', sub.subject_code + ' ' + sub.semester + '/' + sub.academic_year, log.join(', ').slice(0, 5000));
  return { saved: changes.length, fresh: fresh_(apiGradesLoad_, args, ctx) };
}
