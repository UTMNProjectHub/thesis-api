import { Elysia, t } from "elysia";
import { authMacro } from "../auth/handlers";
import { roleMacro } from "../roles/macro";
import { AttendanceModel } from "./model";
import { AttendanceService } from "./service";
import { amqpClient } from "../../amqp/client";
import { Client as MinioClient } from "minio";

const ATTENDANCE_QUEUE = "attendance.check.request";

export const attendance = new Elysia({ prefix: "/attendance" })
    .use(authMacro)
    .use(roleMacro)
    .use(AttendanceModel)
    .decorate("attendanceService", new AttendanceService())

    // Преподаватель создаёт сессию с QR-кодом
    .post(
        "/sessions",
        async ({ body, userId, attendanceService }) => {
            const session = await attendanceService.createSession(
                userId,
                body.subjectId,
                body.themeId,
                body.expiresInMinutes,
            );
            return session;
        },
        {
            isTeacher: true,
            body: "createSessionBody",
        },
    )

    // Получить сессию по ID (для отображения QR на фронте)
    .get(
        "/sessions/:id",
        async ({ params: { id }, attendanceService }) => {
            const session = await attendanceService.getSession(id);
            if (!session) throw new Error("Session not found");
            return session;
        },
        { isAuth: true },
    )

    .get(
    "/session-by-token/:token",
    async ({ params: { token }, attendanceService }) => {
        const session = await attendanceService.getSessionByToken(token);
        if (!session) throw new Error("Session not found");
        return session;
    },
    { isAuth: true },
    )

    // Получить все сессии преподавателя
    .get(
        "/sessions",
        async ({ userId, attendanceService }) => {
            return attendanceService.getTeacherSessions(userId);
        },
        { isTeacher: true },
    )

    // Получить список присутствующих в сессии
    .get(
        "/sessions/:id/submissions",
        async ({ params: { id }, attendanceService }) => {
            return attendanceService.getSessionSubmissions(id);
        },
        { isAuth: true },
    )

    // Студент отправляет фото
.post(
    "/submit",
    async ({ body, userId, set }) => {
        try {
            const service = new AttendanceService();
            
            const sessionId = (body as any).sessionId as string;
            const fileEntry = (body as any).file as File;

            console.log("sessionId:", sessionId);
            console.log("file:", fileEntry?.name, fileEntry?.size);
            console.log("Checks passed, getting session...");

            if (!sessionId || !fileEntry) {
                set.status = 400;
                return "Missing sessionId or file";
            }

            const session = await service.getSessionByToken(sessionId);
            console.log("Session result:", session);
            if (!session) {
                set.status = 404;
                return "Session not found";
            }
            console.log("Before expires check");
            if (new Date(session["expires_at"] as string + "UTC") < new Date()) {
                set.status = 400;
                return "Session expired";
            }
            console.log("After expires check");

            console.log("Before buffer");
            const buffer = Buffer.from(await fileEntry.arrayBuffer());
            console.log("After buffer, size:", buffer.length);
            const s3Key = `attendance/${session["id"]}/${userId}_${Date.now()}.jpg`;
            console.log("S3 key:", s3Key);

            const minioClient = new MinioClient({
                endPoint: "localhost",
                port: 9000,
                useSSL: false,
                accessKey: process.env.MINIO_ROOT_USER ?? "minioadmin",
                secretKey: process.env.MINIO_ROOT_PASSWORD ?? "minioadmin",
            });

            const bucket = process.env.MINIO_BUCKET ?? "materials";

            await minioClient.putObject(bucket, s3Key, buffer, buffer.length, {
                "Content-Type": fileEntry.type || "image/jpeg",
            });
            console.log("S3 upload done");

            await amqpClient.publishToQueue(ATTENDANCE_QUEUE, {
                sessionId: session["id"],
                studentId: userId,
                photoS3Key: s3Key,
                qrToken: sessionId,
            });

            return { success: true, message: "Photo submitted for verification" };
        } catch (e) {
            console.error("Submit error:", e);
            set.status = 500;
            return "Internal error";
        }
    },
    {
        isAuth: true,
        body: t.Object({
            sessionId: t.String(),
            file: t.File(),
        }),
    },
)