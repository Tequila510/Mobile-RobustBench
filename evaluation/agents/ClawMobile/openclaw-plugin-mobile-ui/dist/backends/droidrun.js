"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.droidrun_health = droidrun_health;
exports.droidrun_agent_task = droidrun_agent_task;
const executor_1 = require("../internal/droidrun/executor");
const agent_1 = require("../internal/droidrun/agent");
const runtime_1 = require("../internal/runtime");
const workspace_1 = require("../tools/workspace");
// DroidRun backend adapter.
// This module now keeps a deliberately small surface: health checks plus
// agent-mode execution. Low-level device actions and deterministic UI dumps
// live in the adb-backed path instead.
const exec = new executor_1.DroidrunExecutor();
const agent = new agent_1.DroidrunAgent();
let portalLock = Promise.resolve();
async function withPortal(fn) {
    // Portal access is serialized because concurrent DroidRun actions can
    // interfere with each other at the device/session level.
    const prev = portalLock;
    let release;
    portalLock = new Promise((r) => (release = r));
    await prev;
    try {
        return await fn();
    }
    finally {
        release();
    }
}
async function audit(tool, fn) {
    const start = Date.now();
    (0, runtime_1.auditStart)(tool, "droidrun", start);
    try {
        const res = await fn();
        (0, runtime_1.auditEnd)(tool, start, res, { backend: "droidrun" });
        return res;
    }
    catch (e) {
        (0, runtime_1.auditError)(tool, start, e, { backend: "droidrun" });
        throw e;
    }
}
function withFailureLog(tool, res) {
    if (res && res.ok === false) {
        const logDir = (0, workspace_1.ensureLogsDir)();
        const logPath = (0, workspace_1.writeLog)(logDir, tool, JSON.stringify({ error: res?.error || "droidrun_failed", res }, null, 2));
        return { ...res, error: res?.error || "droidrun_failed", logPath };
    }
    return res;
}
async function droidrun_health() {
    const res = await audit("droidrun_health", () => withPortal(() => exec.health()));
    return withFailureLog("droidrun_health", res);
}
async function droidrun_agent_task(input) {
    // TODO: keep agent-mode exposed here for now, but treat app/workflow policy
    // above this layer rather than inside backend adapters.
    const res = await audit("droidrun_agent_task", () => withPortal(() => agent.runTask(input)));
    return withFailureLog("droidrun_agent_task", res);
}
