import { db } from "../../db";
import { sql } from "drizzle-orm";
import crypto from "crypto";

export class AttendanceService {
    async createSession(teacherId: string, subjectId?: number, themeId?: number, expiresInMinutes: number = 60) {
        const qrToken = crypto.randomUUID();
        const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000).toISOString();

        const result = await db.execute(sql`
            INSERT INTO thesis.attendance_sessions 
            (teacher_id, subject_id, theme_id, qr_token, created_at, expires_at)
            VALUES (${teacherId}, ${subjectId ?? null}, ${themeId ?? null}, ${qrToken}, now(), ${expiresAt})
            RETURNING *
        `);

        return result[0];
    }

    async getSession(sessionId: string) {
        const result = await db.execute(sql`
            SELECT * FROM thesis.attendance_sessions WHERE id = ${sessionId}
        `);
        return result[0] ?? null;
    }

    async getSessionByToken(qrToken: string) {
        const result = await db.execute(sql`
            SELECT * FROM thesis.attendance_sessions WHERE qr_token = ${qrToken}
        `);
        return result[0] ?? null;
    }

    async getSessionSubmissions(sessionId: string) {
        const result = await db.execute(sql`
            SELECT s.*, u.email, u.full_name 
            FROM thesis.attendance_submissions s
            JOIN thesis.users u ON u.id = s.student_id
            WHERE s.session_id = ${sessionId}
            ORDER BY s.created_at DESC
        `);
        return Array.from(result);
    }

    async getTeacherSessions(teacherId: string) {
        const result = await db.execute(sql`
            SELECT s.*, 
            COUNT(sub.id) as total_submissions,
            COUNT(CASE WHEN sub.status = 'approved' THEN 1 END) as approved_count
            FROM thesis.attendance_sessions s
            LEFT JOIN thesis.attendance_submissions sub ON sub.session_id = s.id
            WHERE s.teacher_id = ${teacherId}
            GROUP BY s.id
            ORDER BY s.created_at DESC
        `);
        return result;
    }
}