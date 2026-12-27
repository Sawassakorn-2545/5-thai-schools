/**
 * ApiMaster.gs — หน้าแรก นักเรียน รายวิชา ผู้ใช้ ตั้งค่า และประวัติการใช้งาน
 */
function text_(v, max) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }

function required_(obj, fields) {
  Object.keys(fields).forEach(function (f) { if (!obj[f]) throw userError_('กรุณากรอก' + fields[f]); });
}

function oneOf_(v, list, label) { if (list.indexOf(v) < 0) throw userError_(label + 'ไม่ถูกต้อง'); return v; }

function checkTerm_(o) {
  oneOf_(o.semester, ['1', '2'], 'ภาคเรียน');
  if (!/^25\d{2}$/.test(o.academic_year)) throw userError_('ปีการศึกษาต้องเป็น พ.ศ. 4 หลัก เช่น 2568');
}

function thaiIdCheckDigit_(first12) {
  var sum = 0;
  for (var i = 0; i < 12; i++) sum += Number(first12.charAt(i)) * (13 - i);
  return String((11 - sum % 11) % 10);
}

/** เลขประชาชน 13 หลัก หรือรหัส G ของนักเรียนที่ไม่มีเลขประชาชน */
function validNationalId_(id) {
  if (/^G\d{12}$/.test(id)) return true;
  return /^\d{13}$/.test(id) && thaiIdCheckDigit_(id.slice(0, 12)) === id.charAt(12);
}

function fullName_(s) { return s.prefix + s.first_name + ' ' + s.last_name; }

// ---------------- หน้าแรก ----------------
function apiDashboard_(args, ctx) {
  var scope = scopeOf_(ctx.user), year = getSettings_().current_academic_year, ids = {};
  var students = readTable_('students').filter(function (s) { return inScope_(scope, s); });
  students.forEach(function (s) { ids[s.student_id] = s; });
  var pending = readTable_('grades').filter(function (g) {
    return ids[g.student_id] && (g.grade === 'ร' || g.grade === 'มส' || g.grade === '0');
  });
  var docs = readTable_('pp5_document').filter(function (d) { return ids[d.student_id] && d.academic_year === year; });
  return {
    year: year,
    students: students.filter(function (s) { return s.status === STUDENT_STATUS[0]; }).length,
    subjects: readTable_('subjects').filter(function (s) { return s.academic_year === year; }).length,
    documents: docs.length,
    pending_count: pending.length,
    pending: pending.slice(0, 50).map(function (g) {
      return { student_id: g.student_id, name: fullName_(ids[g.student_id]),
        room: ids[g.student_id].class_level + '/' + ids[g.student_id].room,
        subject_code: g.subject_code, term: g.semester + '/' + g.academic_year, grade: g.grade };
    })
  };
}

// ---------------- นักเรียน ----------------
function apiStudentsList_(args, ctx) {
  var scope = scopeOf_(ctx.user), viewer = ctx.user.role === ROLES.VIEWER;
  return readTable_('students').filter(function (s) { return inScope_(scope, s); }).map(function (s) {
    var o = {};
    SCHEMA.students.forEach(function (f) { o[f] = s[f]; });
    o.birthdate = normalizeDate_(o.birthdate) || o.birthdate;
    if (viewer) { o.national_id = maskId_(o.national_id); o.birthdate = ''; }
    return o;
  });
}

/** ตรวจและจัดรูปแบบข้อมูลนักเรียน (ใช้ร่วมกับการนำเข้า) */
function cleanStudent_(args) {
  var s = {};
  SCHEMA.students.forEach(function (f) { s[f] = text_(args[f], 100); });
  s.national_id = s.national_id.replace(/[\s-]/g, '').toUpperCase();
  required_(s, { student_id: 'รหัสนักเรียน', prefix: 'คำนำหน้า', first_name: 'ชื่อ', last_name: 'นามสกุล', room: 'ห้อง' });
  if (!/^[\w-]{1,20}$/.test(s.student_id)) throw userError_('รหัสนักเรียนใช้ได้เฉพาะตัวเลข ตัวอักษรอังกฤษ และขีด');
  if (!validNationalId_(s.national_id)) throw userError_('เลขประจำตัวประชาชนไม่ถูกต้อง (13 หลัก หรือรหัส G ตามด้วย 12 หลัก)');
  oneOf_(s.gender, ['ชาย', 'หญิง'], 'เพศ');
  oneOf_(s.class_level, CLASS_LEVELS, 'ชั้น');
  oneOf_(s.status, STUDENT_STATUS, 'สถานะ');
  s.birthdate = normalizeDate_(s.birthdate);
  if (!s.birthdate || s.birthdate > todayText_()) throw userError_('วันเกิดไม่ถูกต้อง');
  return s;
}

function apiStudentSave_(args, ctx) {
  var s = cleanStudent_(args);
  var scope = scopeOf_(ctx.user);
  if (!inScope_(scope, s)) throw userError_('คุณบันทึกได้เฉพาะนักเรียนในห้องที่รับผิดชอบ');
  var all = readTable_('students');
  var old = all.filter(function (r) { return r.student_id === s.student_id; })[0];
  var dup = all.filter(function (r) { return r.national_id === s.national_id && r.student_id !== s.student_id; })[0];
  if (dup) throw userError_('เลขประจำตัวประชาชนนี้มีอยู่แล้ว');
  if (args._new) {
    if (old) throw userError_('รหัสนักเรียน ' + s.student_id + ' มีอยู่แล้ว');
    appendRows_('students', [s]);
  } else {
    if (!old) throw userError_('ไม่พบนักเรียนที่ต้องการแก้ไข');
    if (!inScope_(scope, old)) throw userError_('นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ');
    Object.keys(s).forEach(function (f) { old[f] = s[f]; });
    updateRow_('students', old._row, old);
  }
  audit_(ctx.user, args._new ? 'เพิ่มนักเรียน' : 'แก้ไขนักเรียน', s.student_id, s.class_level + '/' + s.room);
  return true;
}

function apiStudentDelete_(args, ctx) {
  var s = requireStudent_(ctx, args.student_id);
  var used = readTable_('grades').some(function (g) { return g.student_id === s.student_id; }) ||
    readTable_('pp5_document').some(function (d) { return d.student_id === s.student_id; });
  used = used || ['subject_scores', 'evaluations'].some(function (t) { return readTable_(t).some(function (r) { return r.student_id === s.student_id; }); });
  if (used) throw userError_('นักเรียนคนนี้มีผลการเรียนหรือเอกสารแล้ว จึงลบไม่ได้ ให้เปลี่ยนสถานะแทน');
  deleteRow_('students', s._row);
  audit_(ctx.user, 'ลบนักเรียน', s.student_id, fullName_(s));
  return true;
}

// ---------------- รายวิชา ----------------
function subjectKey_(s) { return s.subject_code + '|' + s.semester + '|' + s.academic_year; }

/** teach = {ห้อง: {names, access}} เฉพาะห้องที่กำหนดครูผู้สอนแล้ว */
function apiSubjectsList_(args, ctx) {
  var idx = teachIndex_(), homes = homeroomKeys_(ctx.user), names = {};
  readTable_('users').forEach(function (u) { names[u.username] = u.fullname; });
  return readTable_('subjects').map(function (s) {
    var rooms = idx[subjectKey_(s)] || {};
    delete s._row;
    s.teach = {};
    Object.keys(rooms).forEach(function (r) {
      s.teach[r] = { names: rooms[r].map(function (u) { return names[u] || u; }), access: accessOf_(ctx.user, rooms[r], r, homes), mine: rooms[r].indexOf(ctx.user.username) >= 0 };
    });
    return s;
  });
}

/** ตรวจและจัดรูปแบบรายวิชา (ใช้ร่วมกับการนำเข้า) */
function cleanSubject_(args) {
  var s = {};
  SCHEMA.subjects.forEach(function (f) { s[f] = text_(args[f], 150); });
  required_(s, { subject_code: 'รหัสวิชา', subject_name: 'ชื่อวิชา', credit: 'หน่วยกิต' });
  s.subject_code = s.subject_code.replace(/\s/g, '');
  checkTerm_(s);
  oneOf_(s.class_level, CLASS_LEVELS, 'ชั้น');
  var c = Number(s.credit);
  if (!(c > 0 && c <= 20)) throw userError_('หน่วยกิตต้องเป็นตัวเลขมากกว่า 0');
  s.credit = String(c);
  return s;
}

function apiSubjectSave_(args, ctx) {
  var s = cleanSubject_(args), c = Number(s.credit);
  var old = readTable_('subjects').filter(function (r) { return subjectKey_(r) === subjectKey_(s); })[0];
  if (args._new) {
    if (old) throw userError_('มีวิชา ' + s.subject_code + ' ในภาคเรียนที่ ' + s.semester + '/' + s.academic_year + ' แล้ว');
    appendRows_('subjects', [s]);
  } else {
    if (!old) throw userError_('ไม่พบรายวิชาที่ต้องการแก้ไข');
    var grades = readTable_('grades').filter(function (g) { return subjectKey_(g) === subjectKey_(s); });
    if (grades.length && (Number(old.credit) !== c || old.class_level !== s.class_level)) {
      throw userError_('วิชานี้มีผลการเรียนแล้ว จึงเปลี่ยนหน่วยกิตหรือชั้นไม่ได้');
    }
    Object.keys(s).forEach(function (f) { old[f] = s[f]; });
    updateRow_('subjects', old._row, old);
  }
  audit_(ctx.user, args._new ? 'เพิ่มรายวิชา' : 'แก้ไขรายวิชา', s.subject_code, s.semester + '/' + s.academic_year);
  return true;
}

function apiSubjectDelete_(args, ctx) {
  var key = subjectKey_(args);
  var s = readTable_('subjects').filter(function (r) { return subjectKey_(r) === key; })[0];
  if (!s) throw userError_('ไม่พบรายวิชา');
  if (['grades', 'subject_scores', 'attendance'].some(function (t) { return readTable_(t).some(function (g) { return subjectKey_(g) === key; }); })) {
    throw userError_('วิชานี้มีคะแนนหรือเวลาเรียนแล้ว จึงลบไม่ได้');
  }
  ['subject_plan', 'class_schedule', 'subject_teachers'].forEach(function (t) {
    readTable_(t).filter(function (p) { return subjectKey_(p) === key; }).sort(function (a, b) { return b._row - a._row; }).forEach(function (p) { deleteRow_(t, p._row); });
  });
  deleteRow_('subjects', s._row);
  audit_(ctx.user, 'ลบรายวิชา', s.subject_code, s.semester + '/' + s.academic_year);
  return true;
}

// ---------------- ตั้งค่า ----------------
function apiConfigGet_() {
  var school = getSchool_(), out = {};
  SCHEMA.school_config.forEach(function (f) { out[f] = school[f] || ''; });
  return { school: out, settings: getSettings_() };
}

function apiConfigSave_(args, ctx) {
  var school = getSchool_(), inS = args.school || {}, inT = args.settings || {};
  SCHEMA.school_config.forEach(function (f) { school[f] = text_(inS[f], 500); });
  required_(school, { school_name: 'ชื่อสถานศึกษา', academic_office_no: 'รหัสหน่วยงานในเลขที่เอกสาร' });
  if (!/^\d{4,6}(\.\d+)?$/.test(school.academic_office_no)) throw userError_('รหัสหน่วยงานต้องเป็นตัวเลข เช่น 04999');
  // ลองเปิดรูปทันที จะได้รู้ว่าลิงก์ใช้ไม่ได้ก่อนวันออกเอกสารจริง
  driveImage_(school.logo_url, 'ตราโรงเรียน');
  driveImage_(school.director_signature_url, 'ลายมือชื่อผู้อำนวยการ');
  driveImage_(school.registrar_signature_url, 'ลายมือชื่อนายทะเบียน');

  var st = getSettings_(), before = st.gpa_rounding + st.incomplete_policy;
  DEFAULT_SETTINGS.forEach(function (d) { if (inT[d[0]] !== undefined) st[d[0]] = text_(inT[d[0]], 200); });
  if (!/^25\d{2}$/.test(st.current_academic_year)) throw userError_('ปีการศึกษาต้องเป็น พ.ศ. 4 หลัก');
  required_(st, { document_title: 'ชื่อเอกสาร', watermark_text: 'ข้อความลายน้ำ' });
  oneOf_(st.gpa_rounding, ['TRUNCATE', 'ROUND'], 'วิธีปัดทศนิยม');
  oneOf_(st.incomplete_policy, ['EXCLUDE', 'ZERO'], 'วิธีคิด ร/มส');
  oneOf_(st.teacher_can_issue, ['0', '1'], 'สิทธิ์ออกเอกสารของครู');

  if (school._row) updateRow_('school_config', school._row, school); else appendRows_('school_config', [school]);
  replaceTable_('settings', DEFAULT_SETTINGS.map(function (d) { return { key: d[0], value: st[d[0]], description: d[2] }; }));
  if (before !== st.gpa_rounding + st.incomplete_policy) recalcGpa_(null);
  audit_(ctx.user, 'แก้ไขการตั้งค่า', '', 'ปัดทศนิยม=' + st.gpa_rounding + ', ร/มส=' + st.incomplete_policy);
  return { meta: meta_() };
}

// ---------------- ผู้ใช้ ----------------
function apiUsersList_() {
  var scope = readTable_('user_scope');
  return readTable_('users').map(function (u) {
    var mine = scope.filter(function (r) { return r.username === u.username; });
    return { username: u.username, role: u.role, fullname: u.fullname, position: u.position,
      rooms: mine.map(function (r) { return r.class_level + '/' + r.room; }).join(', '),
      homeroom: mine.filter(function (r) { return r.is_homeroom === '1' || r.is_homeroom === '2'; }).map(function (r) { return r.class_level + '/' + r.room; }).join(', ') };
  });
}

/** แปลง "ม.1/1, ม.1/2" เป็นรายการห้อง */
function parseRooms_(txt) {
  var seen = {};
  return String(txt || '').split(',').map(function (p) { return p.replace(/\s/g, ''); }).filter(function (p) { return p; }).map(function (p) {
    var m = /^((?:ป|ม)\.\d)\/(.{1,10})$/.exec(p);
    if (!m || CLASS_LEVELS.indexOf(m[1]) < 0) throw userError_('รูปแบบห้องไม่ถูกต้อง: ' + p + ' (ตัวอย่าง ม.1/1, ม.1/2)');
    return { class_level: m[1], room: m[2], key: p };
  }).filter(function (r) { if (seen[r.key]) return false; seen[r.key] = true; return true; });
}

function apiUserSave_(args, ctx) {
  var username = text_(args.username, 50).toLowerCase();
  if (!/^[a-z0-9._-]{3,50}$/.test(username)) throw userError_('ชื่อผู้ใช้ต้องเป็นอังกฤษหรือตัวเลข 3 ตัวขึ้นไป');
  var role = oneOf_(args.role, [ROLES.ADMIN, ROLES.TEACHER, ROLES.VIEWER], 'บทบาท');
  var fullname = text_(args.fullname, 100);
  if (!fullname) throw userError_('กรุณากรอกชื่อ-สกุล');
  var rooms = role === ROLES.TEACHER ? parseRooms_(args.rooms) : [];
  var home = role === ROLES.TEACHER ? parseRooms_(args.homeroom) : [];
  home.forEach(function (h) { if (!rooms.some(function (r) { return r.key === h.key; })) rooms.push(h); });

  checkHomerooms_(username, home);
  var users = readTable_('users');
  var old = users.filter(function (u) { return u.username.toLowerCase() === username; })[0];
  if (args._new && old) throw userError_('มีชื่อผู้ใช้นี้แล้ว');
  if (!args._new && !old) throw userError_('ไม่พบผู้ใช้');
  if (old && old.role === ROLES.ADMIN && role !== ROLES.ADMIN) requireOtherAdmin_(users, old);
  if (!old || args.password) checkNewPassword_(args.password);
  if (old && role === ROLES.TEACHER) {
    // ถอนห้องที่ยังสอนอยู่ไม่ได้ มิฉะนั้นครูจะเปิดวิชาที่ได้รับมอบหมายไม่ได้
    var year = getSettings_().current_academic_year;
    readTable_('subject_teachers').forEach(function (r) {
      var key = r.class_level + '/' + r.room;
      if (r.username === old.username && r.academic_year >= year && !rooms.some(function (x) { return x.key === key; })) {
        throw userError_('ครูคนนี้ยังสอนวิชา ' + r.subject_code + ' ห้อง ' + key + ' กรุณาเปลี่ยนที่เมนูครูผู้สอนก่อนนำห้องออก');
      }
    });
  } else if (old) removeTeaching_(old.username);
  var u = old || { username: username };
  u.role = role; u.fullname = fullname; u.position = text_(args.position, 100);
  if (args.password) u.password_hash = hashPassword_(String(args.password));
  if (old) updateRow_('users', old._row, u); else appendRows_('users', [u]);

  var allScope = readTable_('user_scope'), scope = allScope.filter(function (r) { return r.username !== u.username; });
  // คงลำดับเดิม (คนที่ 1/2) ถ้าห้องมีคนที่ 1 อยู่แล้วให้เป็นคนที่ 2
  function rank(r) {
    var mine = allScope.filter(function (x) { return x.username === u.username && x.class_level === r.class_level && x.room === r.room && x.is_homeroom !== '0'; })[0];
    if (mine && mine.is_homeroom) return mine.is_homeroom;
    return scope.some(function (x) { return x.is_homeroom === '1' && x.class_level === r.class_level && x.room === r.room; }) ? '2' : '1';
  }
  replaceTable_('user_scope', scope.concat(rooms.map(function (r) {
    return { username: u.username, class_level: r.class_level, room: r.room,
      is_homeroom: home.some(function (h) { return h.key === r.key; }) ? rank(r) : '0' };
  })));
  audit_(ctx.user, old ? 'แก้ไขผู้ใช้' : 'เพิ่มผู้ใช้', u.username, role + (old && args.password ? ' (ตั้งรหัสผ่านใหม่)' : ''));
  return true;
}

// ---------------- ครูประจำชั้น (user_scope.is_homeroom: 1 = คนที่ 1 ผู้ลงนาม, 2 = คนที่ 2) ----------------
function homeroomRows_(level, room) {
  return readTable_('user_scope').filter(function (r) { return r.class_level === level && r.room === String(room) && (r.is_homeroom === '1' || r.is_homeroom === '2'); })
    .sort(function (a, b) { return a.is_homeroom < b.is_homeroom ? -1 : a.is_homeroom > b.is_homeroom ? 1 : a._row - b._row; });
}

/** ชื่อครูประจำชั้นของห้อง คนที่ 1 มาก่อน */
function homeroomTeachers_(level, room) {
  var names = {};
  readTable_('users').forEach(function (u) { names[u.username] = u.fullname; });
  return homeroomRows_(level, room).map(function (r) { return names[r.username]; }).filter(function (n) { return n; });
}

function checkHomerooms_(username, home) {
  home.forEach(function (h) {
    if (homeroomRows_(h.class_level, h.room).filter(function (r) { return r.username !== username; }).length >= 2) throw userError_('ห้อง ' + h.key + ' มีครูประจำชั้นครบ 2 คนแล้ว');
  });
}

function apiHomeroomsLoad_() {
  var rooms = {};
  readTable_('students').forEach(function (s) {
    if (s.status !== STUDENT_STATUS[0]) return;
    var k = s.class_level + '/' + s.room;
    rooms[k] = rooms[k] || { class_level: s.class_level, room: s.room, students: 0, t1: '', t2: '' };
    rooms[k].students++;
  });
  Object.keys(rooms).forEach(function (k) {
    var h = homeroomRows_(rooms[k].class_level, rooms[k].room);
    rooms[k].t1 = h[0] ? h[0].username : ''; rooms[k].t2 = h[1] ? h[1].username : '';
  });
  return {
    rooms: Object.keys(rooms).map(function (k) { return rooms[k]; }).sort(function (a, b) {
      return CLASS_LEVELS.indexOf(a.class_level) - CLASS_LEVELS.indexOf(b.class_level) || Number(a.room) - Number(b.room) || (a.room < b.room ? -1 : 1); }),
    teachers: readTable_('users').filter(function (u) { return u.role === ROLES.TEACHER; }).map(function (u) { return { value: u.username, label: u.fullname }; })
  };
}

/** rows: [{class_level, room, t1, t2}] ครูที่ถูกเปลี่ยนออกยังเห็นห้องเดิมในฐานะผู้สอน */
function apiHomeroomsSave_(args, ctx) {
  var teachers = {}, scope = readTable_('user_scope'), log = [];
  readTable_('users').forEach(function (u) { if (u.role === ROLES.TEACHER) teachers[u.username] = true; });
  if (!(args.rows || []).length) throw userError_('ไม่มีรายการที่เปลี่ยนแปลง');
  args.rows.forEach(function (x) {
    var level = oneOf_(x.class_level, CLASS_LEVELS, 'ชั้น'), room = text_(x.room, 10), t = [String(x.t1 || ''), String(x.t2 || '')];
    if (!room) throw userError_('ห้องไม่ถูกต้อง');
    t.forEach(function (u) { if (u && !teachers[u]) throw userError_('ไม่พบครู ' + u); });
    if (t[0] && t[0] === t[1]) throw userError_('ห้อง ' + level + '/' + room + ' เลือกครูคนเดียวกันสองช่อง');
    if (!t[0] && t[1]) t = [t[1], ''];
    scope.forEach(function (r) { if (r.class_level === level && r.room === room) r.is_homeroom = '0'; });
    t.forEach(function (u, i) {
      if (!u) return;
      var row = scope.filter(function (r) { return r.username === u && r.class_level === level && r.room === room; })[0];
      if (!row) { row = { username: u, class_level: level, room: room }; scope.push(row); }
      row.is_homeroom = String(i + 1);
    });
    log.push(level + '/' + room + ':' + (t.filter(String).join('+') || '-'));
  });
  replaceTable_('user_scope', scope);
  audit_(ctx.user, 'กำหนดครูประจำชั้น', '', log.join(', ').slice(0, 5000));
  return { saved: args.rows.length };
}

function requireOtherAdmin_(users, target) {
  if (!users.some(function (u) { return u.role === ROLES.ADMIN && u.username !== target.username; })) {
    throw userError_('ต้องมีผู้ดูแลระบบอย่างน้อย 1 คน');
  }
}

function apiUserDelete_(args, ctx) {
  var users = readTable_('users');
  var u = users.filter(function (r) { return r.username === args.username; })[0];
  if (!u) throw userError_('ไม่พบผู้ใช้');
  if (u.username === ctx.user.username) throw userError_('ลบบัญชีที่กำลังใช้งานอยู่ไม่ได้');
  if (u.role === ROLES.ADMIN) requireOtherAdmin_(users, u);
  deleteRow_('users', u._row);
  replaceTable_('user_scope', readTable_('user_scope').filter(function (r) { return r.username !== u.username; }));
  removeTeaching_(u.username);
  audit_(ctx.user, 'ลบผู้ใช้', u.username, u.role);
  return true;
}

// ---------------- ประวัติการใช้งาน ----------------
function apiAuditList_(args) {
  var q = text_(args.q, 100).toLowerCase();
  if (!q && !args.docs_only) {
    var tail = readTail_('audit_log', 300);
    return { total: tail.total, rows: tail.rows.reverse() };
  }
  var rows = readTable_('audit_log').filter(function (r) {
    if (args.docs_only && r.action.indexOf('เอกสาร') < 0) return false;
    return !q || (r.username + ' ' + r.action + ' ' + r.target + ' ' + r.detail).toLowerCase().indexOf(q) >= 0;
  });
  return { total: rows.length, rows: rows.slice(-300).reverse() };
}

// ---------------- ครูผู้สอนรายวิชา (subject_teachers: วิชา + ภาคเรียน + ห้อง → ครู 1–2 คน) ----------------
/** ดัชนี {วิชา|ภาค|ปี: {ห้อง: [username คนที่ 1, คนที่ 2]}} */
function teachIndex_() {
  var out = {};
  readTable_('subject_teachers').sort(function (a, b) { return a.seq < b.seq ? -1 : a.seq > b.seq ? 1 : 0; }).forEach(function (r) {
    var s = out[subjectKey_(r)] = out[subjectKey_(r)] || {}, room = r.class_level + '/' + r.room;
    (s[room] = s[room] || []).push(r.username);
  });
  return out;
}

function homeroomKeys_(user) {
  return readTable_('user_scope').filter(function (r) { return r.username === user.username && (r.is_homeroom === '1' || r.is_homeroom === '2'); })
    .map(function (r) { return r.class_level + '/' + r.room; });
}

/**
 * สิทธิ์ต่อวิชาในห้องหนึ่ง (ตรวจห้องที่รับผิดชอบแยกต่างหาก) names = ครูที่กำหนดไว้
 * edit = แก้ได้, read = ดูและพิมพ์ได้, '' = เปิดไม่ได้  ยังไม่กำหนดครู = ครูของห้องแก้ได้ทุกคน
 */
function accessOf_(user, assigned, room, homes) {
  if (user.role === ROLES.VIEWER) return 'read';
  if (user.role !== ROLES.TEACHER || !assigned || !assigned.length || assigned.indexOf(user.username) >= 0) return 'edit';
  return homes.indexOf(room) >= 0 ? 'read' : '';
}

/** ตัวตรวจสิทธิ์ของวิชาเดียว คืนฟังก์ชัน (ห้อง) => 'edit' | 'read' | '' */
function subjectAccess_(user, sub) {
  var rooms = teachIndex_()[subjectKey_(sub)] || {}, homes = homeroomKeys_(user);
  return function (room) { return accessOf_(user, rooms[room], room, homes); };
}

/** หยุดพร้อมข้อความถ้าไม่มีสิทธิ์ need = 'read' หรือ 'edit' */
function requireSubject_(ctx, sub, room, need) {
  var a = subjectAccess_(ctx.user, sub)(room);
  if (!a) throw userError_('วิชา ' + sub.subject_code + ' ห้อง ' + room + ' มีครูผู้สอนคนอื่นรับผิดชอบ');
  if (need === 'edit' && a !== 'edit') throw userError_('วิชา ' + sub.subject_code + ' ห้อง ' + room + ' แก้ได้เฉพาะครูผู้สอน คุณดูและพิมพ์ได้');
}

function subjectTeachers_(sub, room) {
  var names = {};
  readTable_('users').forEach(function (u) { names[u.username] = u.fullname; });
  return ((teachIndex_()[subjectKey_(sub)] || {})[room] || []).map(function (u) { return names[u]; }).filter(function (n) { return n; });
}

function apiTeachLoad_(args) {
  var k = { semester: String(args.semester || ''), academic_year: String(args.academic_year || '') }, rooms = {};
  checkTerm_(k);
  readTable_('students').forEach(function (s) { if (s.status === STUDENT_STATUS[0]) rooms[s.class_level + '/' + s.room] = { class_level: s.class_level, room: s.room }; });
  return {
    rooms: Object.keys(rooms).map(function (r) { return rooms[r]; }).sort(function (a, b) {
      return CLASS_LEVELS.indexOf(a.class_level) - CLASS_LEVELS.indexOf(b.class_level) || Number(a.room) - Number(b.room) || (a.room < b.room ? -1 : 1); }),
    teachers: readTable_('users').filter(function (u) { return u.role === ROLES.TEACHER; }).map(function (u) { return { value: u.username, label: u.fullname }; }),
    rows: readTable_('subject_teachers').filter(function (r) { return r.semester === k.semester && r.academic_year === k.academic_year; })
      .map(function (r) { return { subject_code: r.subject_code, class_level: r.class_level, room: r.room, username: r.username, seq: r.seq }; })
  };
}

/** rows: [{subject_code, class_level, room, t1, t2}] ครูที่เลือกจะได้สิทธิ์เห็นห้องนั้นด้วย */
function apiTeachSave_(args, ctx) {
  var term = { semester: String(args.semester || ''), academic_year: String(args.academic_year || '') };
  checkTerm_(term);
  var teachers = {}, subs = {}, list = readTable_('subject_teachers'), scope = readTable_('user_scope'), had = scope.length, log = [];
  readTable_('users').forEach(function (u) { if (u.role === ROLES.TEACHER) teachers[u.username] = true; });
  readTable_('subjects').forEach(function (s) { subs[subjectKey_(s)] = true; });
  if (!(args.rows || []).length) throw userError_('ไม่มีรายการที่เปลี่ยนแปลง');
  args.rows.forEach(function (x) {
    var o = { subject_code: String(x.subject_code || ''), semester: term.semester, academic_year: term.academic_year,
      class_level: oneOf_(x.class_level, CLASS_LEVELS, 'ชั้น'), room: text_(x.room, 10) };
    var t = [String(x.t1 || ''), String(x.t2 || '')], label = o.subject_code + ' ' + o.class_level + '/' + o.room;
    if (!subs[subjectKey_(o)]) throw userError_('ไม่พบรายวิชา ' + o.subject_code + ' ในภาคเรียนที่เลือก');
    if (!o.room) throw userError_('ห้องไม่ถูกต้อง');
    t.forEach(function (u) { if (u && !teachers[u]) throw userError_('ไม่พบครู ' + u); });
    if (t[0] && t[0] === t[1]) throw userError_(label + ' เลือกครูคนเดียวกันสองช่อง');
    t = t.filter(function (u) { return u; });
    list = list.filter(function (r) { return !(subjectKey_(r) === subjectKey_(o) && r.class_level === o.class_level && r.room === o.room); });
    t.forEach(function (u, i) {
      list.push({ subject_code: o.subject_code, semester: o.semester, academic_year: o.academic_year, class_level: o.class_level, room: o.room, username: u, seq: String(i + 1) });
      if (!scope.some(function (r) { return r.username === u && r.class_level === o.class_level && r.room === o.room; })) {
        scope.push({ username: u, class_level: o.class_level, room: o.room, is_homeroom: '0' });
      }
    });
    log.push(label + ':' + (t.join('+') || '-'));
  });
  replaceTable_('subject_teachers', list);
  if (scope.length !== had) replaceTable_('user_scope', scope);
  audit_(ctx.user, 'กำหนดครูผู้สอน', term.semester + '/' + term.academic_year, log.join(', ').slice(0, 5000));
  return { saved: args.rows.length };
}

function removeTeaching_(username) {
  var all = readTable_('subject_teachers'), keep = all.filter(function (r) { return r.username !== username; });
  if (keep.length !== all.length) replaceTable_('subject_teachers', keep);
}
