// จำลองบริการของ Google Apps Script ใน Node เพื่อทดสอบโค้ดโดยไม่ต้อง deploy
var fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), zlib = require('zlib');
var stat = { open: 0, read: 0, cells: 0, write: 0, wcells: 0, cacheCalls: 0 };   // นับการเรียกบริการ ใช้วัดความเร็ว
var SRC = path.join(__dirname, '..', 'src');

function Sheet(name) { this.name = name; this.d = []; this.max = 1000; }
Sheet.prototype = {
  getName: function () { return this.name; }, getMaxRows: function () { return this.max; }, getMaxColumns: function () { return 26; }, insertColumnsAfter: function () {}, setFrozenRows: function () {},
  insertRowsAfter: function (a, n) { this.max += n; },
  getLastRow: function () { stat.read++; for (var i = this.d.length; i > 0; i--) if ((this.d[i - 1] || []).some(function (v) { return v !== '' && v !== undefined; })) return i; return 0; },
  getLastColumn: function () { return Math.max.apply(null, [0].concat(this.d.map(function (r) { return r.length; }))); },
  deleteRow: function (n) { stat.write++; this.d.splice(n - 1, 1); this.max--; },
  getDataRange: function () { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); },
  getRange: function (r, c, h, w) {
    var sh = this; h = h || 1; w = w || 1;
    if (r < 1 || h < 1 || w < 1 || r + h - 1 > sh.max) throw new Error('range นอกขอบเขต ' + sh.name + ' ' + [r, c, h, w]);
    var rg = {
      getValues: function () { stat.read++; stat.cells += h * w; var o = []; for (var i = 0; i < h; i++) { var row = []; for (var j = 0; j < w; j++) { var v = (sh.d[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined ? '' : v); } o.push(row); } return o; },
      setValues: function (v) {
        stat.write++; stat.wcells += h * w;
        if (v.length !== h || v.some(function (x) { return x.length !== w; })) throw new Error('ขนาด setValues ไม่ตรงกับ range');
        for (var i = 0; i < h; i++) { while (sh.d.length < r + i) sh.d.push([]); for (var j = 0; j < w; j++) {
          var x = v[i][j]; if (typeof x === 'string' && x.charAt(0) === '=') throw new Error('สูตรหลุดเข้าชีต: ' + x);
          if (typeof x === 'string' && x.charAt(0) === "'") x = x.slice(1); sh.d[r - 1 + i][c - 1 + j] = x; } }
        return rg; }
    };
    ['setNumberFormat', 'setFontWeight', 'setBackground', 'setFontColor'].forEach(function (f) { rg[f] = function () { return rg; }; });
    return rg;
  }
};
module.exports = function () {
  var sheets = { 'Sheet1': new Sheet('Sheet1') }, props = {}, cache = {}, files = {}, n = 0, logs = [], lock = { held: false, count: 0 };
  var ss = { getId: function () { return 'DB'; }, getUrl: function () { return 'http://db'; }, rename: function () {}, setSpreadsheetTimeZone: function () {},
    getSheetByName: function (k) { return sheets[k] || null; }, insertSheet: function (k) { return (sheets[k] = new Sheet(k)); },
    getSheets: function () { return Object.keys(sheets).map(function (k) { return sheets[k]; }); }, deleteSheet: function (s) { delete sheets[s.name]; } };
  function blob(bytes, type, name) { return { getBytes: function () { return bytes; }, getContentType: function () { return type; }, getDataAsString: function () { return Buffer.from(bytes).toString(); }, name: name }; }
  function put(b) { var id = 'file_id_mock_0000000000' + (++n); files[id] = b; return { getId: function () { return id; }, getBlob: function () { return files[id]; } }; }
  var who = { active: 'owner@example.com' };
  var ctx = {
    console: { log: function (s) { logs.push(s); }, error: function (s) { logs.push('ERR ' + s); }, warn: function (s) { logs.push('ERR ' + s); } },
    SpreadsheetApp: { create: function () { return ss; }, openById: function () { stat.open++; return ss; }, getActiveSpreadsheet: function () { return null; }, flush: function () {} },
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { return props[k] || null; }, setProperty: function (k, v) { props[k] = v; } }; } },
    CacheService: { getScriptCache: function () {
      function check(k, v, t) { if (t > 21600 || k.length > 250 || Buffer.byteLength(v) > 100 * 1024) throw new Error('cache เกินขนาด ' + k); cache[k] = v; }
      return { get: function (k) { stat.cacheCalls++; return cache[k] || null; }, put: function (k, v, t) { stat.cacheCalls++; check(k, v, t); }, remove: function (k) { delete cache[k]; },
        getAll: function (ks) { stat.cacheCalls++; var o = {}; ks.forEach(function (k) { if (cache[k]) o[k] = cache[k]; }); return o; },
        putAll: function (o, t) { stat.cacheCalls++; Object.keys(o).forEach(function (k) { check(k, o[k], t); }); } }; } },
    LockService: { getScriptLock: function () { return { tryLock: function () { if (lock.held) return false; lock.held = true; lock.count++; return true; }, releaseLock: function () { lock.held = false; } }; } },
    Session: { getActiveUser: function () { return { getEmail: function () { return who.active; } }; }, getEffectiveUser: function () { return { getEmail: function () { return 'owner@example.com'; } }; } },
    DriveApp: { createFolder: function () { return { getId: function () { return 'FOLDER'; } }; }, getFolderById: function () { return { createFile: put }; },
      getFileById: function (id) { if (!files[id]) throw new Error('not found'); return { getBlob: function () { return files[id]; } }; } },
    Utilities: { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, getUuid: function () { return crypto.randomUUID(); },
      computeDigest: function (a, v) { return Array.from(new Int8Array(crypto.createHash('sha256').update(typeof v === 'string' ? v : Buffer.from(v)).digest())); },
      base64Encode: function (b) { return Buffer.from(b).toString('base64'); }, base64EncodeWebSafe: function (b) { return Buffer.from(b).toString('base64url'); },
      base64Decode: function (s) { return Array.from(new Int8Array(Buffer.from(s, 'base64'))); }, newBlob: function (b, t, n) { return blob(typeof b === 'string' ? Array.from(new Int8Array(Buffer.from(b))) : b, t, n); },
      gzip: function (b) { return blob(Array.from(new Int8Array(zlib.gzipSync(Buffer.from(b.getBytes())))), 'application/x-gzip', 'z'); }, ungzip: function (b) { return blob(Array.from(new Int8Array(zlib.gunzipSync(Buffer.from(b.getBytes())))), 'text/plain', 'z'); },
      formatDate: function (d, tz, f) { var s = new Date(d.getTime() + 7 * 3600e3).toISOString(); return f.length > 10 ? s.slice(0, 19).replace('T', ' ') : s.slice(0, 10); } },
    HtmlService: {}
  };
  vm.createContext(ctx);
  fs.readdirSync(SRC).filter(function (f) { return /\.gs$/.test(f); }).forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }); });
  return { ctx: ctx, sheets: sheets, files: files, logs: logs, lock: lock, who: who, cache: cache, stat: stat,
    addImage: function (buf) { return 'https://drive.google.com/file/d/' + put(blob(Array.from(buf), 'image/png', 'x')).getId() + '/view'; },
    api: function (a, t, args) { return ctx.api(a, t, JSON.stringify(args || {})); } };
};
