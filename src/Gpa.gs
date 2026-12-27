/**
 * Gpa.gs — ระดับผลการเรียนและผลการเรียนเฉลี่ย
 *
 * ผลการเรียนเฉลี่ย = ผลรวมของ (หน่วยกิต x ระดับผลการเรียน) / ผลรวมหน่วยกิต
 * - 0 นำมาคิดเสมอ  - ร/มส ขึ้นกับค่าตั้ง incomplete_policy
 * - GPAX แยกตามระดับ (ประถม / ม.ต้น / ม.ปลาย)
 * - มัธยม: รหัสวิชาเดียวกันที่เรียนซ้ำ ใช้ผลครั้งล่าสุดในการคิด GPAX
 */
function scoreToGrade_(total) {
  var t = Number(total);
  if (t >= 80) return '4';
  if (t >= 75) return '3.5';
  if (t >= 70) return '3';
  if (t >= 65) return '2.5';
  if (t >= 60) return '2';
  if (t >= 55) return '1.5';
  if (t >= 50) return '1';
  return '0';
}

/** ระดับการศึกษาที่ใช้แยก GPAX */
function levelGroup_(classLevel) {
  var m = /^(ป|ม)\.\s*(\d)/.exec(String(classLevel || ''));
  if (!m) return '';
  if (m[1] === 'ป') return 'ประถมศึกษา';
  return Number(m[2]) <= 3 ? 'มัธยมศึกษาตอนต้น' : 'มัธยมศึกษาตอนปลาย';
}

/** แปลงผลการเรียนเป็นแต้ม: null = ไม่นำมาคิด */
function gradePoint_(grade, policy) {
  if (grade === 'ร' || grade === 'มส') return policy === 'ZERO' ? 0 : null;
  if (grade === '' || grade === null || grade === undefined || isNaN(Number(grade))) return null;
  return Number(grade);
}

function formatGpa_(point, credit, rounding) {
  if (!credit) return '';
  // บวก 1e-9 กันความคลาดเคลื่อนทศนิยมของคอมพิวเตอร์ เช่น 2.9999999996 ที่จริงคือ 3
  var x = point / credit * 100 + 1e-9;
  return ((rounding === 'ROUND' ? Math.round(x) : Math.floor(x)) / 100).toFixed(2);
}

/** รวมผลของชุดรายวิชา: registered = หน่วยกิตที่เรียน, earned = หน่วยกิตที่ได้ */
function summarize_(rows, st) {
  var r = { registered: 0, earned: 0, counted: 0, point: 0 };
  rows.forEach(function (g) {
    var c = Number(g.credit) || 0, p = gradePoint_(g.grade, st.incomplete_policy);
    r.registered += c;
    if (p === null) return;
    r.counted += c;
    r.point += c * p;
    if (p >= 1) r.earned += c;
  });
  r.gpa = formatGpa_(r.point, r.counted, st.gpa_rounding);
  return r;
}

function termKey_(g) { return g.academic_year + '-' + g.semester; }

/** คงไว้เฉพาะผลครั้งล่าสุดของแต่ละรหัสวิชา (ใช้กับมัธยมเท่านั้น ประถมเรียนรหัสเดิมทั้งปี) */
function latestOnly_(rows, group) {
  if (group === 'ประถมศึกษา') return rows;
  var last = {};
  rows.forEach(function (g) {
    var old = last[g.subject_code];
    if (!old || termKey_(g) >= termKey_(old)) last[g.subject_code] = g;
  });
  return rows.filter(function (g) { return last[g.subject_code] === g; });
}

/** ตารางค้นรายวิชาจาก รหัส+ภาค+ปี */
function subjectIndex_(subjects) {
  var idx = {};
  subjects.forEach(function (s, i) { s._order = i; idx[s.subject_code + '|' + termKey_(s)] = s; });
  return idx;
}

/** เติมระดับการศึกษาให้ผลการเรียน โดยดูจากชั้นของรายวิชา */
function groupOfGrade_(g, idx, student) {
  var s = idx[g.subject_code + '|' + termKey_(g)];
  return levelGroup_(s ? s.class_level : (student ? student.class_level : ''));
}

/** คำนวณ gpa_summary ใหม่ ids = array รหัสนักเรียน หรือ null = ทุกคน */
function recalcGpa_(ids) {
  var st = getSettings_(), idx = subjectIndex_(readTable_('subjects')), want = {}, students = {}, by = {};
  (ids || []).forEach(function (i) { want[i] = true; });
  readTable_('students').forEach(function (s) { students[s.student_id] = s; });
  readTable_('grades').forEach(function (g) {
    if (ids && !want[g.student_id]) return;
    if (!g.grade) return;
    (by[g.student_id] = by[g.student_id] || []).push(g);
  });
  var out = [];
  Object.keys(by).forEach(function (sid) {
    var terms = {};
    by[sid].forEach(function (g) {
      g._group = groupOfGrade_(g, idx, students[sid]);
      (terms[termKey_(g)] = terms[termKey_(g)] || []).push(g);
    });
    Object.keys(terms).sort().forEach(function (k) {
      var rows = terms[k], group = rows[0]._group, t = summarize_(rows, st);
      var upTo = by[sid].filter(function (g) { return g._group === group && termKey_(g) <= k; });
      out.push({ student_id: sid, semester: rows[0].semester, academic_year: rows[0].academic_year,
        total_credit: t.counted, total_point: t.point, gpa: t.gpa,
        cumulative_gpa: summarize_(latestOnly_(upTo, group), st).gpa });
    });
  });
  if (!ids) { replaceTable_('gpa_summary', out); return; }
  // แก้เฉพาะแถวที่ค่าเปลี่ยนจริง ไม่เขียนทั้งชีตใหม่
  var have = {}, drop = [], upd = [], add = [];
  readTable_('gpa_summary').forEach(function (r) {
    if (!want[r.student_id]) return;
    var k = r.student_id + '|' + termKey_(r);
    if (have[k]) drop.push(r._row); else have[k] = r;
  });
  out.forEach(function (n) {
    var k = n.student_id + '|' + termKey_(n), old = have[k];
    if (!old) { add.push(n); return; }
    delete have[k];
    var changed = false;
    Object.keys(n).forEach(function (f) { if (old[f] !== String(n[f])) { old[f] = n[f]; changed = true; } });
    if (changed) upd.push(old);
  });
  Object.keys(have).forEach(function (k) { drop.push(have[k]._row); });
  updateRows_('gpa_summary', upd, 200);
  appendRows_('gpa_summary', add);
  drop.sort(function (a, b) { return b - a; }).forEach(function (row) { deleteRow_('gpa_summary', row); });
}

function apiGpaRecalcAll_(args, ctx) {
  recalcGpa_(null);
  clearDataCache_();   // เผื่อมีการแก้ในสเปรดชีตโดยตรง
  audit_(ctx.user, 'คำนวณ GPA ใหม่ทั้งหมด', '', '');
  return true;
}
