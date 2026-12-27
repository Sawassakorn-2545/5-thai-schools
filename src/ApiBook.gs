/**
 * ApiBook.gs — สมุดรายวิชา: ตัวชี้วัด สัดส่วนคะแนน คะแนนย่อย ผลประเมินรายวิชา และเวลาเรียน
 *
 * กติกา (ตรงกับไฟล์ ปพ.5-6 ที่โรงเรียนใช้)
 * - คะแนนแต่ละช่วง = คะแนนที่ได้ / คะแนนเต็มของช่วง x สัดส่วน
 * - คุณลักษณะฯ การอ่านฯ สมรรถนะ ให้คะแนน 0–3 รายข้อ สรุปด้วยฐานนิยม ถ้าเท่ากันใช้ค่าที่สูงกว่า
 * - ตัวชี้วัด: มี "มผ" ข้อเดียว สรุปเป็น "มผ"
 */
var CATS = ['before', 'mid', 'after', 'final'];
var IND_TYPES = ['ระหว่างทาง', 'ปลายทาง'];

function qualityDefs_() {
  var q = ['ไม่ผ่าน', 'ผ่าน', 'ดี', 'ดีเยี่ยม'];
  return {
    character: { label: 'คุณลักษณะอันพึงประสงค์', levels: q, items: ['รักชาติ ศาสน์ กษัตริย์', 'ซื่อสัตย์สุจริต', 'มีวินัย', 'ใฝ่เรียนรู้', 'อยู่อย่างพอเพียง', 'มุ่งมั่นในการทำงาน', 'รักความเป็นไทย', 'มีจิตสาธารณะ'] },
    reading: { label: 'การอ่าน คิดวิเคราะห์ และเขียน', levels: q, items: ['ข้อ 1', 'ข้อ 2', 'ข้อ 3', 'ข้อ 4', 'ข้อ 5'] },
    competency: { label: 'สมรรถนะสำคัญของผู้เรียน', levels: ['ปรับปรุง', 'พอใช้', 'ดี', 'ดีเยี่ยม'], items: ['การสื่อสาร', 'การคิด', 'การแก้ปัญหา', 'การใช้ทักษะชีวิต', 'การใช้เทคโนโลยี'] }
  };
}

/** ฐานนิยม ถ้าความถี่เท่ากันใช้ค่าที่สูงกว่า คืน '' ถ้าไม่มีข้อมูล */
function modeHigh_(list) {
  var n = {}, best = '';
  list.forEach(function (v) { if (v !== '' && v !== null && v !== undefined) n[v] = (n[v] || 0) + 1; });
  Object.keys(n).forEach(function (k) { if (best === '' || n[k] > n[best] || (n[k] === n[best] && Number(k) > Number(best))) best = k; });
  return best === '' ? '' : Number(best);
}

function parseJson_(s, empty) { try { return s ? JSON.parse(s) : empty; } catch (e) { throw userError_('ข้อมูลสมุดรายวิชาในชีตเสียหาย กรุณากู้คืนจากประวัติเวอร์ชันของสเปรดชีต'); } }

function planOf_(sub) {
  var row = readTable_('subject_plan').filter(function (r) { return subjectKey_(r) === subjectKey_(sub); })[0];
  if (!row) return { row: null, weights: { before: 25, mid: 20, after: 25, final: 30 }, rounding: 'FLOOR', next: 1, items: [], indicators: [] };
  return { row: row, weights: { before: Number(row.w_before), mid: Number(row.w_mid), after: Number(row.w_after), final: Number(row.w_final) },
    rounding: row.rounding || 'FLOOR', next: Number(row.next_id) || 1, items: parseJson_(row.items_json, []), indicators: parseJson_(row.indicators_json, []) };
}

function recordsOf_(sub) {
  var out = {};
  readTable_('subject_scores').forEach(function (r) {
    if (subjectKey_(r) !== subjectKey_(sub)) return;
    r.scores = parseJson_(r.scores_json, {}); r.inds = parseJson_(r.indicators_json, {});
    out[r.student_id] = r;
  });
  return out;
}

function blankRecord_(sub, id) {
  return { student_id: id, subject_code: sub.subject_code, semester: sub.semester, academic_year: sub.academic_year,
    scores: {}, inds: {}, grade_manual: '', character: '', reading: '', competency: '' };
}

/** คำนวณคะแนนของนักเรียนหนึ่งคนจากคะแนนย่อย grade ว่าง = คะแนนยังไม่ครบ */
function computeScore_(plan, rec) {
  var got = {}, full = {}, any = false, complete = true;
  CATS.forEach(function (c) { got[c] = 0; full[c] = 0; });
  plan.items.forEach(function (it) {
    var v = rec.scores[it.id];
    full[it.cat] += Number(it.full);
    if (v === undefined || v === '') { if (plan.weights[it.cat] > 0) complete = false; return; }
    any = true; got[it.cat] += Number(v);
  });
  function part(c) {
    if (!plan.weights[c]) return 0;
    if (!full[c]) { complete = false; return 0; }
    return got[c] / full[c] * plan.weights[c];
  }
  function round(x) { return plan.rounding === 'FLOOR' ? Math.floor(x + 1e-9) : Math.round((x + 1e-9) * 100) / 100; }
  var during = round(part('before') + part('mid') + part('after')), fin = round(part('final'));
  var total = Math.round((during + fin) * 100) / 100;
  return { any: any, during: any ? during : '', final: any ? fin : '', total: any ? total : '',
    complete: any && complete, grade: rec.grade_manual || (any && complete ? scoreToGrade_(total) : '') };
}

/** ผลตัวชี้วัด: ค่าที่ครูระบุเองมาก่อน ไม่ระบุ = คิดจากคะแนนย่อยที่ผูกไว้ (ร้อยละ 50 ขึ้นไป = ผ) */
function indicatorResult_(plan, rec, ind) {
  if (rec.inds[ind.id]) return rec.inds[ind.id];
  var got = 0, full = 0;
  plan.items.forEach(function (it) {
    var v = rec.scores[it.id];
    if ((it.inds || []).indexOf(ind.id) < 0 || v === undefined || v === '') return;
    got += Number(v); full += Number(it.full);
  });
  return full ? (got / full >= 0.5 ? 'ผ' : 'มผ') : '';
}

function qualityList_(csv, n) {
  var a = csv ? String(csv).split(',') : [];
  while (a.length < n) a.push('');
  return a.slice(0, n);
}

function saveRecords_(recs) {
  recs.forEach(function (r) { r.scores_json = JSON.stringify(r.scores); r.indicators_json = JSON.stringify(r.inds); });
  updateRows_('subject_scores', recs.filter(function (r) { return r._row; }));
  appendRows_('subject_scores', recs.filter(function (r) { return !r._row; }));
}

/** นำคะแนนที่คำนวณได้ไปลงชีต grades  had[id] = เดิมเคยมีคะแนนย่อย (ถ้าลบหมดแล้วให้ลบผลเดิมด้วย) */
function syncGrades_(sub, plan, recs, had) {
  var existing = {}, upd = [], add = [], del = [], ids = [];
  readTable_('grades').forEach(function (g) { if (subjectKey_(g) === subjectKey_(sub)) existing[g.student_id] = g; });
  recs.forEach(function (r) {
    var c = computeScore_(plan, r), old = existing[r.student_id];
    if (!c.any && !r.grade_manual) { if (old && had[r.student_id]) { del.push(old._row); ids.push(r.student_id); } return; }
    var n = { student_id: r.student_id, subject_code: sub.subject_code, midterm_score: c.during, final_score: c.final, total_score: c.total,
      grade: c.grade, credit: sub.credit, semester: sub.semester, academic_year: sub.academic_year };
    ids.push(r.student_id);
    if (old) { Object.keys(n).forEach(function (k) { old[k] = n[k]; }); upd.push(old); } else add.push(n);
  });
  updateRows_('grades', upd);
  appendRows_('grades', add);
  del.sort(function (a, b) { return b - a; }).forEach(function (row) { deleteRow_('grades', row); });
  if (ids.length) recalcGpa_(ids);
}

function hadScores_(rec) { return !!rec.grade_manual || Object.keys(rec.scores).length > 0; }

/** ครูแก้ตัวชี้วัด/สัดส่วนได้เมื่อรับผิดชอบห้องในชั้นนั้น และยังไม่มีคะแนนของห้องอื่น */
function planEditError_(ctx, sub, recs) {
  var scope = scopeOf_(ctx.user), students = {}, access = subjectAccess_(ctx.user, sub);
  if (ctx.user.role === ROLES.VIEWER) return 'บัญชีของคุณดูได้อย่างเดียว';
  if (scope === null) return '';
  if (!scope.some(function (r) { return r.split('/')[0] === sub.class_level; })) return 'คุณไม่ได้รับผิดชอบห้องในชั้นของวิชานี้';
  if (!scope.some(function (r) { return r.split('/')[0] === sub.class_level && access(r) === 'edit'; })) return 'แก้ได้เฉพาะครูผู้สอนของวิชานี้';
  readTable_('students').forEach(function (s) { students[s.student_id] = s; });
  var other = Object.keys(recs).some(function (id) { return hadScores_(recs[id]) && (!students[id] || !inScope_(scope, students[id]) || access(students[id].class_level + '/' + students[id].room) !== 'edit'); });
  return other ? 'วิชานี้มีคะแนนของห้องอื่นแล้ว กรุณาให้ผู้ดูแลระบบเป็นผู้แก้สัดส่วนและรายการคะแนน' : '';
}

function roomStudents_(ctx, args) {
  var scope = scopeOf_(ctx.user), room = args.class_level + '/' + args.room;
  if (scope !== null && scope.indexOf(room) < 0) throw userError_('คุณไม่ได้รับผิดชอบห้อง ' + room);
  return readTable_('students').filter(function (s) { return s.class_level === args.class_level && s.room === String(args.room); })
    .sort(function (a, b) { return a.student_id < b.student_id ? -1 : 1; });
}

function apiBookLoad_(args, ctx) {
  var sub = findSubject_(args), plan = planOf_(sub), recs = recordsOf_(sub), defs = qualityDefs_(), direct = false;
  var inRoom = roomStudents_(ctx, args);
  requireSubject_(ctx, sub, args.class_level + '/' + args.room, 'read');
  var list = inRoom.filter(function (s) { return s.status === STUDENT_STATUS[0] || recs[s.student_id]; });
  var stats = attendStats_(attendRows_(args.class_level, args.room, sub.subject_code, sub.semester, sub.academic_year), list);
  var g = {};
  readTable_('grades').forEach(function (r) {
    if (subjectKey_(r) !== subjectKey_(sub)) return;
    g[r.student_id] = r;
    if (!recs[r.student_id] || !hadScores_(recs[r.student_id])) direct = true;
  });
  var rows = list.map(function (s) {
    var r = recs[s.student_id] || blankRecord_(sub, s.student_id), auto = {};
    plan.indicators.forEach(function (i) { auto[i.id] = indicatorResult_(plan, { scores: r.scores, inds: {} }, i); });
    return { student_id: s.student_id, name: fullName_(s), scores: r.scores, inds: r.inds, inds_auto: auto, grade_manual: r.grade_manual,
      character: qualityList_(r.character, defs.character.items.length), reading: qualityList_(r.reading, defs.reading.items.length),
      competency: qualityList_(r.competency, defs.competency.items.length), saved_grade: g[s.student_id] ? g[s.student_id].grade : '',
      attend: stats[s.student_id] };
  });
  delete sub._row;
  return { subject: sub, plan: { weights: plan.weights, rounding: plan.rounding, items: plan.items, indicators: plan.indicators, exists: !!plan.row },
    rows: rows, defs: defs, direct_grades: direct, plan_locked: planEditError_(ctx, sub, recs) };
}

/** บันทึกตัวชี้วัด สัดส่วน และรายการคะแนนย่อย แล้วคำนวณเกรดใหม่ให้ทุกคนที่มีคะแนนย่อย */
function apiPlanSave_(args, ctx) {
  var sub = findSubject_(args), old = planOf_(sub), recs = recordsOf_(sub), err = planEditError_(ctx, sub, recs);
  if (err) throw userError_(err);
  var next = old.next, known = {}, w = {}, sum = 0;
  old.items.concat(old.indicators).forEach(function (x) { known[x.id] = true; });
  // รหัสใหม่ไม่ซ้ำกับที่เคยลบไป คะแนนเก่าจึงไม่หลุดมาอยู่ในรายการใหม่
  var map = {};
  function idFor(x, prefix) { var id = known[x.id] ? x.id : prefix + (next++); map[String(x.id)] = id; delete known[id]; return id; }

  CATS.forEach(function (c) {
    w[c] = Number((args.weights || {})[c]);
    if (!(w[c] >= 0 && w[c] <= 100)) throw userError_('สัดส่วนคะแนนต้องอยู่ระหว่าง 0–100');
    sum += w[c];
  });
  if (Math.abs(sum - 100) > 0.001) throw userError_('สัดส่วนคะแนนรวมกันต้องได้ 100 (ตอนนี้ได้ ' + sum + ')');
  var inds = (args.indicators || []).map(function (x) {
    var o = { id: idFor(x, 'd'), code: text_(x.code, 40), name: text_(x.name, 400), type: oneOf_(x.type, IND_TYPES, 'ประเภทตัวชี้วัด') };
    if (!o.code) throw userError_('กรุณากรอกรหัสตัวชี้วัดให้ครบ');
    return o;
  });
  var codes = inds.map(function (i) { return i.code; });
  codes.forEach(function (c, i) { if (codes.indexOf(c) !== i) throw userError_('รหัสตัวชี้วัดซ้ำ: ' + c); });
  var valid = {};
  inds.forEach(function (i) { valid[i.id] = true; });
  var items = (args.items || []).map(function (x) {
    var o = { id: idFor(x, 's'), cat: oneOf_(x.cat, CATS, 'ช่วงคะแนน'), name: text_(x.name, 100), full: Number(x.full),
      inds: (x.inds || []).map(function (i) { return map[String(i)]; }).filter(function (i) { return valid[i]; }) };
    if (!o.name) throw userError_('กรุณากรอกชื่อรายการคะแนนให้ครบ');
    if (!(o.full > 0 && o.full <= 1000)) throw userError_('คะแนนเต็มของ "' + o.name + '" ต้องมากกว่า 0');
    if (w[o.cat] === 0) throw userError_('"' + o.name + '" อยู่ในช่วงที่สัดส่วนเป็น 0');
    return o;
  });

  var plan = { weights: w, rounding: oneOf_(args.rounding, ['FLOOR', 'DECIMAL'], 'วิธีปัดคะแนน'), items: items, indicators: inds };
  var had = {}, list = Object.keys(recs).map(function (id) { return recs[id]; });
  list.forEach(function (r) {
    had[r.student_id] = hadScores_(r);
    var s = {}, d = {};
    items.forEach(function (it) {
      var v = r.scores[it.id];
      if (v === undefined) return;
      if (Number(v) > it.full) throw userError_('ลดคะแนนเต็มของ "' + it.name + '" ไม่ได้ เพราะรหัส ' + r.student_id + ' ได้ ' + v + ' คะแนน');
      s[it.id] = v;
    });
    inds.forEach(function (i) { if (r.inds[i.id]) d[i.id] = r.inds[i.id]; });
    r.scores = s; r.inds = d;
  });
  var row = old.row || { subject_code: sub.subject_code, semester: sub.semester, academic_year: sub.academic_year };
  row.w_before = w.before; row.w_mid = w.mid; row.w_after = w.after; row.w_final = w.final;
  row.rounding = plan.rounding; row.next_id = next;
  row.items_json = JSON.stringify(items); row.indicators_json = JSON.stringify(inds);
  if (row.items_json.length > 49000 || row.indicators_json.length > 49000) throw userError_('ตัวชี้วัดหรือรายการคะแนนยาวเกินไป กรุณาย่อข้อความ');
  if (old.row) updateRow_('subject_plan', row._row, row); else appendRows_('subject_plan', [row]);
  saveRecords_(list);
  syncGrades_(sub, plan, list, had);
  audit_(ctx.user, 'แก้ไขตัวชี้วัด/สัดส่วนคะแนน', sub.subject_code + ' ' + sub.semester + '/' + sub.academic_year,
    'สัดส่วน ' + CATS.map(function (c) { return w[c]; }).join(':') + ' รายการคะแนน ' + items.length + ' ตัวชี้วัด ' + inds.length);
  return { fresh: fresh_(apiBookLoad_, args, ctx) };
}

/**
 * บันทึกข้อมูลรายคน part: scores = คะแนนย่อย+ผลที่ระบุเอง, inds = ผลตัวชี้วัด,
 * character / reading / competency = ผลประเมิน 0–3 รายข้อ
 */
function apiBookSave_(args, ctx) {
  var sub = findSubject_(args), plan = planOf_(sub), recs = recordsOf_(sub), defs = qualityDefs_();
  var part = oneOf_(args.part, ['scores', 'inds', 'character', 'reading', 'competency'], 'ประเภทข้อมูล');
  var scope = scopeOf_(ctx.user), students = {}, had = {}, seen = {}, log = [], access = subjectAccess_(ctx.user, sub);
  if (part === 'scores' && !plan.items.length) throw userError_('ยังไม่มีรายการคะแนนย่อย กรุณากำหนดในแท็บสัดส่วนคะแนนก่อน');
  readTable_('students').forEach(function (s) { students[s.student_id] = s; });
  var list = (args.rows || []).map(function (x) {
    var id = String(x.student_id || ''), st = students[id];
    if (!st || seen[id]) throw userError_('ข้อมูลนักเรียนไม่ถูกต้อง: ' + id);
    seen[id] = true;
    if (!inScope_(scope, st)) throw userError_('นักเรียนรหัส ' + id + ' ไม่อยู่ในห้องที่คุณรับผิดชอบ');
    if (access(st.class_level + '/' + st.room) !== 'edit') requireSubject_(ctx, sub, st.class_level + '/' + st.room, 'edit');
    var r = recs[id] || blankRecord_(sub, id), before;
    had[id] = hadScores_(r);
    if (part === 'scores') {
      before = computeScore_(plan, r).grade;
      r.scores = {};
      plan.items.forEach(function (it) {
        var v = (x.scores || {})[it.id];
        if (v === undefined || v === null || String(v).trim() === '') return;
        var n = Number(v);
        if (isNaN(n) || n < 0 || n > it.full) throw userError_('"' + it.name + '" ของรหัส ' + id + ' ต้องอยู่ระหว่าง 0–' + it.full);
        r.scores[it.id] = Math.round(n * 100) / 100;
      });
      r.grade_manual = x.grade_manual ? oneOf_(String(x.grade_manual), GRADE_VALUES, 'ผลการเรียนของรหัส ' + id + ' ') : '';
      log.push(id + ':' + (before || '-') + '→' + (computeScore_(plan, r).grade || '-'));
    } else if (part === 'inds') {
      r.inds = {};
      plan.indicators.forEach(function (i) { var v = (x.inds || {})[i.id]; if (v) r.inds[i.id] = oneOf_(v, ['ผ', 'มผ'], 'ผลตัวชี้วัดของรหัส ' + id + ' '); });
      log.push(id);
    } else {
      var vals = defs[part].items.map(function (n, i) {
        var v = String((x.values || [])[i] === undefined || x.values[i] === null ? '' : x.values[i]).trim();
        return v === '' ? '' : oneOf_(v, ['0', '1', '2', '3'], defs[part].label + 'ของรหัส ' + id + ' ');
      });
      r[part] = vals.join('') === '' ? '' : vals.join(',');
      log.push(id);
    }
    return r;
  });
  if (!list.length) throw userError_('ไม่มีรายการที่เปลี่ยนแปลง');
  saveRecords_(list);
  if (part === 'scores') syncGrades_(sub, plan, list, had);
  audit_(ctx.user, 'บันทึก' + (part === 'scores' ? 'คะแนนย่อย' : part === 'inds' ? 'ผลตัวชี้วัด' : defs[part].label),
    sub.subject_code + ' ' + sub.semester + '/' + sub.academic_year, log.join(', ').slice(0, 5000));
  return { saved: list.length, fresh: fresh_(apiBookLoad_, args, ctx) };
}

/** สรุปผลประเมินระดับภาคเรียนจากทุกรายวิชา: ฐานนิยมของผลรายวิชา คืน {id: {character:'ดี', ...}} */
function qualityFromSubjects_(semester, year) {
  var defs = qualityDefs_(), by = {}, out = {};
  readTable_('subject_scores').forEach(function (r) {
    if (r.semester !== semester || r.academic_year !== year) return;
    var o = by[r.student_id] = by[r.student_id] || {};
    Object.keys(defs).forEach(function (k) {
      var m = modeHigh_(qualityList_(r[k], defs[k].items.length));
      if (m !== '') (o[k] = o[k] || []).push(m);
    });
  });
  Object.keys(by).forEach(function (id) {
    out[id] = {};
    Object.keys(by[id]).forEach(function (k) { out[id][k] = defs[k].levels[modeHigh_(by[id][k])]; });
  });
  return out;
}

// ---------------- เวลาเรียน (subject_code ว่าง = เวลาเรียนรายวันของห้อง) ----------------
var ATTEND_MARKS = ['ป่วย', 'ลา', 'ขาด', 'ไม่นับ'];   // ไม่ระบุ = มาเรียน

function attendRows_(level, room, code, semester, year) {
  return readTable_('attendance').filter(function (r) {
    return r.class_level === level && r.room === String(room) && r.subject_code === (code || '') && r.semester === semester && r.academic_year === year;
  }).map(function (r) { r.date = normalizeDate_(r.date); r.marks = parseJson_(r.marks_json, {}); r.hours = Number(r.hours) || 1; return r; })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
}

function attendStats_(sessions, students) {
  var out = {};
  students.forEach(function (s) {
    var o = { full: 0, present: 0, sick: 0, leave: 0, absent: 0, percent: '' };
    sessions.forEach(function (x) {
      var m = x.marks[s.student_id];
      if (m === 'ไม่นับ') return;
      o.full += x.hours;
      if (m === 'ป่วย') o.sick += x.hours; else if (m === 'ลา') o.leave += x.hours; else if (m === 'ขาด') o.absent += x.hours; else o.present += x.hours;
    });
    if (o.full) o.percent = (Math.floor(o.present / o.full * 10000 + 1e-9) / 100).toFixed(2);
    out[s.student_id] = o;
  });
  return out;
}

function attendKey_(args) {
  var k = { subject_code: String(args.subject_code || ''), semester: String(args.semester || ''), academic_year: String(args.academic_year || '') };
  checkTerm_(k);
  if (k.subject_code) findSubject_(k);
  k.class_level = oneOf_(args.class_level, CLASS_LEVELS, 'ชั้น'); k.room = String(args.room || '');
  return k;
}

function apiAttendLoad_(args, ctx) {
  var k = attendKey_(args), all = roomStudents_(ctx, k), sessions = attendRows_(k.class_level, k.room, k.subject_code, k.semester, k.academic_year);
  if (k.subject_code) requireSubject_(ctx, k, k.class_level + '/' + k.room, 'read');
  var list = all.filter(function (s) { return s.status === STUDENT_STATUS[0]; }), stats = attendStats_(sessions, list);
  return { sessions: sessions.map(function (s) { return { date: s.date, hours: s.hours, marks: s.marks }; }),
    rows: list.map(function (s) { return { student_id: s.student_id, name: fullName_(s), stats: stats[s.student_id] }; }), marks: ATTEND_MARKS, today: todayText_(),
    schedule: k.subject_code ? publicSchedule_(k) : null, link: attendLink_(k, ctx.user) };
}

/**
 * เชื่อมเวลาเรียนรายวันกับรายวิชา ใช้แสดงและเติมค่าให้หน้าเว็บเท่านั้น ไม่แก้ข้อมูลที่บันทึกแล้ว
 * หน้ารายวิชา: {วันที่: {marks}} จากรายวัน
 * หน้ารายวัน: {วันที่: {n: จำนวนวิชาที่เช็กแล้ว, by: {รหัสนักเรียน: [[รหัสวิชา, สถานะ]]}}} เฉพาะครูประจำชั้นและผู้ที่เห็นทุกห้อง
 */
function attendLink_(k, user) {
  var out = {}, room = k.class_level + '/' + k.room;
  if (!k.subject_code && user.role === ROLES.TEACHER && homeroomKeys_(user).indexOf(room) < 0) return out;
  readTable_('attendance').forEach(function (r) {
    if (r.class_level !== k.class_level || r.room !== k.room || r.semester !== k.semester || r.academic_year !== k.academic_year) return;
    if (!!r.subject_code === !!k.subject_code) return;
    var date = normalizeDate_(r.date), marks = parseJson_(r.marks_json, {});
    if (k.subject_code) { out[date] = { marks: marks }; return; }
    var o = out[date] = out[date] || { n: 0, by: {} };
    o.n++;
    Object.keys(marks).forEach(function (id) { (o.by[id] = o.by[id] || []).push([r.subject_code, marks[id]]); });
  });
  return out;
}

function publicSchedule_(k) { var s = scheduleOf_(k); delete s.row; return s; }

function apiAttendSave_(args, ctx) {
  var k = attendKey_(args), ids = {}, date = normalizeDate_(args.date), hours = k.subject_code ? Number(args.hours) : 1;
  roomStudents_(ctx, k).forEach(function (s) { ids[s.student_id] = true; });
  if (k.subject_code) requireSubject_(ctx, k, k.class_level + '/' + k.room, 'edit');
  if (!Object.keys(ids).length) throw userError_('ไม่มีนักเรียนในห้องนี้');
  if (!date || date > todayText_()) throw userError_('วันที่ไม่ถูกต้อง หรือเป็นวันในอนาคต');
  if (!(hours >= 0.5 && hours <= 10)) throw userError_('จำนวนชั่วโมงต้องอยู่ระหว่าง 0.5–10');
  var old = attendRows_(k.class_level, k.room, k.subject_code, k.semester, k.academic_year).filter(function (r) { return r.date === date; })[0];
  var marks = {}, inMarks = args.marks || {};
  // คงเครื่องหมายของนักเรียนที่ย้ายออกจากห้องไปแล้วไว้ตามเดิม
  if (old) Object.keys(old.marks).forEach(function (id) { if (!ids[id]) marks[id] = old.marks[id]; });
  Object.keys(inMarks).forEach(function (id) {
    if (!ids[id]) throw userError_('นักเรียนรหัส ' + id + ' ไม่อยู่ในห้องนี้');
    if (inMarks[id]) marks[id] = oneOf_(inMarks[id], ATTEND_MARKS, 'สถานะเวลาเรียนของรหัส ' + id + ' ');
  });
  var row = old || { subject_code: k.subject_code, semester: k.semester, academic_year: k.academic_year, class_level: k.class_level, room: k.room };
  row.date = date; row.hours = hours; row.marks_json = JSON.stringify(marks); row.recorded_by = ctx.user.username;
  if (old) updateRow_('attendance', old._row, row); else appendRows_('attendance', [row]);
  audit_(ctx.user, 'บันทึกเวลาเรียน', (k.subject_code || 'รายวัน') + ' ' + k.class_level + '/' + k.room, date + ' ' +
    Object.keys(marks).map(function (id) { return id + ':' + marks[id]; }).join(', ').slice(0, 4000));
  return { fresh: fresh_(apiAttendLoad_, args, ctx) };
}

function apiAttendDelete_(args, ctx) {
  var k = attendKey_(args);
  roomStudents_(ctx, k);
  if (k.subject_code) requireSubject_(ctx, k, k.class_level + '/' + k.room, 'edit');
  var old = attendRows_(k.class_level, k.room, k.subject_code, k.semester, k.academic_year).filter(function (r) { return r.date === normalizeDate_(args.date); })[0];
  if (!old) throw userError_('ไม่พบเวลาเรียนของวันที่เลือก');
  deleteRow_('attendance', old._row);
  audit_(ctx.user, 'ลบเวลาเรียน', (k.subject_code || 'รายวัน') + ' ' + k.class_level + '/' + k.room, old.date + ' ' + old.marks_json.slice(0, 4000));
  return { fresh: fresh_(apiAttendLoad_, args, ctx) };
}

// ---------------- พิมพ์ ปพ.5 (สมุดบันทึกผลรายวิชาของครูผู้สอน) ----------------
/** ข้อมูลทั้งเล่มของวิชาและห้องที่เลือก คะแนนสรุปใช้ค่าที่บันทึกในชีต grades จึงตรงกับ ปพ.6 */
function apiBookReport_(args, ctx) {
  var b = apiBookLoad_(args, ctx), st = getSettings_(), school = getSchool_(), g = {};
  readTable_('grades').forEach(function (r) { if (subjectKey_(r) === subjectKey_(b.subject)) g[r.student_id] = r; });
  b.rows.forEach(function (r) {
    var x = g[r.student_id] || {};
    r.result = { during: x.midterm_score || '', final: x.final_score || '', total: x.total_score || '', grade: x.grade || '' };
  });
  b.sessions = attendRows_(args.class_level, args.room, b.subject.subject_code, b.subject.semester, b.subject.academic_year)
    .map(function (s) { return { date: s.date, hours: s.hours, marks: s.marks }; });
  b.school = { name: school.school_name, affiliation: st.affiliation, address: school.school_address, province: school.province,
    logo: safeLogo_(school.logo_url), director: school.director_name, academic_head: st.academic_head_name };
  b.teachers = subjectTeachers_(b.subject, args.class_level + '/' + args.room);
  b.homeroom = homeroomTeachers_(args.class_level, args.room);
  b.schedule = publicSchedule_({ subject_code: b.subject.subject_code, semester: b.subject.semester, academic_year: b.subject.academic_year, class_level: args.class_level, room: args.room });
  b.today = todayText_();
  b.grade_values = GRADE_VALUES;
  return b;
}

/** จดประวัติเมื่อครูสั่งพิมพ์ */
function apiBookPrinted_(args, ctx) {
  var sub = findSubject_(args);
  roomStudents_(ctx, args);
  requireSubject_(ctx, sub, args.class_level + '/' + args.room, 'read');
  audit_(ctx.user, 'พิมพ์ ปพ.5', sub.subject_code + ' ' + sub.semester + '/' + sub.academic_year, args.class_level + '/' + args.room);
  return true;
}

// ---------------- วันเรียนของรายวิชา (แยกตามห้อง เพราะแต่ละห้องเรียนคนละวัน) ----------------
/** days เก็บเป็น "วัน:ชั่วโมง" เช่น 1:1,3:2 คือ จันทร์ 1 ชม. พุธ 2 ชม. (0 = อาทิตย์ … 6 = เสาร์) */
function scheduleOf_(k) {
  var term = readTable_('class_schedule').filter(function (r) { return r.semester === k.semester && r.academic_year === k.academic_year; });
  var row = term.filter(function (r) { return r.subject_code === k.subject_code && r.class_level === k.class_level && r.room === String(k.room); })[0];
  // ยังไม่เคยตั้ง: แนะนำวันเปิด/ปิดภาคที่กรอกไว้ล่าสุดในภาคเรียนเดียวกัน
  var from = row || term[term.length - 1] || {}, days = {};
  (row ? row.days : '').split(',').forEach(function (p) { var a = p.split(':'); if (a.length === 2) days[a[0]] = Number(a[1]); });
  return { row: row || null, exists: !!row, days: days, start_date: normalizeDate_(from.start_date), end_date: normalizeDate_(from.end_date),
    skip_dates: row && row.skip_dates ? row.skip_dates.split(',') : [] };
}

function apiScheduleSave_(args, ctx) {
  var k = attendKey_(args);
  if (!k.subject_code) throw userError_('กรุณาเลือกรายวิชา');
  roomStudents_(ctx, k);
  requireSubject_(ctx, k, k.class_level + '/' + k.room, 'edit');
  var start = normalizeDate_(args.start_date), end = normalizeDate_(args.end_date), inDays = args.days || {}, days = [];
  if (!start || !end) throw userError_('กรุณาระบุวันเริ่มและวันสิ้นสุดการเรียน');
  if (end < start || (new Date(end) - new Date(start)) / 86400000 > 300) throw userError_('วันสิ้นสุดต้องอยู่หลังวันเริ่ม และห่างกันไม่เกิน 300 วัน');
  ['0', '1', '2', '3', '4', '5', '6'].forEach(function (d) {
    if (inDays[d] === undefined || inDays[d] === null || inDays[d] === '') return;
    var h = Number(inDays[d]);
    if (!(h >= 0.5 && h <= 10)) throw userError_('จำนวนชั่วโมงต้องอยู่ระหว่าง 0.5–10');
    days.push(d + ':' + h);
  });
  if (!days.length) throw userError_('กรุณาเลือกวันเรียนอย่างน้อย 1 วัน');
  var skip = {};
  (args.skip_dates || []).forEach(function (d) { d = normalizeDate_(d); if (d && d >= start && d <= end) skip[d] = true; });
  var old = scheduleOf_(k).row, row = old || { subject_code: k.subject_code, semester: k.semester, academic_year: k.academic_year, class_level: k.class_level, room: k.room };
  row.days = days.join(','); row.start_date = start; row.end_date = end; row.skip_dates = Object.keys(skip).sort().join(',');
  if (old) updateRow_('class_schedule', old._row, row); else appendRows_('class_schedule', [row]);
  audit_(ctx.user, 'กำหนดวันเรียน', k.subject_code + ' ' + k.class_level + '/' + k.room, row.days + ' ' + start + ' ถึง ' + end + (row.skip_dates ? ' งด ' + row.skip_dates : ''));
  return { fresh: fresh_(apiAttendLoad_, args, ctx) };
}

/** วันเรียนตามที่กำหนด ตั้งแต่วันแรกถึงวันนี้ ไม่รวมวันที่งด คืน [{date, hours}] */
function classDates_(sc) {
  var out = [], today = todayText_();
  if (!sc.exists || !sc.start_date || !sc.end_date) return out;
  for (var t = new Date(sc.start_date + 'T00:00:00Z'), n = 0; n < 310; n++, t.setUTCDate(t.getUTCDate() + 1)) {
    var iso = t.toISOString().slice(0, 10), h = sc.days[t.getUTCDay()];
    if (iso > sc.end_date || iso > today) break;
    if (h && sc.skip_dates.indexOf(iso) < 0) out.push({ date: iso, hours: h });
  }
  return out;
}

/** ดึงเวลาเรียนรายวันของครูประจำชั้นมาเป็นเวลาเรียนรายวิชา เฉพาะวันเรียนที่ยังไม่บันทึก */
function apiAttendPull_(args, ctx) {
  var k = attendKey_(args), daily = {}, saved = {}, add = [], missing = 0;
  if (!k.subject_code) throw userError_('กรุณาเลือกรายวิชา');
  roomStudents_(ctx, k);
  requireSubject_(ctx, k, k.class_level + '/' + k.room, 'edit');
  var sc = scheduleOf_(k);
  if (!sc.exists) throw userError_('กรุณากำหนดวันเรียนของรายวิชาก่อนดึงข้อมูล');
  attendRows_(k.class_level, k.room, '', k.semester, k.academic_year).forEach(function (r) { daily[r.date] = r.marks; });
  attendRows_(k.class_level, k.room, k.subject_code, k.semester, k.academic_year).forEach(function (r) { saved[r.date] = true; });
  classDates_(sc).forEach(function (x) {
    if (saved[x.date]) return;
    if (!daily[x.date]) { missing++; return; }
    add.push({ subject_code: k.subject_code, semester: k.semester, academic_year: k.academic_year, class_level: k.class_level, room: k.room,
      date: x.date, hours: x.hours, marks_json: JSON.stringify(daily[x.date]), recorded_by: ctx.user.username });
  });
  if (!add.length) throw userError_('ไม่มีวันเรียนที่ดึงได้ ' + (missing ? 'ครูประจำชั้นยังไม่ได้เช็กรายวันอีก ' + missing + ' วัน' : 'บันทึกครบทุกวันเรียนแล้ว'));
  appendRows_('attendance', add);
  audit_(ctx.user, 'ดึงเวลาเรียนจากรายวัน', k.subject_code + ' ' + k.class_level + '/' + k.room, add.map(function (r) { return r.date; }).join(', '));
  return { added: add.length, missing: missing, fresh: fresh_(apiAttendLoad_, args, ctx) };
}
