/**
 * Auth.gs — เข้าสู่ระบบ session และขอบเขตการเห็นข้อมูล
 */

/** รูปแบบที่เก็บ: s2$รอบ$salt$hash (SHA-256 ทำซ้ำหลายรอบพร้อม salt) */
function hashPassword_(password, salt, rounds) {
  salt = salt || Utilities.getUuid().replace(/-/g, '');
  rounds = rounds || HASH_ROUNDS;
  var h = salt + ':' + password;
  for (var i = 0; i < rounds; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return 's2$' + rounds + '$' + salt + '$' + h;
}

function verifyPassword_(password, stored) {
  var p = String(stored || '').split('$');
  if (p.length !== 4 || p[0] !== 's2') return false;
  return hashPassword_(password, p[2], Number(p[1])) === stored;
}

function randomPassword_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function checkNewPassword_(pw) {
  if (String(pw || '').length < 8) throw userError_('รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
}

function apiPublicInfo_() {
  var s = getSchool_();
  return { school_name: s.school_name, build: SYSTEM_BUILD };
}

function apiLogin_(args) {
  var username = String(args.username || '').trim().toLowerCase();
  var cache = CacheService.getScriptCache();
  var failKey = 'fail_' + Utilities.base64EncodeWebSafe(username).slice(0, 200);
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= LOGIN_MAX_FAIL) throw userError_('ใส่รหัสผ่านผิดหลายครั้ง กรุณารอ 10 นาทีแล้วลองใหม่');

  MEMO_.live = true;   // แคชไม่มีค่าแฮชเต็ม และการเข้าสู่ระบบต้องใช้ข้อมูลล่าสุด
  var u = readTable_('users').filter(function (r) { return r.username.toLowerCase() === username; })[0];
  MEMO_.live = false;
  if (!u || !verifyPassword_(String(args.password || ''), u.password_hash)) {
    cache.put(failKey, String(fails + 1), LOGIN_LOCK_SECONDS);
    if (u) audit_(u, 'เข้าสู่ระบบไม่สำเร็จ', u.username, 'ครั้งที่ ' + (fails + 1));
    throw userError_('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  cache.remove(failKey);
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  cache.put('sess_' + token, JSON.stringify({ u: u.username, h: u.password_hash.slice(-16) }), SESSION_SECONDS);
  audit_(u, 'เข้าสู่ระบบ', u.username, '');
  return { token: token, user: publicUser_(u), meta: meta_(), home: home_(u) };
}

function apiLogout_(args, ctx) {
  CacheService.getScriptCache().remove('sess_' + ctx.token);
  return true;
}

function apiMe_(args, ctx) { return { user: publicUser_(ctx.user), meta: meta_(), home: home_(ctx.user) }; }

/** ข้อมูลหน้าแรกส่งไปพร้อมการเข้าสู่ระบบ ลดการเรียก server หนึ่งรอบ */
function home_(u) { try { return apiDashboard_({}, { user: u }); } catch (e) { return null; } }

function apiChangePassword_(args, ctx) {
  if (!verifyPassword_(String(args.old_password || ''), ctx.user.password_hash)) throw userError_('รหัสผ่านเดิมไม่ถูกต้อง');
  checkNewPassword_(args.new_password);
  ctx.user.password_hash = hashPassword_(String(args.new_password));
  updateRow_('users', ctx.user._row, ctx.user);
  // ผูก session ปัจจุบันกับรหัสใหม่ ส่วน session อื่นจะหลุดทั้งหมด
  CacheService.getScriptCache().put('sess_' + ctx.token,
    JSON.stringify({ u: ctx.user.username, h: ctx.user.password_hash.slice(-16) }), SESSION_SECONDS);
  audit_(ctx.user, 'เปลี่ยนรหัสผ่าน', ctx.user.username, '');
  return true;
}

/** ตรวจ token แล้วอ่านบทบาทล่าสุดจากชีตทุกครั้ง (ลดสิทธิ์หรือลบบัญชีแล้วมีผลทันที) */
function requireSession_(token) {
  var raw = token ? CacheService.getScriptCache().get('sess_' + token) : null;
  var s = raw ? JSON.parse(raw) : null;
  var u = s ? readTable_('users').filter(function (r) { return r.username === s.u; })[0] : null;
  if (!u || u.password_hash.slice(-16) !== s.h) throw userError_('หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่', 'AUTH');
  return u;
}

function publicUser_(u) {
  return { username: u.username, role: u.role, fullname: u.fullname, position: u.position,
    scope: scopeOf_(u) };
}

/** ค่าที่หน้าเว็บใช้สร้างตัวเลือก */
function meta_() {
  var st = getSettings_();
  return { class_levels: CLASS_LEVELS, status: STUDENT_STATUS, grades: GRADE_VALUES, prefixes: PREFIXES,
    year: st.current_academic_year, teacher_can_issue: st.teacher_can_issue === '1', build: SYSTEM_BUILD };
}

/** ห้องที่ผู้ใช้เห็นได้: null = ทุกห้อง */
function scopeOf_(u) {
  if (u.role !== ROLES.TEACHER) return null;
  return readTable_('user_scope').filter(function (r) { return r.username === u.username; })
    .map(function (r) { return r.class_level + '/' + r.room; });
}

function inScope_(scope, st) { return scope === null || scope.indexOf(st.class_level + '/' + st.room) >= 0; }

/** หานักเรียนพร้อมตรวจว่าผู้ใช้มีสิทธิ์เห็น */
function requireStudent_(ctx, studentId) {
  var st = readTable_('students').filter(function (r) { return r.student_id === String(studentId || ''); })[0];
  if (!st) throw userError_('ไม่พบนักเรียนรหัส ' + studentId);
  if (!inScope_(scopeOf_(ctx.user), st)) throw userError_('นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ');
  return st;
}

function maskId_(id) { return id ? String(id).slice(0, 1) + 'xxxxxxxx' + String(id).slice(-4) : ''; }
