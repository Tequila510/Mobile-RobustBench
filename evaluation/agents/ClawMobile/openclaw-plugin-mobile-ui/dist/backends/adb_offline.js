"use strict";
/**
 * ClawMobile 离线评估 - ADB Backend 替换层
 * ===========================================
 *
 * 使用方法：
 * 1. 将此文件复制到 ClawMobile/openclaw-plugin-mobile-ui/src/backends/offline_adb.ts
 * 2. 修改 index.ts 中的导入，使用 offline_adb 替代 adb
 * 3. 或者通过环境变量 OFFLINE_MODE=1 来切换
 *
 * 黑盒保证：
 * - 不修改任何上层逻辑
 * - 只替换最底层的 ADB 调用
 * - OpenClaw 完全不知道在离线运行
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkpointIndex = exports.recordedActions = exports.offlineConfig = void 0;
exports.initOfflineMode = initOfflineMode;
exports.advanceCheckpoint = advanceCheckpoint;
exports.adb_devices = adb_devices;
exports.adb_keyevent = adb_keyevent;
exports.adb_ui_dump_xml = adb_ui_dump_xml;
exports.adb_screenshot = adb_screenshot;
exports.adb_tap = adb_tap;
exports.adb_type = adb_type;
exports.adb_swipe = adb_swipe;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const workspace_1 = require("../tools/workspace");
// 全局配置（通过环境变量或文件配置）
let offlineConfig = null;
exports.offlineConfig = offlineConfig;
let checkpoints = [];
let recordedActions = [];
exports.recordedActions = recordedActions;
let checkpointIndex = 0;
exports.checkpointIndex = checkpointIndex;
/**
 * 初始化离线配置
 */
function initOfflineMode(config) {
    exports.offlineConfig = offlineConfig = config;
    exports.checkpointIndex = checkpointIndex = 0;
    exports.recordedActions = recordedActions = [];
    // 加载数据集
    const data = JSON.parse(fs_1.default.readFileSync(config.datasetPath, "utf-8"));
    // 解析 testcases，提取所有 checkpoint
    checkpoints = parseCheckpoints(data);
    console.log(`[OfflineMode] 已加载 ${checkpoints.length} 个 checkpoint`);
}
/**
 * 解析数据集
 */
function parseCheckpoints(data) {
    const allCheckpoints = [];
    const testcases = data.testcases || [];
    for (const tc of testcases) {
        // clean trace
        if (tc.clean?.trace) {
            allCheckpoints.push(...tc.clean.trace.map((cp) => ({
                ...cp,
                testcase_id: tc.testcase_id,
                type: "clean"
            })));
        }
        // noise traces
        if (tc.noise) {
            for (const noise of tc.noise) {
                if (noise.trace) {
                    allCheckpoints.push(...noise.trace.map((cp) => ({
                        ...cp,
                        testcase_id: tc.testcase_id,
                        type: noise.type
                    })));
                }
            }
        }
    }
    return allCheckpoints;
}
/**
 * 推进到下一个 checkpoint
 */
function advanceCheckpoint() {
    exports.checkpointIndex = (checkpointIndex++, checkpointIndex);
    if (checkpointIndex >= checkpoints.length) {
        console.log(`[OfflineMode] 所有 checkpoint 已完成`);
        // 保存结果
        saveResults();
    }
}
/**
 * 保存结果
 */
function saveResults() {
    if (!offlineConfig)
        return;
    const results = {
        agent_name: "ClawMobile-Offline",
        results: recordedActions
    };
    fs_1.default.writeFileSync(offlineConfig.outputPath, JSON.stringify(results, null, 2));
    console.log(`[OfflineMode] 结果已保存到 ${offlineConfig.outputPath}`);
}
/**
 * 获取当前 checkpoint
 */
function getCurrentCheckpoint() {
    if (checkpointIndex >= checkpoints.length) {
        return null;
    }
    return checkpoints[checkpointIndex];
}
/**
 * adb devices - 返回一个虚拟设备
 */
async function adb_devices() {
    return {
        ok: true,
        code: 0,
        stdout: "offline_device\tdevice\n",
        stderr: "",
        devices: [{
                serial: "offline_device",
                state: "device",
                info: {},
                extra: []
            }]
    };
}
/**
 * adb keyevent - 只记录，不执行
 */
async function adb_keyevent(input) {
    const key = input?.key || `keycode_${input?.keycode}`;
    recordedActions.push({
        action: "keyevent",
        key: key,
        timestamp: Date.now()
    });
    console.log(`[OfflineMode] keyevent: ${key}`);
    return { ok: true, code: 0, stdout: "", stderr: "" };
}
/**
 * adb ui dump - 返回离线 XML
 */
async function adb_ui_dump_xml(input) {
    const checkpoint = getCurrentCheckpoint();
    if (!checkpoint || !checkpoint.xml_path) {
        console.log(`[OfflineMode] 无 XML 数据，返回空`);
        return { ok: true, code: 0, stdout: "", stderr: "", xml: "<node />" };
    }
    // 读取离线 XML 文件
    const basePath = offlineConfig?.datasetPath ? path_1.default.dirname(offlineConfig.datasetPath) : ".";
    const xmlPath = path_1.default.join(basePath, checkpoint.xml_path.replace(/^\.\//, ""));
    let xml = "<node />";
    if (fs_1.default.existsSync(xmlPath)) {
        xml = (0, workspace_1.truncateString)(fs_1.default.readFileSync(xmlPath, "utf-8"), workspace_1.DEFAULT_MAX_OUTPUT_BYTES);
        console.log(`[OfflineMode] 返回 XML: ${xmlPath}`);
    }
    else {
        console.log(`[OfflineMode] XML 不存在: ${xmlPath}`);
    }
    return { ok: true, code: 0, stdout: xml, stderr: "", xml };
}
/**
 * adb screenshot - 返回离线截图
 */
async function adb_screenshot(input) {
    const checkpoint = getCurrentCheckpoint();
    if (!checkpoint || !checkpoint.screenshot_path) {
        console.log(`[OfflineMode] 无截图数据，返回空白`);
        return { ok: false, path: "", bytes: 0, width: 0, height: 0 };
    }
    // 读取离线截图
    const basePath = offlineConfig?.datasetPath ? path_1.default.dirname(offlineConfig.datasetPath) : ".";
    const screenshotPath = path_1.default.join(basePath, checkpoint.screenshot_path.replace(/^\.\//, ""));
    if (!fs_1.default.existsSync(screenshotPath)) {
        console.log(`[OfflineMode] 截图不存在: ${screenshotPath}`);
        return { ok: false, path: "", bytes: 0, width: 0, height: 0 };
    }
    // 复制到工作目录
    const buf = fs_1.default.readFileSync(screenshotPath);
    const outPath = (0, workspace_1.makeScreenshotPath)();
    fs_1.default.writeFileSync(outPath, buf);
    // 获取尺寸（简化，实际应该解析 PNG）
    const width = 720;
    const height = 1280;
    console.log(`[OfflineMode] 返回截图: ${screenshotPath} -> ${outPath}`);
    return {
        ok: true,
        path: outPath,
        bytes: buf.length,
        width,
        height
    };
}
/**
 * adb tap - 只记录，不执行
 */
async function adb_tap(input) {
    recordedActions.push({
        action: "click",
        bbox: [input.x, input.y, input.x, input.y],
        timestamp: Date.now()
    });
    console.log(`[OfflineMode] tap: (${input.x}, ${input.y})`);
    // 推进到下一个 checkpoint
    advanceCheckpoint();
    return { ok: true, code: 0, stdout: "", stderr: "" };
}
/**
 * adb type - 只记录，不执行
 */
async function adb_type(input) {
    recordedActions.push({
        action: "input",
        input_value: input.text,
        timestamp: Date.now()
    });
    console.log(`[OfflineMode] type: "${input.text}"`);
    advanceCheckpoint();
    return { ok: true, code: 0, stdout: "", stderr: "" };
}
/**
 * adb swipe - 只记录，不执行
 */
async function adb_swipe(input) {
    // 计算方向
    const dx = input.x2 - input.x1;
    const dy = input.y2 - input.y1;
    let direction = "up";
    if (Math.abs(dx) > Math.abs(dy)) {
        direction = dx > 0 ? "right" : "left";
    }
    else {
        direction = dy > 0 ? "down" : "up";
    }
    recordedActions.push({
        action: "scroll",
        bbox: [
            Math.min(input.x1, input.x2),
            Math.min(input.y1, input.y2),
            Math.max(input.x1, input.x2),
            Math.max(input.y1, input.y2)
        ],
        input_value: direction,
        timestamp: Date.now()
    });
    console.log(`[OfflineMode] swipe: (${input.x1},${input.y1}) -> (${input.x2},${input.y2}) [${direction}]`);
    advanceCheckpoint();
    return { ok: true, code: 0, stdout: "", stderr: "" };
}
