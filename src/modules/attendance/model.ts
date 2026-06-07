import { Elysia, t } from "elysia";

export const AttendanceModel = new Elysia().model({
    createSessionBody: t.Object({
        subjectId: t.Optional(t.Number()),
        themeId: t.Optional(t.Number()),
        expiresInMinutes: t.Number({ default: 60 }),
    }),
    submitAttendanceBody: t.Object({
        sessionId: t.String({ format: "uuid" }),
        file: t.File(),
    }),
});