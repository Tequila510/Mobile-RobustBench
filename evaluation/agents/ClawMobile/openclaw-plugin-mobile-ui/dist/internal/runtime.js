"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runtimeEnvFlags = runtimeEnvFlags;
exports.auditStart = auditStart;
exports.auditEnd = auditEnd;
exports.auditError = auditError;
const workspace_1 = require("../tools/workspace");
function runtimeEnvFlags() {
    return {
        DROIDRUN_SERIAL: process.env.DROIDRUN_SERIAL || "",
        DROIDRUN_PROVIDER: process.env.DROIDRUN_PROVIDER || "",
        DROIDRUN_MODEL: process.env.DROIDRUN_MODEL || "",
        CLAW_MOBILE_PYTHON: process.env.CLAW_MOBILE_PYTHON || "",
        DROIDRUN_USE_TCP: process.env.DROIDRUN_USE_TCP || "",
        OPENAI_API_KEY: Boolean(process.env.OPENAI_API_KEY),
        GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
        ANTHROPIC_API_KEY: Boolean(process.env.ANTHROPIC_API_KEY),
        DEEPSEEK_API_KEY: Boolean(process.env.DEEPSEEK_API_KEY),
    };
}
function auditStart(tool, backend, start) {
    (0, workspace_1.appendToolAudit)({
        time: new Date(start).toISOString(),
        tool,
        phase: "start",
        backend,
        cwd: process.cwd(),
        env: runtimeEnvFlags(),
    });
}
function auditEnd(tool, start, res, extra) {
    (0, workspace_1.appendToolAudit)({
        time: new Date().toISOString(),
        tool,
        phase: "end",
        ok: Boolean(res?.ok),
        elapsed_ms: Date.now() - start,
        error: res?.error,
        stderr: res?.extra?.stderr_snip || res?.stderr,
        exit_code: res?.extra?.exit_code,
        ...(extra || {}),
    });
}
function auditError(tool, start, error, extra) {
    (0, workspace_1.appendToolAudit)({
        time: new Date().toISOString(),
        tool,
        phase: "end",
        ok: false,
        elapsed_ms: Date.now() - start,
        error: String(error?.message || error || "unknown_error"),
        ...(extra || {}),
    });
}
