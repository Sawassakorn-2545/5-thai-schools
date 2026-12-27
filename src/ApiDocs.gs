/**
 * ApiDocs.gs — สร้างข้อมูลเอกสาร ออกเลขที่ เก็บไฟล์ PDF และนับการพิมพ์
 *
 * ลำดับการออกเอกสาร: docIssue (จองเลข+เก็บสำเนาข้อมูล) → docRender (ส่งข้อมูล+ลายมือชื่อให้เบราว์เซอร์สร้าง PDF)
 * → docSavePdf (เก็บ PDF ต้นฉบับใน Drive) → docPrint (ส่ง PDF ต้นฉบับและนับครั้งที่พิมพ์)
 * การพิมพ์ซ้ำใช้ไฟล์ต้นฉบับเดิมเสมอ แม้ผลการเรียนถูกแก้ภายหลัง
 */
/** form: 'ALL' = สะสมทุกภาคเรียนในระดับชั้น, '1' หรือ '2' = รายภาคเรียนของปีที่เลือก */
function buildDocument_(student, uptoYear, form) {
  var st = getSettings_(), school = getSchool_(), idx = subjectIndex_(readTable_('subjects'));
  var group = levelGroup_(student.class_level), notReady = 0;
  var rows = readTable_('grades').filter(function (g) {
    if (g.student_id !== student.student_id || g.academic_year > uptoYear) return false;
    if (form !== 'ALL' && termKey_(g) > uptoYear + '-' + form) return false;
    if (groupOfGrade_(g, idx, student) !== group) return false;
    if (!g.grade) { if (form === 'ALL' || termKey_(g) === uptoYear + '-' + form) notReady++; return false; }
    return true;
  });
  var years = {};
  rows.forEach(function (g) {
    var s = idx[g.subject_code + '|' + termKey_(g)] || {};
    var y = years[g.academic_year] = years[g.academic_year] || { year: g.academic_year, class_level: s.class_level || '', terms: { '1': [], '2': [] } };
    if (!y.class_level) y.class_level = s.class_level || '';
    (y.terms[g.semester] = y.terms[g.semester] || []).push({ code: g.subject_code, name: s.subject_name || g.subject_code,
      credit: Number(g.credit) || 0, grade: g.grade, score: g.total_score, order: s._order === undefined ? 99999 : s._order });
  });
  var yearList = Object.keys(years).sort().map(function (k) {
    var y = years[k];
    y.terms = ['1', '2'].map(function (sem) {
      var list = y.terms[sem].sort(function (a, b) { return a.order - b.order; });
      list.forEach(function (r) { delete r.order; });
      var t = summarize_(list, st);
      return { semester: sem, rows: list, registered: t.registered, earned: t.earned, gpa: t.gpa };
    });
    return y;
  });
  var all = summarize_(latestOnly_(rows, group), st);
  var teacher = homeroomTeachers_(student.class_level, student.room)[0] || '';
  var term = null, termClass = '';
  if (form !== 'ALL') {
    var ty = yearList.filter(function (y) { return y.year === uptoYear; })[0];
    termClass = ty ? ty.class_level : '';
    term = termReport_(student, uptoYear, form, ty ? ty.terms[Number(form) - 1].rows : [], st, termClass);
    yearList = [];
  }
  yearList.forEach(function (y) { y.terms.forEach(function (t) { t.rows.forEach(function (r) { delete r.score; }); }); });
  return {
    form: form, term: term, has_grades: term ? term.rows.length > 0 : yearList.length > 0,
    title: st.document_title, watermark: st.watermark_text, group: group, academic_year: uptoYear,
    school: { name: school.school_name, code: school.school_code, address: school.school_address, affiliation: st.affiliation, province: school.province, logo_url: school.logo_url },
    student: { id: student.student_id, national_id: student.national_id, name: fullName_(student), gender: student.gender,
      birthdate: normalizeDate_(student.birthdate), class_level: termClass || student.class_level,
      room: !termClass || termClass === student.class_level ? student.room : '', status: student.status },
    years: yearList,
    summary: { registered: all.registered, earned: all.earned, gpax: all.gpa, policy: st.incomplete_policy,
      incomplete: rows.filter(function (g) { return form !== 'ALL' && termKey_(g) !== uptoYear + '-' + form ? false : g.grade === 'ร' || g.grade === 'มส'; }).length },
    not_ready: notReady,
    sign: { teacher: teacher, registrar: school.registrar_name, director: school.director_name, academic_head: st.academic_head_name,
      registrar_url: school.registrar_signature_url, director_url: school.director_signature_url }
  };
}

function docYear_(args) {
  var y = String(args.academic_year || getSettings_().current_academic_year);
  if (!/^25\d{2}$/.test(y)) throw userError_('ปีการศึกษาไม่ถูกต้อง');
  return y;
}

function docForm_(args) { return oneOf_(String(args.form || 'ALL'), ['ALL', '1', '2'], 'แบบเอกสาร'); }
function formLabel_(form) { return form === '1' || form === '2' ? 'ภาคเรียนที่ ' + form : 'สะสม'; }

/** ข้อมูลฉบับร่าง: ไม่มีเลขที่และไม่มีลายมือชื่อ */
function apiDocPreview_(args, ctx) {
  var s = requireStudent_(ctx, args.student_id), year = docYear_(args), form = docForm_(args), doc = buildDocument_(s, year, form), forms = {};
  readTable_('document_files').forEach(function (f) { forms[f.document_no] = f.doc_form || formLabel_('ALL'); });
  if (ctx.user.role === ROLES.VIEWER) { doc.student.national_id = maskId_(doc.student.national_id); doc.student.birthdate = ''; }
  delete doc.sign.registrar_url; delete doc.sign.director_url;
  doc.logo = safeLogo_(doc.school.logo_url);
  doc.existing = readTable_('pp5_document').filter(function (d) {
    return d.student_id === s.student_id && d.academic_year === year && forms[d.document_no] === formLabel_(form);
  }).map(function (d) { return d.document_no; });
  return doc;
}

/** ฉบับร่างไม่ควรเปิดไม่ได้เพียงเพราะตราโรงเรียนมีปัญหา */
function safeLogo_(url) { try { return driveImage_(url, 'ตราโรงเรียน'); } catch (e) { return ''; } }

function requireIssuer_(ctx) {
  if (ctx.user.role === ROLES.TEACHER && getSettings_().teacher_can_issue !== '1') {
    throw userError_('โรงเรียนกำหนดให้ผู้ดูแลระบบเป็นผู้ออกเอกสารเท่านั้น');
  }
}

/** เลขรันถัดไปของปีการศึกษา (เรียกภายใต้ล็อกเท่านั้น) */
function nextDocumentNo_(officeNo, year) {
  var max = 0;
  [readTable_('pp5_document'), readTable_('document_files')].forEach(function (rows) {
    rows.forEach(function (d) {
      var m = /\/(\d{4})-(\d+)$/.exec(d.document_no);
      if (m && m[1] === year) max = Math.max(max, Number(m[2]));
    });
  });
  var n = String(max + 1);
  while (n.length < 4) n = '0' + n;
  return 'ที่ ศธ ' + officeNo + '/' + year + '-' + n;
}

function apiDocIssue_(args, ctx) {
  requireIssuer_(ctx);
  var s = requireStudent_(ctx, args.student_id), year = docYear_(args), school = getSchool_();
  required_(school, { school_name: 'ชื่อสถานศึกษาในหน้าตั้งค่า', academic_office_no: 'รหัสหน่วยงานในหน้าตั้งค่า',
    director_name: 'ชื่อผู้อำนวยการในหน้าตั้งค่า', registrar_name: 'ชื่อนายทะเบียนในหน้าตั้งค่า' });
  var form = docForm_(args), doc = buildDocument_(s, year, form);
  if (!doc.has_grades) throw userError_('นักเรียนคนนี้ยังไม่มีผลการเรียนในช่วงที่เลือก จึงออกเอกสารไม่ได้');
  doc.document_no = nextDocumentNo_(school.academic_office_no, year);
  doc.issue_date = todayText_();
  doc.remark = text_(args.remark, 500);
  var json = JSON.stringify(doc);
  if (json.length > 49000) throw userError_('ข้อมูลผลการเรียนยาวเกินกว่าที่จะเก็บในหนึ่งเอกสาร');
  appendRows_('document_files', [{ document_no: doc.document_no, snapshot_json: json, pdf_file_id: '', pdf_sha256: '',
    created_by: ctx.user.username, created_at: nowText_(), doc_form: formLabel_(form) }]);
  appendRows_('pp5_document', [{ document_no: doc.document_no, student_id: s.student_id, academic_year: year,
    issue_date: doc.issue_date, remark: doc.remark, print_count: 0 }]);
  audit_(ctx.user, 'ออกเอกสาร', doc.document_no, 'นักเรียน ' + s.student_id + ' ' + formLabel_(form));
  return { document_no: doc.document_no };
}

/** หาเอกสารพร้อมตรวจสิทธิ์จากห้องของนักเรียน */
function requireDocument_(ctx, no) {
  requireIssuer_(ctx);
  var d = readTable_('pp5_document').filter(function (r) { return r.document_no === String(no || ''); })[0];
  var f = readTable_('document_files').filter(function (r) { return r.document_no === String(no || ''); })[0];
  if (!d || !f) throw userError_('ไม่พบเอกสารเลขที่ ' + no);
  requireStudent_(ctx, d.student_id);
  f.snapshot_json = readCell_('document_files', f._row, 'snapshot_json');
  return { doc: d, file: f };
}

function apiDocRender_(args, ctx) {
  var x = requireDocument_(ctx, args.document_no);
  if (x.file.pdf_file_id) throw userError_('เอกสารนี้มีไฟล์ PDF ต้นฉบับแล้ว');
  var doc = JSON.parse(x.file.snapshot_json);
  doc.logo = driveImage_(doc.school.logo_url, 'ตราโรงเรียน');
  doc.sign.registrar_image = driveImage_(doc.sign.registrar_url, 'ลายมือชื่อนายทะเบียน');
  doc.sign.director_image = driveImage_(doc.sign.director_url, 'ลายมือชื่อผู้อำนวยการ');
  return doc;
}

function apiDocSavePdf_(args, ctx) {
  var x = requireDocument_(ctx, args.document_no);
  if (x.file.pdf_file_id) throw userError_('เอกสารนี้มีไฟล์ PDF ต้นฉบับแล้ว');
  var b64 = String(args.pdf || '');
  if (b64.indexOf('JVBERi') !== 0 || b64.length > 10000000) throw userError_('ไฟล์ PDF ไม่ถูกต้อง');
  var bytes = Utilities.base64Decode(b64);
  var name = pdfName_(x.doc);
  var folder = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'));
  var file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', name));
  x.file.pdf_file_id = file.getId();
  x.file.pdf_sha256 = sha256Hex_(bytes);
  updateRow_('document_files', x.file._row, x.file);
  audit_(ctx.user, 'บันทึกไฟล์เอกสาร PDF', x.doc.document_no, 'SHA-256 ' + x.file.pdf_sha256);
  return true;
}

/** ชื่อไฟล์อักษรอังกฤษล้วน เช่น PP5_04999_2568-0001_01002.pdf */
function pdfName_(d) { return 'PP6_' + d.document_no.replace(/[^\d./-]/g, '').replace(/\//g, '_') + '_' + d.student_id + '.pdf'; }

function sha256Hex_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function (b) {
    return ('0' + (b & 255).toString(16)).slice(-2);
  }).join('');
}

/** ส่งไฟล์ต้นฉบับให้พิมพ์/ดาวน์โหลด พร้อมตรวจว่าไฟล์ไม่ถูกแก้ และนับจำนวนครั้ง */
function apiDocPrint_(args, ctx) {
  var x = requireDocument_(ctx, args.document_no), bytes;
  if (!x.file.pdf_file_id) throw userError_('เอกสารนี้ยังไม่มีไฟล์ PDF กรุณากด "สร้าง PDF" ก่อน');
  try { bytes = DriveApp.getFileById(x.file.pdf_file_id).getBlob().getBytes(); }
  catch (e) { throw userError_('เปิดไฟล์ต้นฉบับใน Google Drive ไม่ได้ ไฟล์อาจถูกลบ'); }
  if (sha256Hex_(bytes) !== x.file.pdf_sha256) throw userError_('ไฟล์ PDF ไม่ตรงกับต้นฉบับที่บันทึกไว้ ระบบจึงไม่ให้พิมพ์');
  x.doc.print_count = Number(x.doc.print_count || 0) + 1;
  updateRow_('pp5_document', x.doc._row, x.doc);
  var isPrint = args.mode === 'print';
  audit_(ctx.user, isPrint ? 'พิมพ์เอกสาร' : 'ดาวน์โหลดเอกสาร', x.doc.document_no, 'ครั้งที่ ' + x.doc.print_count);
  return { pdf: Utilities.base64Encode(bytes), print_count: x.doc.print_count,
    filename: pdfName_(x.doc) };
}

function apiDocList_(args, ctx) {
  var scope = scopeOf_(ctx.user), students = {}, files = {};
  readTable_('students').forEach(function (s) { if (inScope_(scope, s)) students[s.student_id] = s; });
  readTable_('document_files').forEach(function (f) { files[f.document_no] = f; });
  return readTable_('pp5_document').filter(function (d) { return students[d.student_id]; }).map(function (d) {
    var s = students[d.student_id], f = files[d.document_no] || {};
    return { document_no: d.document_no, student_id: d.student_id, name: fullName_(s), room: s.class_level + '/' + s.room,
      academic_year: d.academic_year, form: f.doc_form || formLabel_('ALL'), issue_date: normalizeDate_(d.issue_date), remark: d.remark,
      print_count: Number(d.print_count || 0), has_pdf: !!f.pdf_file_id, created_by: f.created_by || '' };
  }).reverse();
}
