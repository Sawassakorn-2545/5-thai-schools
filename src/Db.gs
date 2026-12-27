/**
 * Db.gs — ชั้นอ่าน/เขียน Google Sheets
 * ทุกค่าที่อ่านออกมาเป็นข้อความ (string) เสมอ เพื่อไม่ให้เลข 0 นำหน้าหายและไม่มี Date หลุดไปหน้าเว็บ
 */
var DB_CACHE_ = null; // เปิดไฟล์ครั้งเดียวต่อการเรียกหนึ่งครั้ง

function db_() {
  if (DB_CACHE_) return DB_CACHE_;
  var id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (!id) throw userError_('ยังไม่ได้ติดตั้งระบบ กรุณาให้ผู้ดูแลรันฟังก์ชัน setup ใน Apps Script ก่อน');
  DB_CACHE_ = SpreadsheetApp.openById(id);
  return DB_CACHE_;
}

function sheet_(name) {
  var sh = db_().getSheetByName(name);
  if (!sh) throw userError_('ไม่พบชีต "' + name + '" กรุณารันฟังก์ชัน setup อีกครั้ง');
  return sh;
}

/*
 * ทำให้อ่านเร็วขึ้นสองชั้น
 * 1) MEMO_ : ภายในคำสั่งเดียวกันอ่านแต่ละชีตครั้งเดียว และปรับตามเมื่อเขียน
 * 2) CacheService : คำสั่งอ่านใช้ข้อมูลที่เก็บไว้ร่วมกันได้ไม่เกิน CACHE_SECONDS
 *    กุญแจผูกกับเลขเวอร์ชันของชีต เมื่อมีการบันทึกผ่านระบบ เวอร์ชันเปลี่ยนและแคชเก่าใช้ไม่ได้ทันที
 * คำสั่งที่เขียนข้อมูล (live) อ่านจากชีตจริงเสมอ จึงไม่เขียนผิดแถวแม้มีคนแก้ชีตโดยตรง
 */
var CACHE_SECONDS = 300;
var CACHE_CHUNK = 90000, CACHE_PLAIN_MAX = 30000, CACHE_RAW_MAX = 4000000;
var NO_CACHE = { audit_log: true };
/** คอลัมน์ขนาดใหญ่ที่ไม่อ่านมาพร้อมตาราง ใช้ readCell_ เมื่อต้องการ */
var HEAVY_COLS = { document_files: ['snapshot_json'] };
var MEMO_ = null;   // null = เรียกนอก api เช่น setup: อ่านชีตตรงทุกครั้ง

function beginMemo_() { MEMO_ = { live: false, tables: {}, heads: {}, dirty: {}, vers: null }; }
/** เริ่มงานเขียน: ทิ้งทุกอย่างที่อ่านไว้ก่อนได้ล็อก */
function goLive_() { MEMO_.live = true; MEMO_.tables = {}; MEMO_.heads = {}; }

/** ปิดงาน: ชีตที่ถูกเขียนได้เวอร์ชันใหม่ ถ้าสำเร็จเก็บข้อมูลล่าสุดลงแคชให้คนถัดไป (เรียกก่อนปลดล็อก) */
function endMemo_(success) {
  var m = MEMO_;
  if (!m) return;
  MEMO_ = null;
  Object.keys(m.dirty).forEach(function (name) {
    var ver = bumpVersion_(name);
    if (success && m.live && m.tables[name] && !NO_CACHE[name]) cacheWrite_(name, ver, m.tables[name]);
  });
}

function versionKey_(name) { return 'v_' + name; }
function bumpVersion_(name) {
  var v = Utilities.getUuid().slice(0, 13);
  CacheService.getScriptCache().put(versionKey_(name), v, 21600);
  return v;
}
/** ล้างแคชทุกชีต ใช้หลังแก้ข้อมูลในสเปรดชีตโดยตรง */
function clearDataCache_() { Object.keys(SCHEMA).forEach(bumpVersion_); }

/** จดว่าชีตถูกเขียน (นอก api เปลี่ยนเวอร์ชันทันที) */
function touch_(name) { if (MEMO_) MEMO_.dirty[name] = true; else bumpVersion_(name); }

function cacheRead_(name) {
  try {
    var cache = CacheService.getScriptCache();
    if (!MEMO_.vers) MEMO_.vers = cache.getAll(Object.keys(SCHEMA).map(versionKey_));
    var ver = MEMO_.vers[versionKey_(name)];
    if (!ver) { MEMO_.vers[versionKey_(name)] = bumpVersion_(name); return null; }
    var base = 't_' + name + '_' + ver + '_', first = cache.get(base + 0);
    if (!first) return null;
    var cut = first.indexOf('|'), n = Number(first.slice(0, cut)), body = first.slice(cut + 1);
    if (n === 0) return JSON.parse(body);
    var keys = [], parts = [body];
    for (var i = 1; i < n; i++) keys.push(base + i);
    var more = keys.length ? cache.getAll(keys) : {};
    for (i = 0; i < keys.length; i++) { if (!more[keys[i]]) return null; parts.push(more[keys[i]]); }
    var zip = Utilities.newBlob(Utilities.base64Decode(parts.join('')), 'application/x-gzip', 'c.gz');
    return JSON.parse(Utilities.ungzip(zip).getDataAsString());
  } catch (e) { console.warn('อ่านแคชไม่ได้ ' + name + ': ' + e); return null; }   // แคชเสียไม่ทำให้ระบบล้ม อ่านชีตแทน
}

function cacheWrite_(name, ver, raw) {
  try {
    var data = raw;
    if (name === 'users') {   // ไม่เก็บค่าแฮชเต็มไว้ในแคช ใช้เพียงส่วนท้ายสำหรับตรวจ session
      var h = raw.head.indexOf('password_hash');
      data = { head: raw.head, rows: raw.rows.map(function (r) { var c = r.slice(); c[h] = c[h].slice(-16); return c; }) };
    }
    var json = JSON.stringify(data), base = 't_' + name + '_' + ver + '_', out = {};
    if (json.length > CACHE_RAW_MAX) return;
    if (json.length <= CACHE_PLAIN_MAX) { out[base + 0] = '0|' + json; }
    else {
      var b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(json, 'text/plain', 'c')).getBytes());
      var n = Math.ceil(b64.length / CACHE_CHUNK);
      for (var i = 0; i < n; i++) out[base + i] = (i ? '' : n + '|') + b64.slice(i * CACHE_CHUNK, (i + 1) * CACHE_CHUNK);
    }
    CacheService.getScriptCache().putAll(out, CACHE_SECONDS);
  } catch (e) { console.warn('เก็บแคชไม่ได้ ' + name + ': ' + e); }
}

/** อ่านชีตจริง คืน {head, rows} โดย rows[i] คือแถวที่ i+2 และทุกช่องเป็นข้อความ */
function fetchRaw_(name) {
  var sh = sheet_(name), heavy = HEAVY_COLS[name] || [], values;
  if (!heavy.length) values = sh.getDataRange().getValues();
  else {
    var last = Math.max(sh.getLastRow(), 1), h = headers_(name), c = 0;
    values = [];
    for (var r = 0; r < last; r++) values.push(h.map(function () { return ''; }));
    while (c < h.length) {
      if (heavy.indexOf(h[c]) >= 0) { c++; continue; }
      var from = c;
      while (c < h.length && heavy.indexOf(h[c]) < 0) c++;
      sh.getRange(1, from + 1, last, c - from).getValues().forEach(function (row, y) {
        for (var x = 0; x < row.length; x++) values[y][from + x] = row[x];
      });
    }
    values[0] = h;
  }
  var head = (values[0] || []).map(function (t) { return String(t).trim(); });
  SCHEMA[name].forEach(function (f) {
    if (head.indexOf(f) < 0) throw userError_('ชีต "' + name + '" ไม่มีคอลัมน์ "' + f + '" กรุณาตรวจแถวหัวตาราง หรือรันฟังก์ชัน setup อีกครั้ง');
  });
  if (MEMO_) MEMO_.heads[name] = head;
  return { head: head, rows: values.slice(1).map(function (row) { return row.map(cellToString_); }) };
}

function loadRaw_(name) {
  if (!MEMO_) return fetchRaw_(name);
  if (MEMO_.tables[name]) return MEMO_.tables[name];
  var useCache = !MEMO_.live && !NO_CACHE[name] && !MEMO_.dirty[name], raw = useCache ? cacheRead_(name) : null;
  if (!raw) {
    raw = fetchRaw_(name);
    // เวอร์ชันถูกอ่านไว้ก่อนอ่านชีต ถ้ามีคนบันทึกคั่นกลาง ข้อมูลนี้จะอยู่ใต้เวอร์ชันเก่าที่ไม่มีใครใช้
    if (useCache && MEMO_.vers && MEMO_.vers[versionKey_(name)]) cacheWrite_(name, MEMO_.vers[versionKey_(name)], raw);
  }
  MEMO_.tables[name] = raw;
  return raw;
}

/** อ่านทั้งชีตเป็น array ของ object พร้อม _row = เลขแถวจริง (ข้ามแถวว่าง) ได้ object ชุดใหม่ทุกครั้ง */
function readTable_(name) {
  var raw = loadRaw_(name), head = raw.head, heavy = HEAVY_COLS[name] || [], out = [];
  for (var r = 0; r < raw.rows.length; r++) {
    var row = raw.rows[r], obj = {}, filled = false;
    for (var c = 0; c < head.length; c++) {
      if (!head[c] || heavy.indexOf(head[c]) >= 0) continue;
      obj[head[c]] = row[c];
      if (row[c] !== '') filled = true;
    }
    if (!filled) continue;
    obj._row = r + 2;
    out.push(obj);
  }
  return out;
}

function rawToObj_(raw, rowNo) {
  var o = { _row: rowNo };
  raw.head.forEach(function (h, i) { o[h] = raw.rows[rowNo - 2][i]; });
  return o;
}

/** อ่านช่องเดียวจากชีตจริง */
function readCell_(name, rowNo, field) {
  return cellToString_(sheet_(name).getRange(rowNo, headers_(name).indexOf(field) + 1, 1, 1).getValues()[0][0]);
}

/** อ่านเฉพาะ n แถวท้ายของชีตที่ยาวมาก คืน {total, rows} */
function readTail_(name, n) {
  var sh = sheet_(name), last = sh.getLastRow(), head = headers_(name), from = Math.max(2, last - n + 1);
  if (last < 2) return { total: 0, rows: [] };
  return { total: last - 1, rows: sh.getRange(from, 1, last - from + 1, head.length).getValues().map(function (row) {
    var o = {};
    head.forEach(function (h, i) { o[h] = cellToString_(row[i]); });
    return o;
  }) };
}

function cellToString_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, 'Asia/Bangkok', 'yyyy-MM-dd');
  }
  return String(v).trim();
}

/** กันข้อความที่ขึ้นต้นด้วย = หรือ + ถูกชีตตีความเป็นสูตร */
function safeCell_(v) {
  var s = v === null || v === undefined ? '' : String(v);
  return /^[=+']/.test(s) ? "'" + s : s;
}

function headers_(name) {
  if (MEMO_ && MEMO_.heads[name]) return MEMO_.heads[name];
  var sh = sheet_(name), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  if (MEMO_) MEMO_.heads[name] = head;
  return head;
}

/** กันการเขียนทับคอลัมน์ขนาดใหญ่ด้วยค่าว่าง เมื่อแถวนั้นยังไม่ได้อ่านคอลัมน์ดังกล่าวมา */
function checkHeavy_(name, obj) {
  (HEAVY_COLS[name] || []).forEach(function (f) { if (obj[f] === undefined) throw new Error('ยังไม่ได้อ่าน ' + name + '.' + f); });
}

/** ปรับข้อมูลที่อ่านไว้ให้ตรงกับชีตหลังเขียน จึงไม่ต้องอ่านทั้งชีตซ้ำ */
function memoSet_(name, head, rowNo, obj) {
  var t = MEMO_ && MEMO_.tables[name];
  if (!t) return;
  var i = rowNo - 2;
  if (i > t.rows.length || !MEMO_.live) { delete MEMO_.tables[name]; return; }
  t.rows[i] = head.map(function (h) { return cellToString_(obj[h]); });
}

function toRow_(head, obj) {
  return head.map(function (h) { return safeCell_(obj[h]); });
}

/** เพิ่มหลายแถวในครั้งเดียว */
function appendRows_(name, objs) {
  if (!objs || !objs.length) return;
  var sh = sheet_(name), head = headers_(name);
  var start = sh.getLastRow() + 1;
  var need = start + objs.length - 1 - sh.getMaxRows();
  if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
  var rg = sh.getRange(start, 1, objs.length, head.length);
  rg.setNumberFormat('@');
  rg.setValues(objs.map(function (o) { return toRow_(head, o); }));
  touch_(name);
  objs.forEach(function (o, i) { memoSet_(name, head, start + i, o); });
}

function updateRow_(name, rowNo, obj) {
  checkHeavy_(name, obj);
  var head = headers_(name);
  var rg = sheet_(name).getRange(rowNo, 1, 1, head.length);
  rg.setNumberFormat('@');
  rg.setValues([toRow_(head, obj)]);
  touch_(name);
  memoSet_(name, head, rowNo, obj);
}

/**
 * แก้หลายแถว: แถวที่ติดกันเขียนในครั้งเดียว ทั้งห้องจึงบันทึกได้เร็ว
 * fillGap = ระยะห่างของแถวที่ยอมเขียนค่าเดิมทับเพื่อรวมเป็นช่วงเดียว ใช้กับชีตที่ระบบคำนวณเองเท่านั้น (gpa_summary)
 */
function updateRows_(name, objs, fillGap) {
  if (!objs.length) return;
  objs.forEach(function (o) { checkHeavy_(name, o); });
  var sh = sheet_(name), head = headers_(name), list = objs.slice().sort(function (a, b) { return a._row - b._row; }), i = 0;
  if (fillGap && MEMO_ && MEMO_.live && MEMO_.tables[name]) {
    var raw = MEMO_.tables[name], full = [list[0]];
    for (var k = 1; k < list.length; k++) {
      var prev = list[k - 1]._row;
      if (list[k]._row - prev <= fillGap) for (var x = prev + 1; x < list[k]._row; x++) full.push(rawToObj_(raw, x));
      full.push(list[k]);
    }
    list = full;
  }
  while (i < list.length) {
    var j = i;
    while (j + 1 < list.length && list[j + 1]._row === list[j]._row + 1) j++;
    var rg = sh.getRange(list[i]._row, 1, j - i + 1, head.length);
    rg.setNumberFormat('@');
    rg.setValues(list.slice(i, j + 1).map(function (o) { return toRow_(head, o); }));
    i = j + 1;
  }
  touch_(name);
  list.forEach(function (o) { memoSet_(name, head, o._row, o); });
}

function deleteRow_(name, rowNo) {
  sheet_(name).deleteRow(rowNo);
  touch_(name);
  if (MEMO_ && MEMO_.tables[name]) { if (MEMO_.live) MEMO_.tables[name].rows.splice(rowNo - 2, 1); else delete MEMO_.tables[name]; }
}

/** เขียนทับข้อมูลทั้งชีต (ใช้กับชีตที่คำนวณใหม่ได้ เช่น gpa_summary, user_scope) */
function replaceTable_(name, objs) {
  var sh = sheet_(name), head = headers_(name), last = sh.getLastRow();
  var rows = objs.map(function (o) { return toRow_(head, o); });
  var oldCount = Math.max(last - 1, 0);
  // เขียนครั้งเดียวรวมแถวว่างทับของเก่า จึงไม่มีช่วงที่ข้อมูลหายไปหากการทำงานถูกตัดกลางคัน
  while (rows.length < oldCount) rows.push(head.map(function () { return ''; }));
  if (!rows.length) return;
  var need = 1 + rows.length - sh.getMaxRows();
  if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
  var rg = sh.getRange(2, 1, rows.length, head.length);
  rg.setNumberFormat('@');
  rg.setValues(rows);
  touch_(name);
  if (MEMO_) MEMO_.tables[name] = { head: head, rows: rows.map(function (x, i) { return head.map(function (h) { return objs[i] ? cellToString_(objs[i][h]) : ''; }); }) };
}

/** ค่าตั้งระบบจากชีต settings (เติมค่าตั้งต้นให้ถ้าไม่มี) */
function getSettings_() {
  var s = {};
  DEFAULT_SETTINGS.forEach(function (d) { s[d[0]] = d[1]; });
  readTable_('settings').forEach(function (r) { if (r.value !== '') s[r.key] = r.value; });
  return s;
}

function getSchool_() {
  var row = readTable_('school_config')[0];
  if (row) return row;
  var empty = {};
  SCHEMA.school_config.forEach(function (f) { empty[f] = ''; });
  return empty;
}

/** บันทึกประวัติการใช้งาน */
function audit_(user, action, target, detail) {
  appendRows_('audit_log', [{
    timestamp: nowText_(),
    username: user ? user.username : '-',
    role: user ? user.role : '-',
    action: action,
    target: target || '',
    detail: detail || ''
  }]);
}

function nowText_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'); }
function todayText_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'); }

/** รับวันที่ได้ทั้ง 2553-05-15, 2010-05-15 และ 15/05/2553 คืน ค.ศ. yyyy-MM-dd หรือ '' ถ้าไม่ถูกต้อง */
function normalizeDate_(s) {
  s = String(s || '').trim();
  var m, y, mo, d;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else return '';
  if (y > 2400) y -= 543;
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
}

/** ดึงรหัสไฟล์จากลิงก์ Google Drive */
function driveFileId_(url) {
  var m = /(?:\/d\/|[?&]id=)([\w-]{20,})/.exec(String(url || ''));
  return m ? m[1] : '';
}

/** อ่านรูปจาก Drive เป็น data URI (รับเฉพาะ PNG/JPEG เพราะ PDF ฝังได้เพียงสองชนิดนี้) */
function driveImage_(url, label) {
  if (!url) return '';
  var id = driveFileId_(url);
  if (!id) throw userError_('ลิงก์' + label + 'ไม่ใช่ลิงก์ไฟล์ Google Drive');
  var blob;
  try { blob = DriveApp.getFileById(id).getBlob(); }
  catch (e) { throw userError_('เปิด' + label + 'ใน Google Drive ไม่ได้ กรุณาตรวจว่าเจ้าของระบบเข้าถึงไฟล์ได้'); }
  var type = blob.getContentType();
  if (type !== 'image/png' && type !== 'image/jpeg') throw userError_(label + 'ต้องเป็นไฟล์ PNG หรือ JPG');
  var bytes = blob.getBytes();
  if (bytes.length > 1500000) throw userError_(label + 'มีขนาดเกิน 1.5 MB กรุณาย่อรูปก่อน');
  return 'data:' + type + ';base64,' + Utilities.base64Encode(bytes);
}
