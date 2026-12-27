/**
 * ApiImport.gs — นำเข้านักเรียน รายวิชา และครูจากไฟล์แม่แบบ
 * ใช้กติกาตรวจชุดเดียวกับหน้ากรอกทีละรายการ รายการที่มีอยู่แล้วข้าม ไม่เขียนทับ
 */
var IMPORT_MAX = 500;   // จำนวนแถวต่อครั้ง หน้าเว็บแบ่งส่งให้เอง

/** args {kind, rows} คืนผลรายแถว status = ok | exists | error (ยังไม่บันทึก) */
function apiImportCheck_(args, ctx) { return importRows_(args, ctx, false); }
function apiImportSave_(args, ctx) { return importRows_(args, ctx, true); }

function importRows_(args, ctx, save) {
  var kinds = { students: importStudents_, subjects: importSubjects_, teachers: importTeachers_ };
  if (!Object.prototype.hasOwnProperty.call(kinds, String(args.kind))) throw userError_('ประเภทข้อมูลไม่ถูกต้อง');
  var rows = args.rows || [];
  if (!rows.length) throw userError_('ไม่มีข้อมูลให้นำเข้า');
  if (rows.length > (save && args.kind === 'teachers' ? 20 : save ? IMPORT_MAX : 5000)) throw userError_('จำนวนแถวต่อครั้งมากเกินไป');
  var out = { results: [], added: 0, passwords: [] }, seen = {};
  var job = kinds[args.kind](out, save);
  rows.forEach(function (r) {
    var res = { status: 'ok', message: '' };
    try {
      var o = job.clean(r || {}), key = job.key(o);
      if (job.exists(o)) { res.status = 'exists'; }
      else {
        if (seen[key]) throw userError_('ซ้ำกับแถวอื่นในไฟล์: ' + job.label(o));
        job.check(o);
        seen[key] = true;
        job.add(o); out.added++;
      }
    } catch (e) {
      if (!e || !e.isUserError) throw e;
      res.status = 'error'; res.message = e.message;
    }
    out.results.push(res);
  });
  if (save && out.added) {
    job.commit();
    audit_(ctx.user, 'นำเข้าข้อมูล' + job.title, out.added + ' รายการ', Object.keys(seen).join(', ').slice(0, 5000));
  }
  return out;
}

function importStudents_() {
  var ids = {}, nat = {}, list = [];
  var alias = { 'ด.ช.': 'เด็กชาย', 'ด.ญ.': 'เด็กหญิง', 'น.ส.': 'นางสาว' };
  readTable_('students').forEach(function (s) { ids[s.student_id] = true; nat[s.national_id] = true; });
  return {
    title: 'นักเรียน',
    clean: function (r) {
      var o = {};
      SCHEMA.students.forEach(function (f) { o[f] = text_(r[f], 100); });
      o.prefix = alias[o.prefix] || o.prefix;
      if (!o.gender) o.gender = o.prefix === 'เด็กชาย' || o.prefix === 'นาย' ? 'ชาย' : o.prefix ? 'หญิง' : '';
      if (!o.status) o.status = STUDENT_STATUS[0];
      if (o.room.indexOf(o.class_level + '/') === 0) o.room = o.room.slice(o.class_level.length + 1);
      if (o.prefix) oneOf_(o.prefix, PREFIXES, 'คำนำหน้า');
      return cleanStudent_(o);
    },
    key: function (o) { return o.student_id; }, label: function (o) { return 'รหัสนักเรียน ' + o.student_id; },
    exists: function (o) { return ids[o.student_id]; },
    check: function (o) { if (nat[o.national_id]) throw userError_('เลขประจำตัวประชาชนซ้ำกับนักเรียนคนอื่น'); },
    add: function (o) { nat[o.national_id] = true; list.push(o); },
    commit: function () { appendRows_('students', list); }
  };
}

function importSubjects_() {
  var have = {}, list = [];
  readTable_('subjects').forEach(function (s) { have[subjectKey_(s)] = true; });
  return {
    title: 'รายวิชา', clean: cleanSubject_, key: subjectKey_,
    label: function (o) { return o.subject_code + ' ภาคเรียนที่ ' + o.semester + '/' + o.academic_year; },
    exists: function (o) { return have[subjectKey_(o)]; }, check: function () {},
    add: function (o) { list.push(o); }, commit: function () { appendRows_('subjects', list); }
  };
}

function importTeachers_(out, save) {
  var have = {}, homes = {}, users = [], scope = [];
  readTable_('users').forEach(function (u) { have[u.username.toLowerCase()] = true; });
  readTable_('user_scope').forEach(function (r) {
    var k = r.class_level + '/' + r.room;
    if (r.is_homeroom === '1' || r.is_homeroom === '2') (homes[k] = homes[k] || []).push(r.is_homeroom);
  });
  return {
    title: 'ครู',
    clean: function (r) {
      var o = { username: text_(r.username, 50).toLowerCase(), fullname: text_(r.fullname, 100), position: text_(r.position, 100), password: String(r.password || '').trim() };
      if (!/^[a-z0-9._-]{3,50}$/.test(o.username)) throw userError_('ชื่อผู้ใช้ต้องเป็นอังกฤษหรือตัวเลข 3 ตัวขึ้นไป');
      if (!o.fullname) throw userError_('กรุณากรอกชื่อ-สกุล');
      if (o.password) checkNewPassword_(o.password);
      o.rooms = parseRooms_(r.rooms); o.home = parseRooms_(r.homeroom);
      return o;
    },
    key: function (o) { return o.username; }, label: function (o) { return 'ชื่อผู้ใช้ ' + o.username; },
    exists: function (o) { return have[o.username]; },
    check: function (o) { o.home.forEach(function (h) { if ((homes[h.key] || []).length >= 2) throw userError_('ห้อง ' + h.key + ' มีครูประจำชั้นครบ 2 คนแล้ว'); }); },
    add: function (o) {
      var mine = {};
      o.home.forEach(function (h) {
        var l = homes[h.key] = homes[h.key] || [], n = l.indexOf('1') < 0 ? '1' : '2';
        l.push(n); mine[h.key] = true;
        scope.push({ username: o.username, class_level: h.class_level, room: h.room, is_homeroom: n });
      });
      o.rooms.forEach(function (h) { if (!mine[h.key]) scope.push({ username: o.username, class_level: h.class_level, room: h.room, is_homeroom: '0' }); });
      if (!save) return;
      // ไม่ได้ตั้งรหัสผ่านมา: สุ่มให้และส่งกลับไปแสดงครั้งเดียว ในชีตเก็บเฉพาะค่าแฮช
      var pw = o.password || Utilities.getUuid().replace(/-/g, '').slice(0, 10);
      if (!o.password) out.passwords.push({ username: o.username, fullname: o.fullname, password: pw });
      users.push({ username: o.username, password_hash: hashPassword_(pw), role: ROLES.TEACHER, fullname: o.fullname, position: o.position });
    },
    commit: function () { appendRows_('users', users); appendRows_('user_scope', scope); }
  };
}
