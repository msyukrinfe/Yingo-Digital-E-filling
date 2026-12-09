import { describe, it, expect } from 'vitest';
import {
  BatchAllocateSchema,
  InboundCreateSchema,
  TaskCreateSchema,
  UserRegistrationSchema,
  containsClassifiedWarning,
} from '../../src/schemas/saraban.schemas';

describe('Zod Saraban schemas & classified data warning', () => {
  it('validates valid user registration payload', () => {
    const res = UserRegistrationSchema.safeParse({
      prefix: 'นาย',
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      email: 'somchai@example.go.th',
      position: 'ครู กศน.ตำบล',
      departmentId: 'dept_nonformal',
      phone: '073-491000',
    });
    expect(res.success).toBe(true);
  });

  it('rejects path-traversal or invalid departmentId', () => {
    const res = UserRegistrationSchema.safeParse({
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      email: 'somchai@example.go.th',
      position: 'ครู',
      departmentId: '../admin',
    });
    expect(res.success).toBe(false);
  });

  it('validates inbound creation and rejects empty subject', () => {
    const invalid = InboundCreateSchema.safeParse({
      sourceDocNumber: 'ศธ 0400/123',
      documentDate: '2026-12-08',
      receivedDate: '2026-12-08',
      senderOrg: 'สกร.จังหวัดนราธิวาส',
      subject: '',
      priority: 'NORMAL',
      departmentId: 'dept_admin',
    });
    expect(invalid.success).toBe(false);
  });

  it('enforces batch allocation upper bound of 2000 items', () => {
    expect(
      BatchAllocateSchema.safeParse({
        category: 'DIPLOMA',
        projectName: 'โครงการส่งเสริมอาชีพ',
        quantity: 2001,
        issuedDate: '2026-12-08',
        departmentId: 'dept_admin',
      }).success
    ).toBe(false);

    expect(
      BatchAllocateSchema.safeParse({
        category: 'AWARD',
        projectName: 'โครงการอ่านสร้างสุข',
        quantity: 50,
        issuedDate: '2026-12-08',
        departmentId: 'dept_admin',
      }).success
    ).toBe(true);
  });

  it('requires at least one assignee in TaskCreateSchema', () => {
    const res = TaskCreateSchema.safeParse({
      taskTitle: 'สรุปรายงานประจำเดือน',
      directorInstruction: 'ดำเนินการภายในกำหนด',
      primaryAssigneeUid: 'user_1',
      assignedToUids: [],
      departmentId: 'dept_admin',
      priority: 'URGENT',
      dueDate: '2026-12-15',
    });
    expect(res.success).toBe(false);
  });

  it('detects classified keywords to warn users against uploading restricted documents', () => {
    expect(containsClassifiedWarning('หนังสือด่วนที่สุด ชั้นความลับ ลับมาก')).toBe(true);
    expect(containsClassifiedWarning('Top Secret Memorandum')).toBe(true);
    expect(containsClassifiedWarning('แจ้งกำหนดการประชุมประจำเดือน')).toBe(false);
  });
});
