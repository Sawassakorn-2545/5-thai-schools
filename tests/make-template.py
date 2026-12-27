# สร้างแม่แบบ Excel และไฟล์ src/ScriptsTemplate.html (ใช้ตอนพัฒนาเท่านั้น)
import base64, os
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
F = 'TH Sarabun New'
LEVELS = 'ป.1,ป.2,ป.3,ป.4,ป.5,ป.6,ม.1,ม.2,ม.3,ม.4,ม.5,ม.6'
# (หัวคอลัมน์, จำเป็น, กว้าง, รายการเลือก, คำอธิบาย, ตัวอย่าง)
SHEETS = [
 ('นักเรียน', [
  ('รหัสนักเรียน', 1, 15, None, 'ตัวเลข อักษรอังกฤษ หรือขีด ห้ามซ้ำ', '10001'),
  ('เลขประจำตัวประชาชน', 1, 24, None, '13 หลัก หรือ G ตามด้วย 12 หลัก', '1234567890121'),
  ('คำนำหน้า', 1, 13, 'เด็กชาย,เด็กหญิง,นาย,นางสาว', 'เลือกจากรายการ', 'เด็กชาย'),
  ('ชื่อ', 1, 22, None, 'ไม่ต้องใส่คำนำหน้า', 'สมมติ'),
  ('นามสกุล', 1, 24, None, '', 'ตัวอย่าง'),
  ('เพศ', 0, 10, 'ชาย,หญิง', 'เว้นว่างได้ ระบบดูจากคำนำหน้า', 'ชาย'),
  ('วันเกิด', 1, 16, None, 'วัน/เดือน/ปี พ.ศ. 4 หลัก', '15/04/2554'),
  ('ชั้น', 1, 10, LEVELS, 'เลือกจากรายการ', 'ม.1'),
  ('ห้อง', 1, 10, None, 'เฉพาะเลขห้อง', '1'),
  ('สถานะ', 0, 17, 'กำลังศึกษา,พักการเรียน,จบการศึกษา,ย้าย/ลาออก', 'เว้นว่าง = กำลังศึกษา', 'กำลังศึกษา')]),
 ('รายวิชา', [
  ('รหัสวิชา', 1, 16, None, 'วิชาเดียวกันคนละภาคเรียน ใส่คนละแถว', 'ค21101'),
  ('ชื่อวิชา', 1, 42, None, '', 'คณิตศาสตร์ 1'),
  ('หน่วยกิต', 1, 12, None, 'มากกว่า 0 ไม่เกิน 20', '1.5'),
  ('ชั้น', 1, 10, LEVELS, 'เลือกจากรายการ', 'ม.1'),
  ('ภาคเรียน', 1, 12, '1,2', '1 หรือ 2', '1'),
  ('ปีการศึกษา', 1, 14, None, 'พ.ศ. 4 หลัก', '2568')]),
 ('ครู', [
  ('ชื่อผู้ใช้', 1, 20, None, 'อังกฤษหรือตัวเลข 3 ตัวขึ้นไป ใช้เข้าสู่ระบบ ห้ามซ้ำ', 'kru.sommut'),
  ('ชื่อ-สกุล', 1, 34, None, 'พร้อมคำนำหน้า ใช้แสดงในช่องลงนาม', 'นางสาวสมมติ ตัวอย่าง'),
  ('ตำแหน่ง', 0, 22, None, 'เว้นว่างได้', 'ครู'),
  ('รหัสผ่านเริ่มต้น', 0, 20, None, 'อย่างน้อย 8 ตัว เว้นว่าง = ระบบตั้งให้และแสดงหลังนำเข้า (แนะนำ)', ''),
  ('ห้องที่รับผิดชอบ', 0, 28, None, 'ห้องที่สอน คั่นด้วยจุลภาค', 'ม.1/1, ม.1/2'),
  ('ครูประจำชั้นห้อง', 0, 20, None, 'ห้องละไม่เกิน 2 คน เว้นว่างถ้าไม่ได้ประจำชั้น', 'ม.1/1')]),
]
green, gold, line = PatternFill('solid', fgColor='0F4C5C'), PatternFill('solid', fgColor='5C7C86'), Side(style='thin', color='C9D3D6')
box = Border(left=line, right=line, top=line, bottom=line)
wb = Workbook(); g = wb.active; g.title = 'คำแนะนำ'; g.sheet_view.showGridLines = False
for c, w in zip('ABCD', (24, 12, 62, 26)): g.column_dimensions[c].width = w
def put(r, vals, **k):
    for i, v in enumerate(vals):
        x = g.cell(r, i + 1, v); x.number_format = '@'
        x.font = Font(name=F, size=k.get('size', 16), bold=k.get('bold', False), color=k.get('color', '1F2D33'))
        x.alignment = Alignment(vertical='center', wrap_text=k.get('wrap', False))
        if k.get('fill'): x.fill = k['fill']
        if k.get('box'): x.border = box
put(1, ['แม่แบบเพิ่มข้อมูลนักเรียน รายวิชา และครู'], size=22, bold=True)
r = 2
for t in ('1. กรอกข้อมูลในแผ่นงาน นักเรียน รายวิชา และครู ตั้งแต่แถวที่ 2 แผ่นไหนไม่ใช้ให้เว้นว่าง',
          '2. หัวคอลัมน์ที่มี * ต้องกรอก ห้ามแก้หรือลบแถวหัวคอลัมน์',
          '3. ถ้าคัดลอกมาจากไฟล์อื่น ให้วางแบบ "ค่าเท่านั้น" (Paste Values)',
          '4. บันทึกไฟล์เป็น .xlsx แล้วเข้าเว็บด้วยบัญชีผู้ดูแลระบบ เปิดเมนู นำเข้าข้อมูล และเลือกไฟล์นี้',
          '5. ระบบตรวจให้ก่อนบันทึก รายการที่มีอยู่แล้วจะข้าม ไม่เขียนทับ',
          'ไฟล์ที่กรอกแล้วมีข้อมูลส่วนบุคคล เก็บให้ปลอดภัยและลบเมื่อนำเข้าเสร็จ'):
    put(r, [t], bold=t.startswith('ไฟล์')); r += 1
for name, cols in SHEETS:
    r += 1; put(r, ['แผ่นงาน ' + name], size=18, bold=True); r += 1
    put(r, ['คอลัมน์', 'ต้องกรอก', 'วิธีกรอก', 'ตัวอย่าง'], bold=True, color='FFFFFF', fill=green, box=True); r += 1
    for c in cols: put(r, [c[0], 'ใช่' if c[1] else '-', c[4], c[5]], box=True, wrap=True); r += 1
    ws = wb.create_sheet(name); ws.freeze_panes = 'A2'; ws.row_dimensions[1].height = 30
    for i, c in enumerate(cols):
        L = ws.cell(1, i + 1).column_letter; d = ws.column_dimensions[L]
        d.width = max(c[2] * 1.15, len(c[0]) * 1.5 + 6); d.number_format = '@'; d.font = Font(name=F, size=16)
        h = ws.cell(1, i + 1, c[0] + (' *' if c[1] else '')); h.font = Font(name=F, size=16, bold=True, color='FFFFFF')
        h.fill = green if c[1] else gold; h.alignment = Alignment(horizontal='center', vertical='center'); h.border = box; h.number_format = '@'
        v = DataValidation(type='list', formula1='"' + c[3] + '"', allow_blank=True) if c[3] else DataValidation(allow_blank=True)
        if c[3]: v.error = 'กรุณาเลือกจากรายการ'; v.errorTitle = c[0]; v.showErrorMessage = True
        v.promptTitle = c[0][:32]; v.prompt = (c[4] + (' เช่น ' + c[5] if c[5] else '')).strip(); v.showInputMessage = True
        ws.add_data_validation(v); v.add(L + '2:' + L + '3000')
    ws.page_setup.orientation = 'landscape'; ws.page_setup.paperSize = 9; ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0; ws.sheet_properties.pageSetUpPr.fitToPage = True; ws.print_title_rows = '1:1'
g.page_setup.paperSize = 9; g.page_setup.fitToWidth = 1; g.page_setup.fitToHeight = 0; g.sheet_properties.pageSetUpPr.fitToPage = True
out = os.path.join(root, 'แม่แบบ', 'แม่แบบเพิ่มข้อมูล.xlsx'); wb.save(out)
b = base64.b64encode(open(out, 'rb').read()).decode()
rows = ',\n'.join("  '" + b[i:i + 150] + "'" for i in range(0, len(b), 150))
open(os.path.join(root, 'src', 'ScriptsTemplate.html'), 'w').write('<script>\n/* ScriptsTemplate.html — ไฟล์แม่แบบ Excel ที่ให้ดาวน์โหลด (สร้างอัตโนมัติ ห้ามแก้ด้วยมือ) */\nvar TEMPLATE_XLSX = [\n' + rows + '\n].join(\'\');\n</script>\n')
print(len(b))
