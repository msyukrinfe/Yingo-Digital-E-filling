import { z } from 'zod';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const PriorityLevelSchema = z.enum(['NORMAL', 'URGENT', 'VERY_URGENT', 'MOST_URGENT']);

export const UserRegistrationSchema = z.object({
  prefix: z.string().trim().max(40, 'คำนำหน้าชื่อต้องไม่เกิน 40 ตัวอักษร').optional().default(''),
  firstName: z.string().trim().min(1, 'กรุณากรอกชื่อ').max(100, 'ชื่อต้องไม่เกิน 100 ตัวอักษร'),
  lastName: z.string().trim().min(1, 'กรุณากรอกนามสกุล').max(100, 'นามสกุลต้องไม่เกิน 100 ตัวอักษร'),
  email: z.string().trim().email('รูปแบบอีเมลไม่ถูกต้อง').max(200),
  password: z.string().min(8, 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร').max(128).optional(),
  position: z.string().trim().min(1, 'กรุณากรอกตำแหน่ง').max(150),
  departmentId: z.string().trim().min(1, 'กรุณาเลือกกลุ่มงาน').max(128).regex(ID_PATTERN, 'รหัสกลุ่มงานไม่ถูกต้อง'),
  phone: z.string().trim().max(30, 'เบอร์โทรศัพท์ต้องไม่เกิน 30 ตัวอักษร').optional().default(''),
});

export const InboundCreateSchema = z.object({
  sourceDocNumber: z.string().trim().min(1, 'กรุณากรอกเลขที่หนังสือต้นทาง').max(120),
  documentDate: z.string().trim().min(8, 'กรุณาระบุวันที่ลงหนังสือ').max(20),
  receivedDate: z.string().trim().min(8, 'กรุณาระบุวันที่รับจริง').max(32),
  senderOrg: z.string().trim().min(1, 'กรุณากรอกหน่วยงานผู้ส่ง').max(250),
  recipientName: z.string().trim().max(200).optional().default('ผู้อำนวยการ สกร.ระดับอำเภอยี่งอ'),
  subject: z.string().trim().min(1, 'กรุณากรอกเรื่อง').max(500),
  priority: PriorityLevelSchema,
  channel: z.string().trim().max(80).optional().default('สารบรรณอิเล็กทรอนิกส์'),
  documentType: z.string().trim().max(100).optional().default('หนังสือภายนอก'),
  departmentId: z.string().trim().min(1, 'กรุณาเลือกกลุ่มงาน').max(128),
  remarks: z.string().trim().max(1000).optional().default(''),
  manualNumber: z.number().int().positive().optional(),
  manualReason: z.string().trim().max(500).optional(),
});

export const OutboundCreateSchema = z.object({
  documentDate: z.string().trim().min(8, 'กรุณาระบุวันที่ลงหนังสือ').max(20),
  subject: z.string().trim().min(1, 'กรุณากรอกเรื่อง').max(500),
  from: z.string().trim().min(1, 'กรุณากรอกผู้ส่ง/ส่วนราชการ').max(200),
  to: z.string().trim().min(1, 'กรุณากรอกถึง/ผู้รับ').max(250),
  departmentId: z.string().trim().min(1, 'กรุณาเลือกกลุ่มงาน').max(128),
  relatedInboundId: z.string().trim().max(128).optional(),
  remarks: z.string().trim().max(1000).optional().default(''),
  manualNumber: z.number().int().positive().optional(),
  manualReason: z.string().trim().max(500).optional(),
});

export const OrderCreateSchema = z.object({
  orderDate: z.string().trim().min(8, 'กรุณาระบุวันที่คำสั่ง').max(20),
  title: z.string().trim().min(1, 'กรุณากรอกชื่อเรื่องคำสั่ง').max(500),
  departmentId: z.string().trim().min(1, 'กรุณาเลือกกลุ่มงาน').max(128),
  amendsOrderId: z.string().trim().max(128).optional(),
  remarks: z.string().trim().max(1000).optional().default(''),
  manualNumber: z.number().int().positive().optional(),
  manualReason: z.string().trim().max(500).optional(),
});

export const CertificateCreateSchema = z.object({
  certificateType: z.string().trim().min(1, 'กรุณาเลือกประเภทหนังสือรับรอง').max(150),
  recipientName: z.string().trim().min(1, 'กรุณากรอกชื่อผู้ได้รับการรับรอง').max(200),
  purpose: z.string().trim().min(1, 'กรุณากรอกวัตถุประสงค์').max(500),
  operatorName: z.string().trim().min(1, 'กรุณากรอกชื่อผู้ดำเนินการ').max(200),
  signerName: z.string().trim().min(1, 'กรุณากรอกชื่อผู้ลงนาม').max(200),
  documentDate: z.string().trim().min(8, 'กรุณาระบุวันที่ออกหนังสือ').max(20),
  departmentId: z.string().trim().min(1, 'กรุณาเลือกกลุ่มงาน').max(128),
  remarks: z.string().trim().max(1000).optional().default(''),
});

export const BatchAllocateSchema = z.object({
  category: z.enum(['DIPLOMA', 'AWARD']),
  projectName: z.string().trim().min(1, 'กรุณากรอกชื่อโครงการหรือกิจกรรม').max(300),
  courseName: z.string().trim().max(300).optional().default(''),
  recipientGroup: z.string().trim().max(200).optional().default(''),
  quantity: z.number().int().min(1, 'จำนวนต้องอย่างน้อย 1 ฉบับ').max(2000, 'ขอได้สูงสุดครั้งละ 2,000 ฉบับ'),
  issuedDate: z.string().trim().min(8, 'กรุณาระบุวันที่ออก').max(20),
  departmentId: z.string().trim().min(1, 'กรุณาเลือกกลุ่มงาน').max(128),
});

export const TaskCreateSchema = z.object({
  relatedInboundId: z.string().trim().max(128).optional(),
  relatedInboundNumber: z.string().trim().max(80).optional(),
  taskTitle: z.string().trim().min(1, 'กรุณากรอกชื่องาน').max(300),
  directorInstruction: z.string().trim().min(1, 'กรุณากรอกข้อสั่งการ').max(1500),
  primaryAssigneeUid: z.string().trim().min(1, 'กรุณาเลือกผู้รับผิดชอบหลัก').max(128),
  assignedToUids: z.array(z.string().trim().max(128)).min(1, 'ต้องมีผู้รับผิดชอบอย่างน้อย 1 คน').max(20),
  departmentId: z.string().trim().min(1, 'กรุณาเลือกกลุ่มงาน').max(128),
  priority: PriorityLevelSchema,
  dueDate: z.string().trim().min(8, 'กรุณาระบุวันครบกำหนด').max(20),
});

const CLASSIFIED_KEYWORDS = ['ลับมาก', 'ลับที่สุด', 'ชั้นความลับ', 'ปกปิดลับ', 'top secret', 'confidential'];

export function containsClassifiedWarning(text: string): boolean {
  const lower = text.toLowerCase();
  return CLASSIFIED_KEYWORDS.some((kw) => lower.includes(kw));
}
