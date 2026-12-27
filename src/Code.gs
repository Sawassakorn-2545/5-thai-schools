/**
 * Code.gs — จุดเข้าเว็บแอปและตัวกระจายคำสั่ง (router)
 * ฝั่งเว็บเรียก server ได้ทางเดียวคือ api(action, token, argsJson)
 * ฟังก์ชันอื่นลงท้ายด้วย _ จึงเรียกจากเบราว์เซอร์โดยตรงไม่ได้
 */
function doGet() {
  var t = HtmlService.createTemplateFromFile('Index');
  t.build = SYSTEM_BUILD;
  return t.evaluate()
    .setTitle('ระบบจัดทำ ปพ.6')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** แทรกไฟล์ HTML ย่อย (อนุญาตเฉพาะไฟล์หน้าเว็บของระบบ) */
function include(name) {
  if (['Styles', 'Scripts', 'ScriptsBook', 'ScriptsPrint', 'ScriptsImport', 'ScriptsTemplate', 'ScriptsDoc'].indexOf(name) < 0) throw new Error('ไม่อนุญาต');
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * ตารางคำสั่ง: fn = ฟังก์ชัน, roles = บทบาทที่ใช้ได้ (null = ไม่ต้องเข้าสู่ระบบ),
 * lock = เป็นงานเขียนข้อมูล ต้องล็อกกันเขียนชนกัน, live = อ่านชีตจริงโดยไม่ใช้แคช
 */
function apiRoutes_() {
  var A = [ROLES.ADMIN];
  var AT = [ROLES.ADMIN, ROLES.TEACHER];
  var ALL = [ROLES.ADMIN, ROLES.TEACHER, ROLES.VIEWER];
  return {
    publicInfo: { fn: apiPublicInfo_, roles: null },
    login: { fn: apiLogin_, roles: null },
    logout: { fn: apiLogout_, roles: ALL },
    me: { fn: apiMe_, roles: ALL },
    changePassword: { fn: apiChangePassword_, roles: ALL, lock: true },
    dashboard: { fn: apiDashboard_, roles: ALL },

    studentsList: { fn: apiStudentsList_, roles: ALL },
    studentSave: { fn: apiStudentSave_, roles: AT, lock: true },
    studentDelete: { fn: apiStudentDelete_, roles: A, lock: true },
    subjectsList: { fn: apiSubjectsList_, roles: ALL },
    subjectSave: { fn: apiSubjectSave_, roles: A, lock: true },
    subjectDelete: { fn: apiSubjectDelete_, roles: A, lock: true },

    gradesLoad: { fn: apiGradesLoad_, roles: ALL },
    gradesSave: { fn: apiGradesSave_, roles: AT, lock: true },
    evalLoad: { fn: apiEvalLoad_, roles: ALL },
    evalSave: { fn: apiEvalSave_, roles: AT, lock: true },
    bookLoad: { fn: apiBookLoad_, roles: ALL },
    planSave: { fn: apiPlanSave_, roles: AT, lock: true },
    bookSave: { fn: apiBookSave_, roles: AT, lock: true },
    attendLoad: { fn: apiAttendLoad_, roles: ALL },
    attendSave: { fn: apiAttendSave_, roles: AT, lock: true },
    attendDelete: { fn: apiAttendDelete_, roles: AT, lock: true },
    attendPull: { fn: apiAttendPull_, roles: AT, lock: true },
    bookReport: { fn: apiBookReport_, roles: AT, live: true },
    bookPrinted: { fn: apiBookPrinted_, roles: AT, lock: true },
    scheduleSave: { fn: apiScheduleSave_, roles: AT, lock: true },
    homeroomsLoad: { fn: apiHomeroomsLoad_, roles: A },
    homeroomsSave: { fn: apiHomeroomsSave_, roles: A, lock: true },
    teachLoad: { fn: apiTeachLoad_, roles: A },
    teachSave: { fn: apiTeachSave_, roles: A, lock: true },
    importCheck: { fn: apiImportCheck_, roles: A, live: true },
    importSave: { fn: apiImportSave_, roles: A, lock: true },
    gpaRecalcAll: { fn: apiGpaRecalcAll_, roles: A, lock: true },

    docPreview: { fn: apiDocPreview_, roles: ALL, live: true },
    docIssue: { fn: apiDocIssue_, roles: AT, lock: true },
    docRender: { fn: apiDocRender_, roles: AT, live: true },
    docSavePdf: { fn: apiDocSavePdf_, roles: AT, lock: true },
    docPrint: { fn: apiDocPrint_, roles: AT, lock: true },
    docList: { fn: apiDocList_, roles: ALL },

    configGet: { fn: apiConfigGet_, roles: A },
    configSave: { fn: apiConfigSave_, roles: A, lock: true },
    usersList: { fn: apiUsersList_, roles: A },
    userSave: { fn: apiUserSave_, roles: A, lock: true },
    userDelete: { fn: apiUserDelete_, roles: A, lock: true },
    auditList: { fn: apiAuditList_, roles: A }
  };
}

/** ฟังก์ชันเดียวที่ฝั่งเว็บเรียก คืน {ok, data} หรือ {ok, error, fn} เสมอ */
function api(action, token, argsJson) {
  return apiWrapper_(String(action || ''), token, argsJson);
}

function apiWrapper_(action, token, argsJson) {
  var lock = null, done = false;
  try {
    beginMemo_();
    var routes = apiRoutes_();
    if (!Object.prototype.hasOwnProperty.call(routes, action)) throw userError_('ไม่พบคำสั่งที่เรียก');
    var route = routes[action];
    var args = argsJson ? JSON.parse(argsJson) : {};
    if (!args || typeof args !== 'object') args = {};

    var ctx = { user: null, token: String(token || '') };
    if (route.roles) {
      ctx.user = requireSession_(ctx.token);
      if (route.roles.indexOf(ctx.user.role) < 0) throw userError_('บัญชีของคุณไม่มีสิทธิ์ทำรายการนี้');
    }
    if (route.lock) {
      lock = LockService.getScriptLock();
      if (!lock.tryLock(20000)) {
        lock = null;
        throw userError_('มีผู้ใช้อื่นกำลังบันทึกข้อมูลอยู่ กรุณาลองใหม่อีกครั้ง');
      }
      // ได้ล็อกแล้วอ่านชีตจริงใหม่ทั้งหมด รวมทั้งสิทธิ์ของผู้ใช้
      goLive_();
      ctx.user = requireSession_(ctx.token);
      if (route.roles.indexOf(ctx.user.role) < 0) throw userError_('บัญชีของคุณไม่มีสิทธิ์ทำรายการนี้');
    }
    if (route.live) goLive_();   // เอกสารต้องตรงกับชีตจริงเสมอ
    var data = route.fn(args, ctx);
    if (route.lock) SpreadsheetApp.flush();
    done = true;
    // แปลงผ่าน JSON เพื่อรับประกันว่าไม่มี Date/undefined หลุดข้าม google.script.run
    return JSON.parse(JSON.stringify({ ok: true, data: data === undefined ? null : data }));
  } catch (e) {
    if (!e || !e.isUserError) console.error(action + ': ' + (e && e.stack ? e.stack : e));
    return {
      ok: false,
      error: e && e.isUserError ? e.message : 'ระบบขัดข้อง กรุณาแจ้งผู้ดูแลระบบ (' + (e && e.message ? e.message : e) + ')',
      code: e && e.code ? e.code : '',
      fn: action
    };
  } finally {
    try { if (lock && !done) SpreadsheetApp.flush(); endMemo_(done); }
    finally { if (lock) lock.releaseLock(); }
  }
}

/**
 * ข้อมูลหน้าจอล่าสุดที่ส่งกลับไปพร้อมผลการบันทึก หน้าเว็บจึงไม่ต้องเรียก server ซ้ำ
 * ถ้าสร้างไม่ได้คืน null (การบันทึกสำเร็จไปแล้ว) หน้าเว็บจะโหลดเอง
 */
function fresh_(fn, args, ctx) {
  if (!args.class_level) return null;
  try { return fn(args, ctx); } catch (e) { return null; }
}

/** ข้อผิดพลาดที่แสดงให้ผู้ใช้เห็นได้ */
function userError_(message, code) {
  var e = new Error(message);
  e.isUserError = true;
  e.code = code || '';
  return e;
}
