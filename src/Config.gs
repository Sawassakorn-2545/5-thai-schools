/**
 * Config.gs — ค่าคงที่ของระบบ
 * แก้โครงสร้างชีตที่นี่ที่เดียว (ชื่อคอลัมน์ต้องตรงกับแถวหัวในชีต)
 */
var SYSTEM_BUILD = '2026.12.27-11';      // เพิ่มเลขทุกครั้งที่แก้โค้ด แล้ว Deploy เวอร์ชันใหม่
var DB_NAME = 'PP5_System_DB';
var DOC_FOLDER_NAME = 'PP5_Documents';
var SESSION_SECONDS = 21600;            // อายุการเข้าสู่ระบบ 6 ชั่วโมง (สูงสุดของ CacheService)
var LOGIN_MAX_FAIL = 5;                 // ใส่รหัสผิดเกินนี้จะถูกพักการเข้าใช้
var LOGIN_LOCK_SECONDS = 600;
var HASH_ROUNDS = 300;

/** โครงสร้างชีต: 7 ชีตแรกตรงตามข้อกำหนด ที่เหลือเป็นชีตเสริมของระบบ */
var SCHEMA = {
  users: ['username', 'password_hash', 'role', 'fullname', 'position'],
  school_config: ['school_name', 'school_code', 'school_address', 'logo_url',
    'director_name', 'registrar_name', 'director_signature_url', 'registrar_signature_url',
    'academic_office_no', 'province'],
  students: ['student_id', 'national_id', 'prefix', 'first_name', 'last_name',
    'gender', 'birthdate', 'class_level', 'room', 'status'],
  subjects: ['subject_code', 'subject_name', 'credit', 'class_level', 'semester', 'academic_year'],
  grades: ['student_id', 'subject_code', 'midterm_score', 'final_score', 'total_score',
    'grade', 'credit', 'semester', 'academic_year'],
  gpa_summary: ['student_id', 'semester', 'academic_year', 'total_credit', 'total_point',
    'gpa', 'cumulative_gpa'],
  pp5_document: ['document_no', 'student_id', 'academic_year', 'issue_date', 'remark', 'print_count'],

  // ---------- ชีตเสริม ----------
  settings: ['key', 'value', 'description'],
  // ห้องที่ครูรับผิดชอบ (is_homeroom = 1 คือครูประจำชั้น ชื่อจะไปแสดงในช่องลงนาม)
  user_scope: ['username', 'class_level', 'room', 'is_homeroom'],
  // สำเนาข้อมูล ณ วันออกเอกสาร + ไฟล์ PDF ต้นฉบับ
  document_files: ['document_no', 'snapshot_json', 'pdf_file_id', 'pdf_sha256', 'created_by', 'created_at', 'doc_form'],
  // ผลการประเมินรายภาคเรียน (กิจกรรมพัฒนาผู้เรียน คุณลักษณะฯ การอ่านฯ สมรรถนะ)
  evaluations: ['student_id', 'semester', 'academic_year', 'guidance', 'scout', 'club_name', 'club',
    'social', 'character', 'reading', 'competency'],
  // สมุดรายวิชา: สัดส่วนคะแนน รายการคะแนนย่อย ตัวชี้วัด (1 แถวต่อวิชาต่อภาคเรียน)
  subject_plan: ['subject_code', 'semester', 'academic_year', 'w_before', 'w_mid', 'w_after', 'w_final',
    'rounding', 'next_id', 'items_json', 'indicators_json'],
  // คะแนนย่อยและผลประเมินรายวิชา (1 แถวต่อนักเรียนต่อวิชา)
  subject_scores: ['student_id', 'subject_code', 'semester', 'academic_year', 'scores_json', 'indicators_json',
    'grade_manual', 'character', 'reading', 'competency'],
  // เวลาเรียน (1 แถวต่อครั้งต่อห้อง เก็บเฉพาะคนที่ไม่มา) subject_code ว่าง = รายวัน
  attendance: ['date', 'semester', 'academic_year', 'class_level', 'room', 'subject_code', 'hours', 'marks_json', 'recorded_by'],
  // ครูผู้สอนรายวิชาแต่ละห้อง seq 1 = ผู้ลงนามใน ปพ.5
  subject_teachers: ['subject_code', 'semester', 'academic_year', 'class_level', 'room', 'username', 'seq'],
  // วันเรียนของรายวิชาแต่ละห้อง days = วัน:ชั่วโมง, skip_dates = วันที่ไม่มีเรียน
  class_schedule: ['subject_code', 'semester', 'academic_year', 'class_level', 'room', 'days', 'start_date', 'end_date', 'skip_dates'],
  audit_log: ['timestamp', 'username', 'role', 'action', 'target', 'detail']
};

/** ค่าตั้งต้นของชีต settings */
var DEFAULT_SETTINGS = [
  ['current_academic_year', '2568', 'ปีการศึกษาปัจจุบัน (พ.ศ.)'],
  ['document_title', 'แบบรายงานประจำตัวนักเรียน : ผลการพัฒนาคุณภาพผู้เรียนรายบุคคล (ปพ.6)', 'ชื่อเอกสารที่พิมพ์บนหัวกระดาษ'],
  ['watermark_text', 'เอกสารทางราชการ', 'ข้อความลายน้ำ'],
  ['gpa_rounding', 'TRUNCATE', 'TRUNCATE = ตัดทิ้งเหลือ 2 ตำแหน่ง, ROUND = ปัดเศษ'],
  ['incomplete_policy', 'EXCLUDE', 'การคิด ร/มส ใน GPA: EXCLUDE = ไม่นำมาคิดจนกว่าจะแก้, ZERO = คิดเป็น 0'],
  ['teacher_can_issue', '1', '1 = ครูออกเอกสารของห้องที่รับผิดชอบได้, 0 = เฉพาะผู้ดูแลระบบ'],
  ['affiliation', '', 'สังกัด เช่น สำนักงานเขตพื้นที่การศึกษา... (แสดงในแบบรายภาคเรียน)'],
  ['academic_head_name', '', 'ชื่อหัวหน้างานวิชาการ (เว้นว่าง = ไม่แสดงช่องลงนาม)']
];

var ROLES = { ADMIN: 'Admin', TEACHER: 'Teacher', VIEWER: 'Viewer' };
var CLASS_LEVELS = ['ป.1', 'ป.2', 'ป.3', 'ป.4', 'ป.5', 'ป.6', 'ม.1', 'ม.2', 'ม.3', 'ม.4', 'ม.5', 'ม.6'];
var STUDENT_STATUS = ['กำลังศึกษา', 'พักการเรียน', 'จบการศึกษา', 'ย้าย/ลาออก'];
var GRADE_VALUES = ['4', '3.5', '3', '2.5', '2', '1.5', '1', '0', 'ร', 'มส'];
var PREFIXES = ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว'];
