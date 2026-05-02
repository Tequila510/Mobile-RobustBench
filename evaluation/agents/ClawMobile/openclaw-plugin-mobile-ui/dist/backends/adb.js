"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adb_devices = adb_devices;
exports.adb_keyevent = adb_keyevent;
exports.adb_ui_dump_xml = adb_ui_dump_xml;
exports.adb_screenshot = adb_screenshot;
exports.adb_tap = adb_tap;
exports.adb_type = adb_type;
exports.adb_swipe = adb_swipe;
const child_process_1 = require("child_process");
const fs_1 = __importDefault(require("fs"));
const workspace_1 = require("../tools/workspace");
const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_SCREENSHOT_TIMEOUT_MS = 30000;
const DEFAULT_TYPE_TIMEOUT_MS = 30000;
function adbCommandArgs(args) {
    const serial = process.env.DROIDRUN_SERIAL || process.env.ANDROID_SERIAL || "";
    return serial ? ["-s", serial, ...args] : args;
}
function runAdb(args, timeoutMs = DEFAULT_TIMEOUT_MS, options) {
    return new Promise((resolve) => {
        const adbArgs = options?.useSerial === false ? args : adbCommandArgs(args);
        const p = (0, child_process_1.spawn)("adb", adbArgs, { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        let done = false;
        const timer = setTimeout(() => {
            if (done)
                return;
            done = true;
            try {
                p.kill("SIGKILL");
            }
            catch { }
            resolve({ ok: false, code: -1, stdout, stderr: stderr || "timeout" });
        }, timeoutMs);
        p.on("error", (e) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            const msg = e?.code === "ENOENT" ? "adb not found in PATH" : String(e?.message || e);
            resolve({ ok: false, code: -1, stdout, stderr: msg });
        });
        p.stdout.on("data", (d) => (stdout += d.toString()));
        p.stderr.on("data", (d) => (stderr += d.toString()));
        p.on("close", (code) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve({ ok: code === 0, code: typeof code === "number" ? code : -1, stdout, stderr });
        });
    });
}
function encodeInputText(text) {
    return text.replace(/ /g, "%s");
}
async function adb_devices() {
    const res = await runAdb(["devices", "-l"], 10000, { useSerial: false });
    if (!res.ok)
        return { ...res, devices: [] };
    const lines = res.stdout.split(/\r?\n/).filter(Boolean);
    const devices = [];
    for (const line of lines.slice(1)) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 2)
            continue;
        const [serial, state, ...rest] = parts;
        const info = {};
        const extra = [];
        for (const token of rest) {
            const idx = token.indexOf(":");
            if (idx > 0) {
                info[token.slice(0, idx)] = token.slice(idx + 1);
            }
            else {
                extra.push(token);
            }
        }
        devices.push({ serial, state, info, extra });
    }
    return { ...res, devices };
}
async function adb_keyevent(input) {
    if (typeof input?.keycode === "number") {
        return runAdb(["shell", "input", "keyevent", String(input.keycode)]);
    }
    const key = input?.key;
    const map = {
        HOME: "KEYCODE_HOME",
        BACK: "KEYCODE_BACK",
        RECENTS: "KEYCODE_APP_SWITCH",
        ENTER: "KEYCODE_ENTER",
    };
    const code = key ? map[key] : "";
    if (!code) {
        return { ok: false, code: -1, stdout: "", stderr: "key or keycode is required" };
    }
    return runAdb(["shell", "input", "keyevent", code]);
}
async function adb_ui_dump_xml(input) {
    const dumpPath = "/sdcard/uidump.xml";
    const baseArgs = ["shell", "uiautomator", "dump"];
    if (input?.compressed)
        baseArgs.push("--compressed");
    baseArgs.push(dumpPath);
    let dumpRes = await runAdb(baseArgs, 25000);
    if (!dumpRes.ok && input?.compressed) {
        const combined = `${dumpRes.stdout}\n${dumpRes.stderr}`;
        if (/unknown|unsupported|invalid/i.test(combined)) {
            dumpRes = await runAdb(["shell", "uiautomator", "dump", dumpPath], 25000);
        }
    }
    if (!dumpRes.ok)
        return { ...dumpRes, xml: "" };
    const catRes = await runAdb(["shell", "cat", dumpPath], 25000);
    if (!catRes.ok)
        return { ...catRes, xml: "" };
    return { ...catRes, xml: (0, workspace_1.truncateString)(catRes.stdout, workspace_1.DEFAULT_MAX_OUTPUT_BYTES) };
}
async function adb_screenshot(input) {
    return await new Promise((resolve) => {
        const p = (0, child_process_1.spawn)("adb", adbCommandArgs(["exec-out", "screencap", "-p"]), {
            env: process.env,
            stdio: ["ignore", "pipe", "pipe"],
        });
        const chunks = [];
        let stderr = "";
        let done = false;
        const timeoutMs = input?.timeoutMs ?? DEFAULT_SCREENSHOT_TIMEOUT_MS;
        const timer = setTimeout(() => {
            if (done)
                return;
            done = true;
            try {
                p.kill("SIGKILL");
            }
            catch { }
            resolve({ ok: false, path: "", bytes: 0, width: 0, height: 0 });
        }, timeoutMs);
        p.on("error", (e) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            const msg = e?.code === "ENOENT" ? "adb not found in PATH" : String(e?.message || e);
            console.warn(`[adb_screenshot] ${msg}`);
            resolve({ ok: false, path: "", bytes: 0, width: 0, height: 0 });
        });
        p.stdout.on("data", (d) => chunks.push(Buffer.from(d)));
        p.stderr.on("data", (d) => (stderr += d.toString()));
        p.on("close", (code) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            const buf = Buffer.concat(chunks);
            const outPath = (0, workspace_1.makeScreenshotPath)();
            try {
                fs_1.default.writeFileSync(outPath, buf);
            }
            catch (e) {
                console.warn(`[adb_screenshot] write failed: ${String(e?.message || e || "write failed")}`);
                resolve({ ok: false, path: "", bytes: 0, width: 0, height: 0 });
                return;
            }
            const dims = (0, workspace_1.pngDimensions)(buf);
            if (code !== 0) {
                console.warn(`[adb_screenshot] adb exited with code ${code}: ${stderr}`);
                resolve({ ok: false, path: "", bytes: 0, width: 0, height: 0 });
                return;
            }
            resolve({ ok: true, path: outPath, bytes: buf.length, width: dims.width, height: dims.height });
        });
    });
}
async function adb_tap(input) {
    return runAdb(["shell", "input", "tap", String(input.x), String(input.y)], input?.timeoutMs);
}
async function adb_type(input) {
    if (input?.text == null)
        return { ok: false, code: -1, stdout: "", stderr: "text is required" };
    const text = encodeInputText(String(input.text));
    return runAdb(["shell", "input", "text", text], input?.timeoutMs ?? DEFAULT_TYPE_TIMEOUT_MS);
}
async function adb_swipe(input) {
    const duration = typeof input?.durationMs === "number" ? String(input.durationMs) : "300";
    return runAdb([
        "shell",
        "input",
        "swipe",
        String(input.x1),
        String(input.y1),
        String(input.x2),
        String(input.y2),
        duration,
    ], input?.timeoutMs);
}
