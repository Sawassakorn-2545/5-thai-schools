// รัน: node tests/run.js
var assert = require('assert'), make = require('./gas-mock');
var g = make(), c = g.ctx, pass = 0;
// หลังทุกคำสั่ง แคชที่ยังใช้ได้ต้องตรงกับชีตจริงทุกแถว
var rawApi = g.api, compared = 0;
function checkCache() {
  Object.keys(c.SCHEMA).forEach(function (n) {
    if (!g.sheets[n]) return;
    c.beginMemo_(); var hit = c.cacheRead_(n); if (hit) c.MEMO_.tables[n] = hit;
    var cached = hit && c.readTable_(n); c.MEMO_ = null;
    if (!hit) return;
    var real = c.readTable_(n); if (n === 'users') real.forEach(function (u) { u.password_hash = u.password_hash.slice(-16); });
    assert.strictEqual(JSON.stringify(cached), JSON.stringify(real), 'แคชไม่ตรงกับชีต ' + n); compared++;
  });
}
g.api = function (a, t, x) { var r = rawApi(a, t, x); if (g.sheets.settings) checkCache(); return r; };
function dropCache() { Object.keys(g.cache).forEach(function (k) { if (/^[vt]_/.test(k)) delete g.cache[k]; }); }
function test(name, fn) { fn(); pass++; console.log('ผ่าน  ' + name); }
function ok(r) { assert(r.ok, r.error); return r.data; }
function bad(r, re) { assert.strictEqual(r.ok, false, 'ควรถูกปฏิเสธ'); assert(re.test(r.error), r.error); }
var pw, admin, teacher, viewer;

test('ก่อนติดตั้งแจ้งข้อความชัดเจน', function () { bad(g.api('publicInfo'), /ยังไม่ได้ติดตั้ง/); });
test('คนนอกเรียก setup/seed/reset ผ่านเว็บไม่ได้', function () {
  g.who.active = ''; ['setup', 'seedDemo', 'resetAdminPassword'].forEach(function (f) { assert.throws(function () { c[f](); }, /เจ้าของระบบ/); }); g.who.active = 'owner@example.com';
});
test('setup สร้างครบทุกชีตและรันซ้ำได้', function () {
  c.setup(); c.setup();
  Object.keys(c.SCHEMA).forEach(function (n) { assert.deepStrictEqual(Array.from(g.sheets[n].d[0]), Array.from(c.SCHEMA[n])); });
  assert.strictEqual(c.readTable_('users').length, 1); assert(!g.sheets.Sheet1);
  assert.strictEqual(c.readTable_('settings').length, c.DEFAULT_SETTINGS.length);
  pw = /รหัสผ่าน: (\w+)/.exec(g.logs.join('\n'))[1];
});
test('เข้าสู่ระบบ และไม่เก็บรหัสผ่านตรง ๆ', function () {
  bad(g.api('login', '', { username: 'admin', password: 'x' }), /ไม่ถูกต้อง/);
  admin = ok(g.api('login', '', { username: 'ADMIN', password: pw })).token;
  assert(JSON.stringify(g.sheets.users.d).indexOf(pw) < 0);
});
test('ชีตว่างไม่ทำให้ระบบล้ม', function () {
  ['dashboard', 'studentsList', 'subjectsList', 'docList', 'usersList', 'configGet', 'auditList', 'me'].forEach(function (f) { ok(g.api(f, admin)); });
});
test('ไม่มี token / คำสั่งแปลก ถูกปฏิเสธ', function () {
  var r = c.apiRoutes_(); Object.keys(r).filter(function (k) { return r[k].roles; }).forEach(function (k) { var x = g.api(k, 'zzz'); bad(x, /เข้าสู่ระบบใหม่/); assert.strictEqual(x.code, 'AUTH'); });
  bad(g.api('constructor', admin), /ไม่พบคำสั่ง/);
});
test('ข้อมูลตัวอย่าง + ผู้ใช้ทั้งสามบทบาท', function () {
  c.seedDemo(); assert.throws(function () { c.seedDemo(); });
  ok(g.api('userSave', admin, { _new: true, username: 'kru1', password: 'password1', role: 'Teacher', fullname: 'นางสมมติ ใจดี', rooms: '', homeroom: 'ม.2/1' }));
  ok(g.api('userSave', admin, { _new: true, username: 'kru2', password: 'password2', role: 'Teacher', fullname: 'นายสมมติ ห้องอื่น', rooms: 'ม.3/1' }));
  ok(g.api('userSave', admin, { _new: true, username: 'view', password: 'password3', role: 'Viewer', fullname: 'ผู้ตรวจ' }));
  teacher = ok(g.api('login', '', { username: 'kru1', password: 'password1' })).token;
  viewer = ok(g.api('login', '', { username: 'view', password: 'password3' })).token;
  bad(g.api('userSave', admin, { username: 'admin', role: 'Viewer', fullname: 'x' }), /อย่างน้อย 1/);
});
test('สิทธิ์ตามบทบาทและห้อง', function () {
  ['configGet', 'usersList', 'auditList', 'studentDelete', 'subjectSave', 'gpaRecalcAll'].forEach(function (f) { bad(g.api(f, teacher), /ไม่มีสิทธิ์/); });
  ['studentSave', 'gradesSave', 'docIssue', 'docPrint', 'docRender'].forEach(function (f) { bad(g.api(f, viewer), /ไม่มีสิทธิ์/); });
  var other = ok(g.api('login', '', { username: 'kru2', password: 'password2' })).token;
  assert.strictEqual(ok(g.api('studentsList', other)).length, 0);
  bad(g.api('docPreview', other, { student_id: '01001' }), /รับผิดชอบ/);
  bad(g.api('gradesSave', other, { subject_code: 'ค22101', semester: '1', academic_year: '2568', rows: [{ student_id: '01001', midterm_score: 1 }] }), /รับผิดชอบ/);
  assert.strictEqual(ok(g.api('studentsList', teacher)).length, 3);
  var v = ok(g.api('studentsList', viewer))[0]; assert(/x{8}/.test(v.national_id)); assert.strictEqual(v.birthdate, '');
  assert(/x{8}/.test(ok(g.api('docPreview', viewer, { student_id: '01001' })).student.national_id));
});
test('ตรวจข้อมูลนักเรียน เลข 0 นำหน้า ค.ศ./พ.ศ. และกันสูตร', function () {
  var s = { _new: true, student_id: '00077', national_id: '1234567890123', prefix: 'เด็กชาย', first_name: '=HYPERLINK("x")', last_name: 'ทดสอบ', gender: 'ชาย', birthdate: '29/02/2555', class_level: 'ม.2', room: '1', status: 'กำลังศึกษา' };
  bad(g.api('studentSave', admin, s), /ประชาชน/);
  s.national_id = '000000000099' + c.thaiIdCheckDigit_('000000000099'); ok(g.api('studentSave', admin, s));
  bad(g.api('studentSave', admin, s), /มีอยู่แล้ว/);
  var r = ok(g.api('studentsList', admin)).filter(function (x) { return x.student_id === '00077'; })[0];
  assert.strictEqual(r.birthdate, '2012-02-29'); assert.strictEqual(r.first_name, '=HYPERLINK("x")');
  s._new = false; s.birthdate = '30/02/2555'; bad(g.api('studentSave', admin, s), /วันเกิด/);
  s.birthdate = '01/03/2555'; s.class_level = 'ม.3'; bad(g.api('studentSave', teacher, s), /รับผิดชอบ/);
  bad(g.api('studentDelete', admin, { student_id: '01001' }), /ลบไม่ได้/);
});
test('ตัดเกรดทุกช่วงคะแนน', function () {
  [[100, '4'], [80, '4'], [79.99, '3.5'], [75, '3.5'], [74, '3'], [70, '3'], [65, '2.5'], [60, '2'], [55, '1.5'], [50, '1'], [49.99, '0'], [0, '0']].forEach(function (x) { assert.strictEqual(c.scoreToGrade_(x[0]), x[1]); });
});
test('สูตร GPA: ถ่วงหน่วยกิต ตัด/ปัดทศนิยม นโยบาย ร/มส', function () {
  var rows = [{ credit: '1.5', grade: '4' }, { credit: '1.0', grade: '3.5' }, { credit: '0.5', grade: '0' }, { credit: '1.0', grade: 'ร' }];
  var a = c.summarize_(rows, { gpa_rounding: 'TRUNCATE', incomplete_policy: 'EXCLUDE' }); // 9.5/3 = 3.1666
  assert.deepStrictEqual([a.registered, a.earned, a.gpa], [4, 2.5, '3.16']);
  assert.strictEqual(c.summarize_(rows, { gpa_rounding: 'ROUND', incomplete_policy: 'EXCLUDE' }).gpa, '3.17');
  assert.strictEqual(c.summarize_(rows, { gpa_rounding: 'TRUNCATE', incomplete_policy: 'ZERO' }).gpa, '2.37'); // 9.5/4
  assert.strictEqual(c.summarize_([{ credit: '1', grade: 'มส' }], { incomplete_policy: 'EXCLUDE' }).gpa, '');
  assert.strictEqual(c.formatGpa_(8.7, 3, 'TRUNCATE'), '2.90'); // กันความคลาดเคลื่อนทศนิยม
});
test('บันทึกคะแนน → เกรดและ GPA อัปเดต', function () {
  var k = { subject_code: 'ค22101', semester: '1', academic_year: '2568' };
  function save(row) { return g.api('gradesSave', teacher, Object.assign({ rows: [row] }, k)); }
  function get() { return c.readTable_('grades').filter(function (r) { return r.student_id === '01001' && r.subject_code === 'ค22101'; })[0]; }
  bad(save({ student_id: '01001', midterm_score: 60, final_score: 60 }), /เกิน 100/); bad(save({ student_id: '01001', midterm_score: 'abc' }), /0–100/); bad(save({ student_id: '01001', grade: '5' }), /ไม่ถูกต้อง/);
  ok(save({ student_id: '01001', midterm_score: '40', final_score: '41.5' })); assert.deepStrictEqual([get().grade, get().total_score], ['4', '81.5']);
  ok(save({ student_id: '01001', midterm_score: '40', final_score: '', grade: 'ร' })); assert.strictEqual(get().grade, 'ร');
  ok(save({ student_id: '01001', midterm_score: '40', final_score: '' })); assert.strictEqual(get().grade, '');
  assert.strictEqual(ok(g.api('docPreview', teacher, { student_id: '01001' })).not_ready, 1);
  ok(save({ student_id: '01001', midterm_score: '', final_score: '' })); assert(!get());
  ok(save({ student_id: '01001', midterm_score: '40', final_score: '30' }));
  var gpa = c.readTable_('gpa_summary').filter(function (r) { return r.student_id === '01001'; }); assert.strictEqual(gpa.length, 4);
  // คำนวณซ้ำอย่างอิสระแล้วเทียบ
  var p = 0, cr = 0; c.readTable_('grades').forEach(function (r) { if (r.student_id === '01001') { p += r.credit * r.grade; cr += +r.credit; } });
  assert.strictEqual(gpa[3].cumulative_gpa, (Math.floor(p / cr * 100 + 1e-9) / 100).toFixed(2));
  assert.strictEqual(ok(g.api('docPreview', teacher, { student_id: '01001' })).summary.gpax, gpa[3].cumulative_gpa);
});
test('GPAX แยก ม.ต้น/ม.ปลาย และเรียนซ้ำใช้ครั้งล่าสุด', function () {
  assert.strictEqual(c.levelGroup_('ม.3'), 'มัธยมศึกษาตอนต้น'); assert.strictEqual(c.levelGroup_('ม.4'), 'มัธยมศึกษาตอนปลาย');
  var r = [{ subject_code: 'A', academic_year: '2567', semester: '1', grade: '0' }, { subject_code: 'A', academic_year: '2568', semester: '1', grade: '2' }];
  assert.strictEqual(c.latestOnly_(r, 'มัธยมศึกษาตอนต้น').length, 1); assert.strictEqual(c.latestOnly_(r, 'มัธยมศึกษาตอนต้น')[0].grade, '2'); assert.strictEqual(c.latestOnly_(r, 'ประถมศึกษา').length, 2);
});
var no;
test('ออกเลขที่ต่อเนื่องแยกตามปี', function () {
  no = ok(g.api('docIssue', teacher, { student_id: '01001', academic_year: '2568', remark: '=1+1' })).document_no; assert.strictEqual(no, 'ที่ ศธ 04999/2568-0001');
  assert.strictEqual(ok(g.api('docIssue', admin, { student_id: '01002', academic_year: '2568' })).document_no, 'ที่ ศธ 04999/2568-0002');
  assert.strictEqual(ok(g.api('docIssue', admin, { student_id: '01002', academic_year: '2567', form: 'ALL' })).document_no, 'ที่ ศธ 04999/2567-0001');
  bad(g.api('docIssue', admin, { student_id: '00077' }), /ยังไม่มีผลการเรียน/);
  g.lock.held = true; bad(g.api('docIssue', admin, { student_id: '01002' }), /กำลังบันทึก/); g.lock.held = false;
});
test('ต้นฉบับคงเดิมแม้แก้เกรดภายหลัง, เก็บ PDF ครั้งเดียว, นับพิมพ์, จับไฟล์ถูกแก้', function () {
  var before = JSON.stringify(ok(g.api('docRender', teacher, { document_no: no })).years);
  ok(g.api('gradesSave', teacher, { subject_code: 'ค22101', semester: '1', academic_year: '2568', rows: [{ student_id: '01001', midterm_score: 50, final_score: 50 }] }));
  assert.strictEqual(JSON.stringify(ok(g.api('docRender', teacher, { document_no: no })).years), before);
  bad(g.api('docPrint', teacher, { document_no: no }), /ยังไม่มีไฟล์/); bad(g.api('docSavePdf', teacher, { document_no: no, pdf: 'PGh0bWw+' }), /ไม่ถูกต้อง/);
  var pdf = Buffer.from('%PDF-1.7 test').toString('base64'); ok(g.api('docSavePdf', teacher, { document_no: no, pdf: pdf })); bad(g.api('docSavePdf', teacher, { document_no: no, pdf: pdf }), /มีไฟล์ PDF/);
  assert.strictEqual(ok(g.api('docPrint', teacher, { document_no: no, mode: 'print' })).pdf, pdf);
  assert.strictEqual(ok(g.api('docPrint', teacher, { document_no: no })).print_count, 2);
  assert.strictEqual(ok(g.api('docList', viewer)).filter(function (d) { return d.document_no === no; })[0].print_count, 2);
  g.files[Object.keys(g.files)[0]].getBytes = function () { return [1, 2]; }; bad(g.api('docPrint', teacher, { document_no: no }), /ไม่ตรงกับต้นฉบับ/);
  var a = ok(g.api('auditList', admin, { docs_only: true, q: no })).rows.map(function (r) { return r.action; });
  assert.strictEqual(a.join('|'), ['ดาวน์โหลดเอกสาร', 'พิมพ์เอกสาร', 'บันทึกไฟล์เอกสาร PDF', 'ออกเอกสาร'].join('|'));
});
test('ตั้งค่า: ลิงก์รูปผิดแจ้งทันที, ปิดสิทธิ์ครูมีผล', function () {
  var d = ok(g.api('configGet', admin)); d.school.logo_url = 'https://evil.example/x.png'; bad(g.api('configSave', admin, d), /Google Drive/); d.school.logo_url = '';
  d.settings.teacher_can_issue = '0'; ok(g.api('configSave', admin, d)); bad(g.api('docIssue', teacher, { student_id: '01001' }), /ผู้ดูแลระบบเป็นผู้ออก/);
});
test('แบบรายภาคเรียน: ประเมิน เฉลี่ยชั้น ลำดับที่ และ GPAX ถึงภาคนั้น', function () {
  var t = { semester: '1', academic_year: '2568' }, e = { student_id: '01001', guidance: 'ผ่าน', club_name: 'หมากรุก', character: 'ดี', competency: 'พอใช้' };
  bad(g.api('evalSave', viewer, {}), /ไม่มีสิทธิ์/); bad(g.api('evalSave', teacher, Object.assign({ rows: [Object.assign({}, e, { character: 'เยี่ยม' })] }, t)), /ไม่ถูกต้อง/);
  ok(g.api('evalSave', teacher, Object.assign({ rows: [e] }, t))); ok(g.api('evalSave', teacher, Object.assign({ rows: [e] }, t)));
  assert.strictEqual(c.readTable_('evaluations').filter(function (r) { return r.student_id === '01001'; }).length, 1);
  assert.strictEqual(ok(g.api('evalLoad', teacher, Object.assign({ class_level: 'ม.2', room: '1' }, t))).rows.filter(function (r) { return r.student_id === '01001'; })[0].club_name, 'หมากรุก');
  var d = ok(g.api('docPreview', teacher, { student_id: '01001', academic_year: '2568', form: '1' })), T = d.term, all = c.readTable_('grades').filter(function (r) { return r.academic_year === '2568' && r.semester === '1' && r.grade; });
  assert.strictEqual(T.rows.length, 8); assert.strictEqual(T.evals_missing, 4); assert.strictEqual(d.years.length, 0);
  var tot = {}; all.forEach(function (r) { tot[r.student_id] = (tot[r.student_id] || 0) + +r.total_score; });
  assert.strictEqual(T.got, tot['01001']); assert.strictEqual(+T.rank_score, 1 + Object.keys(tot).filter(function (k) { return tot[k] > tot['01001']; }).length);
  var th = all.filter(function (r) { return r.subject_code === 'ท22101'; }); assert.strictEqual(T.rows[0].avg, (th.reduce(function (a, r) { return a + +r.total_score; }, 0) / th.length).toFixed(2));
  var sum = c.readTable_('gpa_summary').filter(function (r) { return r.student_id === '01001' && r.academic_year === '2568' && r.semester === '1'; })[0];
  assert.deepStrictEqual([T.gpa, d.summary.gpax], [sum.gpa, sum.cumulative_gpa]); assert.strictEqual(c.rankOf_({ a: 5, b: 5, c: 3 }, 'b'), '1'); assert.strictEqual(c.rankOf_({ a: 5, b: 5, c: 3 }, 'c'), '3');
  var old = ok(g.api('docPreview', teacher, { student_id: '01001', academic_year: '2567', form: '1' })); assert.strictEqual(old.student.class_level, 'ม.1'); assert.strictEqual(old.student.room, '');
  bad(g.api('docIssue', admin, { student_id: '01001', academic_year: '2569', form: '1' }), /ยังไม่มีผลการเรียน/); bad(g.api('docPreview', admin, { student_id: '01001', form: '3' }), /แบบเอกสาร/);
  var n = ok(g.api('docIssue', admin, { student_id: '01001', academic_year: '2568', form: '1' })).document_no;
  assert.strictEqual(ok(g.api('docList', admin)).filter(function (x) { return x.document_no === n; })[0].form, 'ภาคเรียนที่ 1');
  assert.strictEqual(ok(g.api('docPreview', admin, { student_id: '01001', academic_year: '2568', form: '1' })).existing.length, 1);
});
test('อัปเกรดจากรุ่นเก่า: setup เติมคอลัมน์และชีตที่ขาด', function () {
  g.sheets.document_files.d.forEach(function (r) { r.length = 6; }); dropCache(); bad(g.api('docList', admin), /รันฟังก์ชัน setup/); c.setup(); ok(g.api('docList', admin));
});
test('หัวกระดาษ ปพ.6: อัปเกรดค่าเดิม แต่ไม่ทับชื่อที่โรงเรียนแก้เอง', function () {
  function title(v) { var r = c.readTable_('settings').filter(function (x) { return x.key === 'document_title'; })[0]; if (v) { r.value = v; c.updateRow_('settings', r._row, r); } return r.value; }
  title('ระเบียนแสดงผลการเรียน (ปพ.5)'); c.setup(); assert(/\(ปพ\.6\)$/.test(title()));
  title('ชื่อเฉพาะของโรงเรียน'); c.setup(); assert.strictEqual(title(), 'ชื่อเฉพาะของโรงเรียน');
});
var K = { subject_code: 'ว22109', semester: '1', academic_year: '2568', class_level: 'ม.2', room: '1' };
function k(o) { var r = {}; [K, o || {}].forEach(function (x) { Object.keys(x).forEach(function (n) { r[n] = x[n]; }); }); return r; }
function byId(rows) { var o = {}; rows.forEach(function (r) { o[r.student_id] = r; }); return o; }
function gradeOf(id) { return c.readTable_('grades').filter(function (g) { return g.student_id === id && g.subject_code === K.subject_code; })[0]; }
var W = { before: 25, mid: 20, after: 25, final: 30 }, P;
test('สมุดรายวิชา: ตัวชี้วัด สัดส่วน และรายการคะแนน', function () {
  c.appendRows_('subjects', [{ subject_code: 'ว22109', subject_name: 'วิชาทดสอบ', credit: '1.0', class_level: 'ม.2', semester: '1', academic_year: '2568' }]);
  var inds = [{ id: 'new1', code: 'ว 1.1 ม.2/1', name: 'ก', type: 'ระหว่างทาง' }, { id: 'new2', code: 'ว 1.1 ม.2/2', name: 'ข', type: 'ปลายทาง' }];
  var items = [{ id: 'new3', cat: 'before', name: 'งาน 1', full: 10, inds: ['new1'] }, { id: 'new4', cat: 'mid', name: 'กลางภาค', full: 40, inds: [] },
    { id: 'new5', cat: 'after', name: 'งาน 2', full: 20, inds: ['new2'] }, { id: 'new6', cat: 'final', name: 'ปลายภาค', full: 60, inds: ['new2'] }];
  bad(g.api('planSave', viewer, k({ weights: W, rounding: 'FLOOR', items: items, indicators: inds })), /สิทธิ์/);
  bad(g.api('planSave', teacher, k({ weights: { before: 25, mid: 20, after: 25, final: 40 }, rounding: 'FLOOR', items: items, indicators: inds })), /100/);
  bad(g.api('bookSave', teacher, k({ part: 'scores', rows: [] })), /ยังไม่มีรายการ/);
  ok(g.api('planSave', teacher, k({ weights: W, rounding: 'FLOOR', items: items, indicators: inds })));
  P = ok(g.api('bookLoad', teacher, k())).plan;
  assert.strictEqual(P.items[0].inds[0], P.indicators[0].id); assert(!/new/.test(JSON.stringify(P)));
});
test('คะแนนย่อย: เทียบสัดส่วน ตัดเกรด และลงชีต grades', function () {
  function sc(a) { var o = {}; P.items.forEach(function (i, n) { if (a[n] !== '') o[i.id] = a[n]; }); return o; }
  bad(g.api('bookSave', viewer, k({ part: 'scores', rows: [{ student_id: '01001', scores: {} }] })), /สิทธิ์/);
  bad(g.api('bookSave', teacher, k({ part: 'scores', rows: [{ student_id: '01001', scores: sc([11, 1, 1, 1]) }] })), /0–10/);
  // 8/10*25 + 30/40*20 + 15/20*25 = 53.75 → 53, 41/60*30 = 20.5 → 20 รวม 73 = 3
  ok(g.api('bookSave', teacher, k({ part: 'scores', rows: [{ student_id: '01001', scores: sc([8, 30, 15, 41]) }, { student_id: '01002', scores: sc([8, 30, 4, '']) }, { student_id: '01003', scores: sc([5, 20, 10, 30]), grade_manual: 'มส' }] })));
  var a = gradeOf('01001'); assert.deepStrictEqual([a.midterm_score, a.final_score, a.total_score, a.grade].join(), '53,20,73,3');
  assert.strictEqual(gradeOf('01002').grade, ''); assert.strictEqual(gradeOf('01003').grade, 'มส');
  var r = byId(ok(g.api('bookLoad', teacher, k())).rows); assert.strictEqual(r['01002'].inds_auto[P.indicators[0].id], 'ผ'); assert.strictEqual(r['01002'].inds_auto[P.indicators[1].id], 'มผ');
  bad(g.api('gradesSave', teacher, k({ rows: [{ student_id: '01001', midterm_score: 1, final_score: 1, grade: '' }] })), /สมุดรายวิชา/);
});
test('แก้สัดส่วนแล้วเกรดคำนวณใหม่ ลบรายการแล้วไม่ใช้รหัสซ้ำ', function () {
  ok(g.api('planSave', teacher, k({ weights: W, rounding: 'DECIMAL', items: P.items, indicators: P.indicators })));
  assert.strictEqual(gradeOf('01001').total_score, '74.25');
  var low = JSON.parse(JSON.stringify(P.items)); low[0].full = 5;
  bad(g.api('planSave', teacher, k({ weights: W, rounding: 'FLOOR', items: low, indicators: P.indicators })), /ลดคะแนนเต็ม/);
  var it = P.items.slice(1).concat([{ id: 'newx', cat: 'before', name: 'งานใหม่', full: 10, inds: [] }]);
  ok(g.api('planSave', teacher, k({ weights: W, rounding: 'FLOOR', items: it, indicators: P.indicators })));
  var b = ok(g.api('bookLoad', teacher, k())); assert.strictEqual(gradeOf('01001').grade, '');
  assert(P.items.every(function (o) { return o.id !== b.plan.items[3].id; })); assert.strictEqual(byId(b.rows)['01001'].scores[P.items[0].id], undefined);
  bad(g.api('subjectDelete', admin, K), /ลบไม่ได้/);
});
test('ล้างคะแนนย่อยหมดแล้วผลใน grades หายตาม', function () {
  ok(g.api('bookSave', teacher, k({ part: 'scores', rows: [{ student_id: '01003', scores: {}, grade_manual: '' }] }))); assert(!gradeOf('01003'));
});
test('คุณลักษณะ/การอ่าน/สมรรถนะรายวิชา สรุปขึ้นเอกสาร ค่าที่กรอกเองมาก่อน', function () {
  assert.strictEqual(c.modeHigh_(['1', '3', '3', '2']), 3); assert.strictEqual(c.modeHigh_(['1', '2']), 2); assert.strictEqual(c.modeHigh_(['', '']), ''); assert.strictEqual(c.modeHigh_(['0', '0', '1']), 0);
  ok(g.api('bookSave', teacher, k({ part: 'character', rows: [{ student_id: '01001', values: [2, 2, 2, 3, 3, 1, 1, 2] }] })));
  ok(g.api('bookSave', teacher, k({ part: 'reading', rows: [{ student_id: '01001', values: [3, 3, 3, 1, ''] }] })));
  ok(g.api('bookSave', teacher, k({ part: 'competency', rows: [{ student_id: '01001', values: [0, 0, 0, 0, 1] }] })));
  bad(g.api('bookSave', teacher, k({ part: 'reading', rows: [{ student_id: '01001', values: [4] }] })), /ไม่ถูกต้อง|การอ่าน/);
  var q = c.qualityFromSubjects_('1', '2568')['01001']; assert.strictEqual([q.character, q.reading, q.competency].join(), 'ดี,ดีเยี่ยม,ปรับปรุง');
  var saved = c.readTable_('evaluations').filter(function (e) { return e.student_id === '01001' && e.semester === '1' && e.academic_year === '2568'; })[0];
  var st = byId(c.readTable_('students'))['01001'], t = c.termReport_(st, '2568', '1', [], {}, 'ม.2'); assert.strictEqual(t.evals.character, saved.character);
  saved.character = ''; c.updateRow_('evaluations', saved._row, saved); assert.strictEqual(c.termReport_(st, '2568', '1', [], {}, 'ม.2').evals.character, 'ดี');
});
test('เวลาเรียนรายวิชาและรายวัน', function () {
  bad(g.api('attendSave', teacher, k({ date: '2999-01-01', hours: 1, marks: {} })), /อนาคต/); bad(g.api('attendSave', teacher, k({ date: '2025-06-02', hours: 0, marks: {} })), /ชั่วโมง/);
  bad(g.api('attendSave', teacher, k({ room: '9', date: '2025-06-02', hours: 1, marks: {} })), /รับผิดชอบ/); bad(g.api('attendSave', viewer, k({ date: '2025-06-02', hours: 1, marks: {} })), /สิทธิ์/);
  ok(g.api('attendSave', teacher, k({ date: '2025-06-02', hours: 2, marks: { '01001': 'ขาด' } }))); ok(g.api('attendSave', teacher, k({ date: '2025-06-03', hours: 1, marks: { '01001': 'ป่วย', '01002': 'ไม่นับ' } })));
  ok(g.api('attendSave', teacher, k({ date: '2025-06-03', hours: 1, marks: { '01002': 'ไม่นับ' } })));   // บันทึกซ้ำวันเดิม = แก้ ไม่เพิ่มแถว
  var d = ok(g.api('attendLoad', teacher, k())); assert.strictEqual(d.sessions.length, 2);
  var a = byId(d.rows)['01001'].stats; assert.strictEqual([a.present, a.full, a.percent, byId(d.rows)['01002'].stats.full].join(), '1,3,33.33,2');
  ok(g.api('attendSave', teacher, k({ subject_code: '', date: '2025-06-02', marks: { '01001': 'ลา' } }))); assert.strictEqual(byId(ok(g.api('attendLoad', teacher, k({ subject_code: '' }))).rows)['01001'].stats.percent, '0.00');
  var st = byId(c.readTable_('students'))['01001']; assert.strictEqual(c.termReport_(st, '2568', '1', [], {}, 'ม.2').attend.full, 1); assert.strictEqual(c.termReport_(st, '2567', '1', [], {}, 'ม.1').attend, null);
  ok(g.api('attendDelete', teacher, k({ date: '2025-06-02' }))); assert.strictEqual(ok(g.api('attendLoad', teacher, k())).sessions.length, 1);
});
test('ครูต่างห้องแก้สัดส่วนที่มีคะแนนห้องอื่นไม่ได้', function () {
  c.appendRows_('students', [{ student_id: '09001', prefix: 'เด็กชาย', firstname: 'สมมติ', lastname: 'ห้องสอง', class_level: 'ม.2', room: '2', status: 'กำลังศึกษา' }]);
  ok(g.api('userSave', admin, { _new: true, username: 'kru9', password: 'password2', role: 'Teacher', fullname: 'ครูเก้า', homeroom: 'ม.2/2' }));
  var t2 = ok(g.api('login', '', { username: 'kru9', password: 'password2' })).token, b = ok(g.api('bookLoad', t2, k({ room: '2' })));
  assert(/ห้องอื่น/.test(b.plan_locked)); bad(g.api('planSave', t2, k({ weights: W, rounding: 'FLOOR', items: b.plan.items, indicators: [] })), /ห้องอื่น/);
  bad(g.api('bookLoad', t2, k()), /รับผิดชอบ/); bad(g.api('bookSave', t2, k({ part: 'reading', rows: [{ student_id: '01001', values: [1] }] })), /รับผิดชอบ/);
});
test('แคช: อ่านซ้ำไม่แตะชีต, บันทึกแล้วเห็นทันที, ไม่เก็บแฮชเต็ม', function () {
  ok(g.api('studentsList', admin)); var b = g.stat.read; ok(rawApi('studentsList', admin)); assert.strictEqual(g.stat.read, b);
  var s = ok(g.api('studentsList', admin)).filter(function (x) { return x.student_id === '01001'; })[0]; s.national_id = c.readTable_('students').filter(function (x) { return x.student_id === '01002'; })[0].national_id;
  bad(g.api('studentSave', admin, s), /./);   // บันทึกไม่ผ่าน แคชยังถูกต้อง
  var full = c.readTable_('users').map(function (u) { return u.password_hash; }), all = JSON.stringify(g.cache); full.forEach(function (h) { assert(all.indexOf(h) < 0); });
});
test('แคช: แก้ชีตตรง งานเขียนใช้ค่าจริง และปุ่มคำนวณ GPA ล้างแคช', function () {
  ok(g.api('usersList', admin)); var u = g.sheets.users.d.filter(function (r) { return r[0] === 'kru9'; })[0], col = c.SCHEMA.users.indexOf('role');
  var t2 = ok(g.api('login', '', { username: 'kru9', password: 'password2' })).token; ok(rawApi('me', t2)); u[col] = 'Viewer';
  bad(rawApi('attendSave', t2, k({ room: '2', date: '2025-06-02', hours: 1, marks: {} })), /สิทธิ์/);   // ลดสิทธิ์ในชีตโดยตรง: บันทึกไม่ได้ทันที
  u[col] = 'Teacher'; g.sheets.subjects.d[1][1] = 'ชื่อแก้ในชีต'; ok(rawApi('gpaRecalcAll', admin));
  assert(ok(g.api('subjectsList', admin)).some(function (x) { return x.subject_name === 'ชื่อแก้ในชีต'; }));
});
test('แคช: มีคนบันทึกคั่นกลางการอ่าน ข้อมูลเก่าไม่ค้าง', function () {
  dropCache(); ok(rawApi('me', admin)); delete g.cache[Object.keys(g.cache).filter(function (x) { return /^t_students_/.test(x); })[0]];
  var real = g.sheets.students.getDataRange, once = false;
  g.sheets.students.getDataRange = function () { var rg = real.call(this), old = rg.getValues(); if (!once) { once = true; c.bumpVersion_('students'); this.d[1][3] = 'ชื่อใหม่'; } return { getValues: function () { return old; } }; };
  ok(rawApi('studentsList', admin)); delete g.sheets.students.getDataRange;
  assert.strictEqual(ok(g.api('studentsList', admin))[0].first_name, c.readTable_('students')[0].first_name); checkCache();
});
test('บันทึก PDF แล้วสำเนาข้อมูลเอกสารไม่หาย, ผลบันทึกแนบข้อมูลล่าสุด', function () {
  g.sheets.document_files.d.slice(1).forEach(function (r) { assert(!r[0] || r[1].length > 100); }); assert.throws(function () { c.updateRow_('document_files', 2, c.readTable_('document_files')[0]); }, /snapshot_json/);
  var a = ok(g.api('bookSave', teacher, k({ part: 'reading', rows: [{ student_id: '01002', values: [3, 3, 3, 3, 3] }] }))).fresh; assert.deepStrictEqual(a, ok(g.api('bookLoad', teacher, k())));
});
test('แคชขนาดใหญ่แบ่งชิ้นและอ่านกลับครบ', function () {
  var rows = []; for (var i = 0; i < 15000; i++) rows.push([String(i), 'ค' + (i * 7919 % 99991), String(i * 31 % 97), 'ทดสอบ' + (i * 104729 % 1000003)]);
  c.beginMemo_(); c.cacheRead_('grades'); c.cacheWrite_('grades', c.MEMO_.vers.v_grades, { head: ['a'], rows: rows }); assert.strictEqual(JSON.stringify(c.cacheRead_('grades').rows), JSON.stringify(rows)); c.MEMO_ = null;
  assert(Object.keys(g.cache).filter(function (x) { return /^t_grades/.test(x); }).length > 1); dropCache(); assert(compared > 500);
});
test('พิมพ์ ปพ.5: ครูประจำห้องได้ ห้องอื่นและผู้ดูข้อมูลไม่ได้ ผลตรงกับชีต grades', function () {
  var r = ok(g.api('bookReport', teacher, k())), a = byId(r.rows)['01002'], G = gradeOf('01002');
  assert.strictEqual([a.result.during, a.result.total, a.result.grade].join(), [G.midterm_score, G.total_score, G.grade].join()); assert.strictEqual(r.sessions.length, 1); assert(r.school.name);
  bad(g.api('bookReport', viewer, k()), /สิทธิ์/); bad(g.api('bookReport', teacher, k({ room: '2' })), /รับผิดชอบ/); bad(g.api('bookPrinted', teacher, k({ room: '2' })), /รับผิดชอบ/);
  ok(g.api('bookPrinted', teacher, k())); assert.strictEqual(ok(g.api('auditList', admin)).rows[0].action, 'พิมพ์ ปพ.5');
  var d = ok(g.api('bookReport', teacher, k({ subject_code: 'ท22101' }))); assert(d.rows.some(function (x) { return x.result.total; })); assert.strictEqual(d.plan.items.length, 0);   // วิชาที่กรอกคะแนนรวม
});
test('ครูประจำชั้น: กำหนดรายห้อง 2 คน ลำดับไม่สลับเมื่อแก้ผู้ใช้ ขึ้น ปพ.5 และ ปพ.6', function () {
  function row(t1, t2) { return { rows: [{ class_level: 'ม.2', room: '1', t1: t1, t2: t2 }] }; }
  bad(g.api('homeroomsSave', teacher, row('kru9', '')), /สิทธิ์/); bad(g.api('homeroomsSave', admin, row('view', '')), /ไม่พบครู/); bad(g.api('homeroomsSave', admin, row('kru9', 'kru9')), /คนเดียวกัน/);
  ok(g.api('homeroomsSave', admin, row('kru9', 'kru1')));
  var names = function () { return ok(g.api('bookReport', teacher, k())).homeroom.join('|'); }, n9 = 'ครูเก้า', n1 = c.readTable_('users').filter(function (u) { return u.username === 'kru1'; })[0].fullname;
  assert.strictEqual(names(), n9 + '|' + n1); assert.strictEqual(ok(g.api('docPreview', admin, { student_id: '01001', form: '1', academic_year: '2568' })).sign.teacher, n9);
  var u = ok(g.api('usersList', admin)).filter(function (x) { return x.username === 'kru1'; })[0]; assert(/ม\.2\/1/.test(u.homeroom)); ok(g.api('userSave', admin, u)); assert.strictEqual(names(), n9 + '|' + n1);
  ok(g.api('userSave', admin, { _new: true, username: 'kru10', password: 'password9', role: 'Teacher', fullname: 'ครูสิบ' })); bad(g.api('userSave', admin, { username: 'kru10', role: 'Teacher', fullname: 'ครูสิบ', homeroom: 'ม.2/1' }), /ครบ 2 คน/);
  ok(g.api('homeroomsSave', admin, row('', 'kru1'))); assert.strictEqual(names(), n1);
  assert(c.readTable_('user_scope').some(function (r) { return r.username === 'kru9' && r.room === '1' && r.is_homeroom === '0'; }));   // ยังสอนห้องเดิมได้
  assert.strictEqual(ok(g.api('homeroomsLoad', admin)).rooms.filter(function (r) { return r.class_level === 'ม.2' && r.room === '1'; })[0].t1, 'kru1');
});
test('วันเรียนของรายวิชา: แยกห้อง ตรวจค่า และแนะนำช่วงวันของภาคเรียน', function () {
  function sch(o) { return k(Object.assign({ days: { 1: 1, 3: 2 }, start_date: '2025-05-16', end_date: '2025-09-30', skip_dates: ['2025-06-04', '2027-01-01'] }, o)); }
  bad(g.api('scheduleSave', viewer, sch()), /สิทธิ์/); bad(g.api('scheduleSave', teacher, sch({ room: '2' })), /รับผิดชอบ/); bad(g.api('scheduleSave', teacher, sch({ days: {} })), /อย่างน้อย 1 วัน/);
  bad(g.api('scheduleSave', teacher, sch({ days: { 1: 99 } })), /ชั่วโมง/); bad(g.api('scheduleSave', teacher, sch({ end_date: '2025-01-01' })), /หลังวันเริ่ม/); bad(g.api('scheduleSave', teacher, sch({ subject_code: '' })), /รายวิชา/);
  var f = ok(g.api('scheduleSave', teacher, sch())).fresh; assert.deepStrictEqual(JSON.parse(JSON.stringify(f.schedule)), { exists: true, days: { 1: 1, 3: 2 }, start_date: '2025-05-16', end_date: '2025-09-30', skip_dates: ['2025-06-04'] });
  ok(g.api('scheduleSave', teacher, sch({ days: { 5: 1 } }))); assert.strictEqual(c.readTable_('class_schedule').length, 1);
  var o = ok(g.api('attendLoad', teacher, k({ subject_code: 'ท22101' }))).schedule; assert.strictEqual([o.exists, o.start_date, Object.keys(o.days).length].join(), 'false,2025-05-16,0');
  assert.strictEqual(ok(g.api('attendLoad', teacher, k({ subject_code: '' }))).schedule, null);
});
test('เวลาเรียนรายวันกับรายวิชาเชื่อมกัน โดยไม่แก้ข้อมูลที่บันทึกแล้ว', function () {
  function save(o) { ok(g.api('attendSave', admin, k(Object.assign({ hours: 1 }, o)))); }
  save({ subject_code: '', date: '2025-07-01', marks: { '01001': 'ลา' } }); save({ date: '2025-07-02', marks: { '01001': 'ขาด', '01002': 'ป่วย' } }); save({ subject_code: 'ท22101', date: '2025-07-02', marks: { '01001': 'ขาด' } });
  var sub = ok(g.api('attendLoad', admin, k())), day = ok(g.api('attendLoad', admin, k({ subject_code: '' })));
  assert.strictEqual(sub.link['2025-07-01'].marks['01001'], 'ลา'); assert(!sub.link['2025-07-02']); assert(!sub.sessions.some(function (s) { return s.date === '2025-07-01'; }));
  assert.strictEqual(day.link['2025-07-02'].n, 2); assert.strictEqual(day.link['2025-07-02'].by['01001'].length, 2); assert.strictEqual(day.link['2025-07-02'].by['01002'].join(), k().subject_code + ',ป่วย'); assert(!day.link['2025-07-01']);
  // ครูที่ไม่ใช่ครูประจำชั้นไม่เห็นเวลาเรียนวิชาอื่นผ่านหน้ารายวัน
  ok(g.api('homeroomsSave', admin, { rows: [{ class_level: 'ม.2', room: '1', t1: 'kru1', t2: '' }] })); var t9 = ok(g.api('login', '', { username: 'kru9', password: 'password2' })).token;
  assert.strictEqual(Object.keys(ok(g.api('attendLoad', t9, k({ subject_code: '' }))).link).length, 0); assert(Object.keys(ok(g.api('attendLoad', teacher, k({ subject_code: '' }))).link).length > 0);
  // ห้องและภาคเรียนอื่นไม่ปน
  assert.strictEqual(Object.keys(ok(g.api('attendLoad', admin, k({ subject_code: '', room: '2' }))).link).length, 0);
  [['', '2025-07-01'], [k().subject_code, '2025-07-02'], ['ท22101', '2025-07-02']].forEach(function (x) { ok(g.api('attendDelete', admin, k({ subject_code: x[0], date: x[1] }))); });
});
test('ดึงเวลาเรียนจากครูประจำชั้น: เฉพาะวันเรียนที่ค้าง ไม่ทับของเดิม', function () {
  var key = k({ subject_code: 'ท22101' });
  function day(date, marks) { ok(g.api('attendSave', admin, k({ subject_code: '', date: date, hours: 1, marks: marks }))); }
  bad(g.api('attendPull', teacher, key), /กำหนดวันเรียน/); bad(g.api('attendPull', viewer, key), /สิทธิ์/); bad(g.api('attendPull', teacher, k({ subject_code: '' })), /รายวิชา/); bad(g.api('attendPull', teacher, k({ subject_code: 'ท22101', room: '2' })), /รับผิดชอบ/);
  // จันทร์ 1 ชม. พุธ 2 ชม. 7–18 ก.ค. 2568 งดพุธ 16
  ok(g.api('scheduleSave', teacher, Object.assign({}, key, { days: { 1: 1, 3: 2 }, start_date: '2025-07-07', end_date: '2025-07-18', skip_dates: ['2025-07-16'] })));
  bad(g.api('attendPull', teacher, key), /ยังไม่ได้เช็กรายวันอีก 3 วัน/);
  day('2025-07-07', { '01001': 'ขาด' }); day('2025-07-08', { '01001': 'ป่วย' }); day('2025-07-09', { '01001': 'ลา' }); day('2025-07-16', { '01001': 'ขาด' });
  ok(g.api('attendSave', teacher, Object.assign({}, key, { date: '2025-07-07', hours: 3, marks: {} })));
  var r = ok(g.api('attendPull', teacher, key)); assert.strictEqual([r.added, r.missing].join(), '1,1');
  var s = {}; r.fresh.sessions.forEach(function (x) { s[x.date] = x; });
  assert.strictEqual(Object.keys(s).sort().join(), '2025-07-07,2025-07-09'); assert.strictEqual([s['2025-07-07'].hours, s['2025-07-07'].marks['01001'], s['2025-07-09'].hours, s['2025-07-09'].marks['01001']].join(), '3,,2,ลา');
  bad(g.api('attendPull', teacher, key), /ไม่มีวันเรียนที่ดึงได้/);
  ok(g.api('teachSave', admin, { semester: '1', academic_year: key.academic_year, rows: [{ subject_code: 'ท22101', class_level: 'ม.2', room: '1', t1: 'kru9', t2: '' }] })); bad(g.api('attendPull', teacher, key), /เฉพาะครูผู้สอน/);
  ok(g.api('teachSave', admin, { semester: '1', academic_year: key.academic_year, rows: [{ subject_code: 'ท22101', class_level: 'ม.2', room: '1', t1: '', t2: '' }] }));
  ['2025-07-07', '2025-07-09'].forEach(function (d) { ok(g.api('attendDelete', admin, Object.assign({}, key, { date: d }))); });
  ['2025-07-07', '2025-07-08', '2025-07-09', '2025-07-16'].forEach(function (d) { ok(g.api('attendDelete', admin, k({ subject_code: '', date: d }))); });
});
test('ครูผู้สอนรายวิชา: แก้ได้เฉพาะผู้สอน ครูประจำชั้นดูได้ ครูอื่นเปิดไม่ได้', function () {
  function T(rows) { return { semester: '1', academic_year: k().academic_year, rows: rows }; }
  function r1(t1, t2, o) { return Object.assign({ subject_code: k().subject_code, class_level: 'ม.2', room: '1', t1: t1, t2: t2 || '' }, o); }
  var kru9 = ok(g.api('login', '', { username: 'kru9', password: 'password2' })).token, kru10 = ok(g.api('login', '', { username: 'kru10', password: 'password9' })).token;
  var one = { rows: [{ student_id: '01001', values: ['3', '', '', '', '', '', '', ''] }], part: 'character' };
  bad(g.api('teachSave', teacher, T([r1('kru9')])), /สิทธิ์/); bad(g.api('teachLoad', teacher, T([])), /สิทธิ์/); bad(g.api('teachSave', admin, T([r1('view')])), /ไม่พบครู/);
  bad(g.api('teachSave', admin, T([r1('kru9', 'kru9')])), /คนเดียวกัน/); bad(g.api('teachSave', admin, T([r1('kru9', '', { subject_code: 'ไม่มี' })])), /ไม่พบรายวิชา/); bad(g.api('teachSave', admin, T([])), /ไม่มีรายการ/);
  ok(g.api('homeroomsSave', admin, { rows: [{ class_level: 'ม.2', room: '1', t1: 'kru1', t2: '' }] }));
  // ยังไม่กำหนด: สิทธิ์เดิม
  ok(g.api('bookSave', kru9, k(one))); bad(g.api('bookLoad', kru10, k()), /รับผิดชอบห้อง/);
  // กำหนดให้ kru10 (ไม่เคยมีห้องนี้) → ได้ห้องอัตโนมัติและแก้ได้
  ok(g.api('teachSave', admin, T([r1('kru10')]))); ok(g.api('bookSave', kru10, k(one)));
  assert.strictEqual(c.readTable_('user_scope').filter(function (x) { return x.username === 'kru10' && x.room === '1' && x.is_homeroom === '0'; }).length, 1);
  // ครูอื่นในห้องเดียวกันถูกปฏิเสธทุกทาง
  var att = { date: '2025-06-02', hours: 1, marks: {} }, sch = { days: { 1: 1 }, start_date: '2025-05-16', end_date: '2025-09-30' }, gr = { rows: [{ student_id: '01001', midterm_score: 1, final_score: 1 }] };
  [['bookLoad', {}], ['bookReport', {}], ['bookPrinted', {}], ['gradesLoad', {}], ['attendLoad', {}], ['bookSave', one], ['attendSave', att], ['attendDelete', att], ['scheduleSave', sch]].forEach(function (x) { bad(g.api(x[0], kru9, k(x[1])), /ครูผู้สอนคนอื่น/); });
  // ครูประจำชั้นดู/พิมพ์ได้ แต่แก้ไม่ได้
  ['bookLoad', 'bookReport', 'bookPrinted', 'attendLoad'].forEach(function (f) { ok(g.api(f, teacher, k())); }); assert.strictEqual(ok(g.api('gradesLoad', teacher, k())).can_edit, false);
  [['bookSave', one], ['attendSave', att], ['attendDelete', att], ['scheduleSave', sch]].forEach(function (x) { bad(g.api(x[0], teacher, k(x[1])), /เฉพาะครูผู้สอน/); });
  assert(/ครูผู้สอน/.test(ok(g.api('bookLoad', teacher, k())).plan_locked)); bad(g.api('planSave', teacher, k({})), /ครูผู้สอน/);
  // วิชาที่กรอกคะแนนรวม
  ok(g.api('teachSave', admin, T([r1('kru10', '', { subject_code: 'ท22101' })]))); bad(g.api('gradesSave', kru9, k(Object.assign({ subject_code: 'ท22101' }, gr))), /ครูผู้สอนคนอื่น/); bad(g.api('gradesSave', teacher, k(Object.assign({ subject_code: 'ท22101' }, gr))), /เฉพาะครูผู้สอน/);
  // เวลาเรียนรายวันและผู้ดูแล/ผู้ดูข้อมูลไม่ได้รับผลกระทบ
  ok(g.api('attendLoad', kru9, k({ subject_code: '' }))); ok(g.api('bookLoad', admin, k())); ok(g.api('bookLoad', viewer, k())); bad(g.api('bookSave', viewer, k(one)), /สิทธิ์/);
  // สอนร่วมสองคน ลำดับถูก และรายการวิชาบอกสิทธิ์
  ok(g.api('teachSave', admin, T([r1('kru10', 'kru9')]))); ok(g.api('bookSave', kru9, k(one))); assert.strictEqual(ok(g.api('bookReport', teacher, k())).teachers.join(), 'ครูสิบ,ครูเก้า');
  function acc(tok, code) { return ok(g.api('subjectsList', tok)).filter(function (s) { return s.subject_code === code && s.semester === '1' && s.academic_year === k().academic_year; })[0].teach['ม.2/1']; }
  assert.strictEqual([acc(kru9, 'ท22101').access, acc(teacher, 'ท22101').access, acc(kru10, 'ท22101').access, acc(kru10, 'ท22101').mine].join(), ',read,edit,true');
  // นำห้องออกจากครูที่ยังสอนอยู่ไม่ได้ ลบบัญชีแล้วการมอบหมายหายไปด้วย
  bad(g.api('userSave', admin, { username: 'kru10', role: 'Teacher', fullname: 'ครูสิบ', rooms: '' }), /ยังสอนวิชา/);
  ok(g.api('userDelete', admin, { username: 'kru10' })); assert.strictEqual(c.readTable_('subject_teachers').map(function (x) { return x.username; }).join(), 'kru9');
  ok(g.api('teachSave', admin, T([r1('')]))); assert.strictEqual(c.readTable_('subject_teachers').length, 0); ok(g.api('bookSave', teacher, k(one)));
});
test('นำเข้าข้อมูล: ตรวจก่อน ข้ามของเดิม แจ้งแถวผิด และไม่เก็บรหัสผ่านดิบ', function () {
  function nid(x) { return x + c.thaiIdCheckDigit_(x); }
  function st(id, n, o) { return Object.assign({ student_id: id, national_id: nid('99999999' + n), prefix: 'ด.ช.', first_name: 'สมมติ', last_name: 'นำเข้า', gender: '', birthdate: '15/04/2554', class_level: 'ม.1', room: 'ม.1/7', status: '' }, o); }
  function sum(r) { return r.results.map(function (x) { return x.status; }).join(); }
  var rows = [st('70001', '0001'), st('70002', '0002', { prefix: 'เด็กหญิง' }), st('70001', '0003'), st('70004', '0001'), st('70005', '0005', { national_id: '1234567890123' }), st('70006', '0006', { birthdate: '31/02/2554' }), st('70007', '0007', { class_level: 'ม.9' }), st('01001', '0008')];
  bad(g.api('importCheck', teacher, { kind: 'students', rows: rows }), /สิทธิ์/); bad(g.api('importSave', teacher, { kind: 'students', rows: rows }), /สิทธิ์/); bad(g.api('importCheck', admin, { kind: 'constructor', rows: rows }), /ประเภท/); bad(g.api('importCheck', admin, { kind: 'students', rows: [] }), /ไม่มีข้อมูล/);
  var n = c.readTable_('students').length, r = ok(g.api('importCheck', admin, { kind: 'students', rows: rows })); assert.strictEqual(sum(r), 'ok,ok,error,error,error,error,error,exists'); assert.strictEqual(c.readTable_('students').length, n);
  assert(/ซ้ำกับแถวอื่น/.test(r.results[2].message) && /ประชาชนซ้ำ/.test(r.results[3].message) && /วันเกิด/.test(r.results[5].message));
  var before = byId(c.readTable_('students'))['01001'].first_name; r = ok(g.api('importSave', admin, { kind: 'students', rows: rows })); assert.strictEqual(r.added, 2);
  var S = byId(c.readTable_('students')); assert.strictEqual([S['70001'].prefix, S['70001'].gender, S['70002'].gender, S['70001'].birthdate, S['70001'].room, S['70001'].status].join(), 'เด็กชาย,ชาย,หญิง,2011-04-15,7,กำลังศึกษา'); assert.strictEqual(S['01001'].first_name, before);
  assert.strictEqual(sum(ok(g.api('importSave', admin, { kind: 'students', rows: rows.slice(0, 2) }))), 'exists,exists');   // นำเข้าซ้ำไม่เพิ่ม
  var sj = { subject_code: 'ค 21109', subject_name: 'คณิต', credit: '1.50', class_level: 'ม.1', semester: '1', academic_year: '2568' };
  r = ok(g.api('importSave', admin, { kind: 'subjects', rows: [sj, Object.assign({}, sj, { semester: '2' }), Object.assign({}, sj, { semester: '3' }), sj] })); assert.strictEqual(sum(r), 'ok,ok,error,error'); assert.strictEqual(c.readTable_('subjects').filter(function (x) { return x.subject_code === 'ค21109' && x.credit === '1.5'; }).length, 2);
  var t = [{ username: 'Imp1', fullname: 'ครูนำเข้าหนึ่ง', rooms: 'ม.1/7, ม.1/8', homeroom: 'ม.1/7' }, { username: 'imp2', fullname: 'ครูนำเข้าสอง', password: 'mypass88', homeroom: 'ม.1/7' }, { username: 'imp3', fullname: 'ครูสาม', homeroom: 'ม.1/7' }, { username: 'imp4', fullname: 'ครูสี่', password: 'สั้น' }, { username: 'admin', fullname: 'ทับแอดมิน', password: 'hacked123' }, { username: 'imp5', fullname: 'ครูห้า', rooms: 'ห้อง1' }];
  r = ok(g.api('importCheck', admin, { kind: 'teachers', rows: t })); assert.strictEqual(sum(r), 'ok,ok,error,error,exists,error'); assert.strictEqual(r.passwords.length, 0); assert(!c.readTable_('users').some(function (u) { return u.username === 'imp1'; }));
  r = ok(g.api('importSave', admin, { kind: 'teachers', rows: t })); assert.strictEqual([r.added, r.passwords.length, r.passwords[0].username].join(), '2,1,imp1');
  var me = ok(g.api('login', '', { username: 'imp1', password: r.passwords[0].password })); assert.strictEqual(me.user.role + me.user.scope.slice().sort().join(), 'Teacherม.1/7,ม.1/8'); ok(g.api('login', '', { username: 'imp2', password: 'mypass88' })); bad(g.api('login', '', { username: 'admin', password: 'hacked123' }), /ไม่ถูกต้อง/);
  assert.strictEqual(c.homeroomTeachers_('ม.1', '7').join(), 'ครูนำเข้าหนึ่ง,ครูนำเข้าสอง');
  var raw = JSON.stringify([c.readTable_('users'), c.readTable_('audit_log'), g.logs, g.cache]); assert(raw.indexOf(r.passwords[0].password) < 0 && raw.indexOf('mypass88') < 0);
});
test('เปลี่ยนรหัส/ลบบัญชี ทำให้ session เก่าใช้ไม่ได้', function () {
  var t2 = ok(g.api('login', '', { username: 'kru1', password: 'password1' })).token;
  ok(g.api('changePassword', teacher, { old_password: 'password1', new_password: 'newpass99' })); ok(g.api('me', teacher)); bad(g.api('me', t2), /เข้าสู่ระบบใหม่/);
  ok(g.api('userDelete', admin, { username: 'kru1' })); bad(g.api('me', teacher), /เข้าสู่ระบบใหม่/);
});
test('ใส่รหัสผิด 5 ครั้งถูกพัก', function () {
  for (var i = 0; i < 5; i++) bad(g.api('login', '', { username: 'view', password: 'no' }), /ไม่ถูกต้อง/); bad(g.api('login', '', { username: 'view', password: 'password3' }), /รอ 10 นาที/);
});
test('ล็อกถูกปลดเสมอ', function () { assert.strictEqual(g.lock.held, false); assert(!g.logs.some(function (l) { return /^ERR/.test(l) && !/ไม่ตรงกับ/.test(l); }), g.logs.filter(function (l) { return /^ERR/.test(l); }).join('\n')); });
console.log('\nผ่านทั้งหมด ' + pass + ' ชุด');
