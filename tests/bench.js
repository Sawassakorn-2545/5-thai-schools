// เทียบจำนวนครั้งที่เรียก Google Sheets ต่อคำสั่ง: node tests/bench.js [โฟลเดอร์ระบบรุ่นอื่น]
var path = require('path'), dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
var fs = require('fs'), vm = require('vm'), mock = path.join(__dirname, 'gas-mock.js');
var code = fs.readFileSync(mock, 'utf8').replace("path.join(__dirname, '..', 'src')", JSON.stringify(path.join(dir, 'src')));
var m = { exports: {} }; new Function('module', 'require', '__dirname', code)(m, require, __dirname);
var g = m.exports(), c = g.ctx, N = 600, S = [], J = [], G = [], D = [];
c.setup(); c.seedDemo();
for (var i = 0; i < N; i++) { S.push({ student_id: String(20000 + i), national_id: String(1e12 + i), prefix: 'เด็กชาย', first_name: 'สมมติ' + i, last_name: 'ทดสอบ', gender: 'ชาย', birthdate: '2011-01-01', class_level: 'ม.' + (1 + i % 6), room: String(1 + Math.floor(i / 6) % 3), status: 'กำลังศึกษา' }); }
['2567', '2568'].forEach(function (y) { ['1', '2'].forEach(function (t) { for (var l = 1; l <= 6; l++) for (var k = 0; k < 12; k++) {
  var code = 'ท' + l + '9' + k + y.slice(3) + t; J.push({ subject_code: code, subject_name: 'วิชา ' + k, credit: '1', class_level: 'ม.' + l, semester: t, academic_year: y });
  S.forEach(function (s) { if (s.class_level === 'ม.' + l) G.push({ student_id: s.student_id, subject_code: code, midterm_score: '50', final_score: '25', total_score: '75', grade: '3.5', credit: '1', semester: t, academic_year: y }); }); } }); });
for (i = 0; i < 300; i++) D.push({ document_no: 'ที่ ศธ 1/2568-' + i, snapshot_json: new Array(8000).join('x'), pdf_file_id: 'x', pdf_sha256: 'x', created_by: 'a', created_at: 'x', doc_form: 'สะสม' });
c.appendRows_('students', S); c.appendRows_('subjects', J); c.appendRows_('grades', G); c.appendRows_('document_files', D); c.recalcGpa_(null);
var pw = /รหัสผ่าน: (\w+)/.exec(g.logs.join('\n'))[1], tok = g.api('login', '', { username: 'admin', password: pw }).data.token;
var key = { subject_code: J[12].subject_code, semester: '1', academic_year: '2567', class_level: 'ม.2', room: '1' }, ids = S.filter(function (s) { return s.class_level === 'ม.2' && s.room === '1'; }), n = 0;
function run(name, fn, args) { var b = Object.assign({}, g.stat), r = g.api(fn, tok, args); if (!r.ok) throw new Error(fn + ' ' + r.error);
  console.log([name, 'อ่าน ' + (g.stat.read - b.read) + ' ครั้ง', (g.stat.cells - b.cells) + ' ช่อง', 'เขียน ' + (g.stat.write - b.write) + ' ครั้ง', (g.stat.wcells - b.wcells) + ' ช่อง', 'แคช ' + (g.stat.cacheCalls - b.cacheCalls)].join(' | ')); }
console.log('grades ' + G.length + ' แถว นักเรียน ' + N);
function rows() { n++; return ids.map(function (s) { return { student_id: s.student_id, midterm_score: 40 + n, final_score: 20, grade: '' }; }); }
run('หน้าแรก', 'dashboard'); run('หน้าแรก (ซ้ำ)', 'dashboard'); run('รายชื่อนักเรียน', 'studentsList'); run('เปิดคะแนนห้อง', 'gradesLoad', key);
run('บันทึกคะแนนทั้งห้อง', 'gradesSave', Object.assign({ rows: rows() }, key)); run('เปิดคะแนนหลังบันทึก', 'gradesLoad', key);
run('เวลาเรียน', 'attendSave', Object.assign({}, key, { subject_code: '', date: '2025-06-02', marks: {} }));
run('ฉบับร่าง ปพ.6', 'docPreview', { student_id: ids[0].student_id, academic_year: '2567', form: '1' }); run('ทะเบียนเอกสาร', 'docList');
