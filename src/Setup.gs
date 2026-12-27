/**
 * Setup.gs — ติดตั้งระบบ (รันจาก Apps Script Editor เท่านั้น)
 */

/** ป้องกันไม่ให้ผู้เข้าเว็บเรียกฟังก์ชันติดตั้งผ่านเบราว์เซอร์ */
function assertOwner_() {
  var active = Session.getActiveUser().getEmail();
  var owner = Session.getEffectiveUser().getEmail();
  if (!active || active !== owner) throw new Error('ฟังก์ชันนี้ใช้ได้เฉพาะเจ้าของระบบ');
}

/** ขั้นที่ 1: สร้างฐานข้อมูล โฟลเดอร์เอกสาร และบัญชี admin (รันซ้ำได้ ไม่ลบข้อมูลเดิม) */
function setup() {
  assertOwner_();
  var props = PropertiesService.getScriptProperties();
  var ss, id = props.getProperty('DB_ID');
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create(DB_NAME);
    ss.rename(DB_NAME);
    props.setProperty('DB_ID', ss.getId());
  }
  DB_CACHE_ = ss;
  ss.setSpreadsheetTimeZone('Asia/Bangkok');

  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var head = SCHEMA[name];
    if (sh.getLastRow() === 0) {
      // กำหนดเป็นข้อความทั้งหมด เพื่อรักษาเลข 0 นำหน้าของรหัสและเลขประชาชน
      sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat('@');
      sh.getRange(1, 1, 1, head.length).setValues([head])
        .setFontWeight('bold').setBackground('#0f4c5c').setFontColor('#ffffff');
      sh.setFrozenRows(1);
    } else {
      // อัปเกรดจากรุ่นเก่า: เติมคอลัมน์ใหม่ต่อท้าย ไม่แตะข้อมูลเดิม
      var now = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
      head.filter(function (h) { return now.indexOf(h) < 0; }).forEach(function (h, i) {
        if (sh.getMaxColumns() < now.length + i + 1) sh.insertColumnsAfter(sh.getMaxColumns(), 1);
        sh.getRange(1, now.length + i + 1).setValues([[h]]);
      });
    }
  });
  ['Sheet1', 'ชีต1', 'แผ่น1'].forEach(function (n) {
    var blank = ss.getSheetByName(n);
    if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  });

  var have = {};
  readTable_('settings').forEach(function (r) {
    have[r.key] = true;
    // รุ่นก่อนใช้ชื่อ ปพ.5: เปลี่ยนให้เฉพาะเมื่อยังเป็นค่าตั้งต้นเดิม ชื่อที่โรงเรียนแก้เองจะไม่ถูกแตะ
    if (r.key === 'document_title' && r.value === 'ระเบียนแสดงผลการเรียน (ปพ.5)') {
      r.value = DEFAULT_SETTINGS.filter(function (d) { return d[0] === 'document_title'; })[0][1];
      updateRow_('settings', r._row, r);
    }
  });
  appendRows_('settings', DEFAULT_SETTINGS.filter(function (d) { return !have[d[0]]; })
    .map(function (d) { return { key: d[0], value: d[1], description: d[2] }; }));

  if (!props.getProperty('FOLDER_ID')) {
    props.setProperty('FOLDER_ID', DriveApp.createFolder(DOC_FOLDER_NAME).getId());
  }
  if (!readTable_('users').length) {
    var pw = randomPassword_();
    appendRows_('users', [{ username: 'admin', password_hash: hashPassword_(pw), role: ROLES.ADMIN,
      fullname: 'ผู้ดูแลระบบ', position: 'ผู้ดูแลระบบ' }]);
    console.log('บัญชีเริ่มต้น  ชื่อผู้ใช้: admin  รหัสผ่าน: ' + pw + '  (เปลี่ยนทันทีหลังเข้าสู่ระบบ)');
  }
  clearDataCache_();
  console.log('ติดตั้งเรียบร้อย ฐานข้อมูล: ' + ss.getUrl());
}

/** ลืมรหัสผ่าน admin: รันฟังก์ชันนี้จาก Editor แล้วดูรหัสใหม่ใน Execution log */
function resetAdminPassword() {
  assertOwner_();
  var pw = randomPassword_();
  var u = readTable_('users').filter(function (r) { return r.username === 'admin'; })[0];
  if (u) { u.password_hash = hashPassword_(pw); u.role = ROLES.ADMIN; updateRow_('users', u._row, u); }
  else appendRows_('users', [{ username: 'admin', password_hash: hashPassword_(pw), role: ROLES.ADMIN, fullname: 'ผู้ดูแลระบบ', position: '' }]);
  console.log('รหัสผ่านใหม่ของ admin: ' + pw);
}

/** ใส่ข้อมูลสมมติเพื่อทดลองใช้ (ทำงานเฉพาะเมื่อยังไม่มีนักเรียน) */
function seedDemo() {
  assertOwner_();
  if (readTable_('students').length) throw new Error('มีข้อมูลนักเรียนอยู่แล้ว จึงไม่ใส่ข้อมูลตัวอย่าง');
  if (!readTable_('school_config').length) {
    appendRows_('school_config', [{ school_name: 'โรงเรียนตัวอย่างวิทยา', school_code: '00000000',
      school_address: '99 หมู่ 9 ตำบลตัวอย่าง อำเภอตัวอย่าง', director_name: 'นายสมมติ บริหารดี',
      registrar_name: 'นางสาวสมมติ ทะเบียนครบ', academic_office_no: '04999', province: 'จังหวัดตัวอย่าง' }]);
  }
  var names = [['เด็กชาย', 'ทดลอง', 'เรียนดี', 'ชาย'], ['เด็กหญิง', 'ตัวอย่าง', 'กตัญญู', 'หญิง'], ['เด็กหญิง', 'สมมติ', 'น้ำใจงาม', 'หญิง']];
  appendRows_('students', names.map(function (n, i) {
    var base = '00000000000' + (i + 1); // ขึ้นต้นด้วย 0 จึงไม่ตรงกับเลขประชาชนของบุคคลจริง
    return { student_id: '0100' + (i + 1), national_id: base + thaiIdCheckDigit_(base), prefix: n[0], first_name: n[1],
      last_name: n[2], gender: n[3], birthdate: '2011-0' + (i + 4) + '-15', class_level: 'ม.2', room: '1', status: STUDENT_STATUS[0] };
  }));
  var base = [['ท', 'ภาษาไทย', '1.5'], ['ค', 'คณิตศาสตร์', '1.5'], ['ว', 'วิทยาศาสตร์และเทคโนโลยี', '1.5'],
    ['ส', 'สังคมศึกษา ศาสนา และวัฒนธรรม', '1.5'], ['พ', 'สุขศึกษาและพลศึกษา', '1.0'], ['ศ', 'ศิลปะ', '1.0'],
    ['ง', 'การงานอาชีพ', '0.5'], ['อ', 'ภาษาอังกฤษ', '1.5']];
  var subjects = [], grades = [];
  [['ม.1', '2567', '21'], ['ม.2', '2568', '22']].forEach(function (lv, li) {
    ['1', '2'].forEach(function (sem) {
      base.forEach(function (b, bi) {
        var code = b[0] + lv[2] + '10' + sem;
        subjects.push({ subject_code: code, subject_name: b[1] + ' ' + (li * 2 + (+sem)), credit: b[2],
          class_level: lv[0], semester: sem, academic_year: lv[1] });
        names.forEach(function (n, si) {
          var mid = 24 + ((bi * 7 + si * 5 + li * 3 + (+sem)) % 23), fin = 26 + ((bi * 5 + si * 3 + (+sem) * 4) % 22);
          grades.push({ student_id: '0100' + (si + 1), subject_code: code, midterm_score: mid, final_score: fin,
            total_score: mid + fin, grade: scoreToGrade_(mid + fin), credit: b[2], semester: sem, academic_year: lv[1] });
        });
      });
    });
  });
  appendRows_('subjects', subjects);
  appendRows_('grades', grades);
  appendRows_('evaluations', names.map(function (n, i) {
    return { student_id: '0100' + (i + 1), semester: '1', academic_year: '2568', guidance: 'ผ่าน', scout: 'ผ่าน', club_name: 'คอมพิวเตอร์',
      club: 'ผ่าน', social: 'ผ่าน', character: 'ดีเยี่ยม', reading: 'ดี', competency: 'ดี' };
  }));
  recalcGpa_(null);
  console.log('ใส่ข้อมูลตัวอย่างแล้ว');
}
