"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.android_health = android_health;
exports.android_screenshot = android_screenshot;
exports.android_tap = android_tap;
exports.android_type = android_type;
exports.android_swipe = android_swipe;
exports.android_ui_dump = android_ui_dump;
exports.android_agent_task = android_agent_task;
exports.android_signal_complete = android_signal_complete;
const adb_1 = require("../backends/adb");
const runtime_1 = require("../internal/runtime");
const workspace_1 = require("./workspace");
const attention_1 = require("./attention");
const droidrun_1 = require("../backends/droidrun");
// Composite mobile runtime wrappers.
// These are the higher-level tool implementations exposed as `android_*`.
// They sit above backend adapters and currently still contain some backend
// selection policy, which is why Step 1 only documents that seam.
async function android_health() {
    return (0, droidrun_1.droidrun_health)();
}
async function android_screenshot() {
    const start = Date.now();
    (0, runtime_1.auditStart)("android_screenshot", "adb", start);
    try {
        const res = await (0, adb_1.adb_screenshot)();
        (0, runtime_1.auditEnd)("android_screenshot", start, res, { resolved_backend: "adb" });
        return res;
    }
    catch (error) {
        (0, runtime_1.auditError)("android_screenshot", start, error, { backend: "adb" });
        throw error;
    }
}
async function android_tap(input) {
    const start = Date.now();
    (0, runtime_1.auditStart)("android_tap", "adb", start);
    try {
        const res = await (0, adb_1.adb_tap)({ x: input.x, y: input.y });
        (0, runtime_1.auditEnd)("android_tap", start, res, { resolved_backend: "adb" });
        return res;
    }
    catch (error) {
        (0, runtime_1.auditError)("android_tap", start, error, { backend: "adb" });
        throw error;
    }
}
async function android_type(input) {
    const start = Date.now();
    (0, runtime_1.auditStart)("android_type", "adb", start);
    try {
        if (input.index !== undefined || input.clear !== undefined) {
            const res = {
                ok: false,
                error: "android_type_only_supports_typing_into_the_focused_field",
                extra: {
                    unsupported_fields: [
                        ...(input.index !== undefined ? ["index"] : []),
                        ...(input.clear !== undefined ? ["clear"] : []),
                    ],
                },
            };
            (0, runtime_1.auditEnd)("android_type", start, res, {
                resolved_backend: "unsupported",
                requested_backend: "adb",
                rejection_reason: "legacy_index_or_clear_not_supported_in_adb_only_mode",
            });
            return res;
        }
        const res = await (0, adb_1.adb_type)({ text: input.text });
        (0, runtime_1.auditEnd)("android_type", start, res, { resolved_backend: "adb" });
        return res;
    }
    catch (error) {
        (0, runtime_1.auditError)("android_type", start, error, { backend: "adb" });
        throw error;
    }
}
async function android_swipe(input) {
    const start = Date.now();
    (0, runtime_1.auditStart)("android_swipe", "adb", start);
    try {
        const res = await (0, adb_1.adb_swipe)(input);
        (0, runtime_1.auditEnd)("android_swipe", start, res, { resolved_backend: "adb" });
        return res;
    }
    catch (error) {
        (0, runtime_1.auditError)("android_swipe", start, error, { backend: "adb" });
        throw error;
    }
}
// ---- observation + agent wrappers ----
async function android_ui_dump() {
    const start = Date.now();
    (0, runtime_1.auditStart)("android_ui_dump", "adb", start);
    try {
        const res = await (0, adb_1.adb_ui_dump_xml)({});
        const shaped = {
            ok: res.ok,
            code: res.code,
            stderr: res.stderr,
            xml: res.xml,
            source: "adb_ui_dump_xml",
            ...(!res.ok && res.stdout
                ? { stdout_snip: (0, workspace_1.truncateString)(res.stdout) }
                : {}),
        };
        (0, runtime_1.auditEnd)("android_ui_dump", start, shaped);
        return shaped;
    }
    catch (error) {
        (0, runtime_1.auditError)("android_ui_dump", start, error, { backend: "adb" });
        throw error;
    }
}
async function android_agent_task(input) {
    const start = Date.now();
    const envDefaultS = Number(process.env.CLAW_MOBILE_AGENT_TIMEOUT_S || 600);
    const defaultS = Number.isFinite(envDefaultS) && envDefaultS > 0 ? envDefaultS : 600;
    const maxS = 1800;
    const timeoutS = Math.min(Math.max(input?.timeout ?? defaultS, 1), maxS);
    (0, runtime_1.auditStart)("android_agent_task", "droidrun", start);
    try {
        const res = await (0, droidrun_1.droidrun_agent_task)({ ...input, timeout: timeoutS });
        const elapsedS = Math.round((Date.now() - start) / 1000);
        (0, runtime_1.auditEnd)("android_agent_task", start, res);
        if (res?.error === "timeout") {
            return { ok: false, error: "timeout", elapsed_s: elapsedS, timeout_s: timeoutS, logPath: res?.logPath };
        }
        return res;
    }
    catch (error) {
        (0, runtime_1.auditError)("android_agent_task", start, error, { backend: "droidrun" });
        throw error;
    }
}
async function android_signal_complete(args) {
    return (0, attention_1.signalComplete)(args);
}
