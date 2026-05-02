#!/usr/bin/env python3
"""
Calculate metrics (TCR and PI) for all apps.

Usage: python metrics.py --pred <prediction.json>

Prediction format:
{
    "agent_name": "Example Agent",
    "results": [
        {
            "app_tested": "douyin",
            "task_1": [
                {
                    "type": "clean",
                    "trace_output": [
                        {"action": "click", "bbox": [340, 64, 340, 64], "input_value": ""},
                        {"action": "input", "bbox": [96, 72, 596, 144], "input_value": "冰淇淋"}
                    ]
                },
                {
                    "type": "VE",
                    "trace_output": [...]
                }
            ]
        }
    ]
}

Output: TCR and PI metrics per app, per perturbation type, and overall.

"""

from dataclasses import dataclass, field
from typing import List, Dict, Optional, Set
import json
from collections import defaultdict
import argparse
import os

@dataclass
class CheckpointResult:
    app_name: str
    testcase_id: int
    noise_type: str
    checkpoint_id: int
    predicted_action: str
    ground_truth_action: str
    predicted_bbox: Optional[List[int]] = None
    ground_truth_bbox: Optional[List[int]] = None
    predicted_input_value: Optional[str] = None
    ground_truth_input_value: Optional[str] = None
    is_correct: bool = False
    is_noise_checkpoint: bool = False

@dataclass
class TraceResult:
    agent_name: str
    app_name: str
    testcase_id: int
    testcase_desc: str
    noise_type: str
    checkpoints: List[CheckpointResult] = field(default_factory=list)
    is_completed: bool = False
    noise_indices: List[int] = field(default_factory=list)

# ============================================================
# Metric 1: TCR (Task Completion Rate)
# ============================================================
def calculate_tcr(results: List[TraceResult]) -> float:
    """
    Metric 3: Task Completion Rate (TCR) - 任务完成率
    公式：TCR = (1 / N) * Σ I[Π I[â_t = a_t] = 1]
    """
    total_traces = len(results)
    completed_traces = 0
    for trace in results:
        if trace.is_completed:
            completed_traces += 1
    if total_traces == 0:
        return 0.0
    return completed_traces / total_traces


def calculate_tcr_by_group(
    results: List[TraceResult],
    group_by: str = "noise_type"
) -> Dict[str, float]:
    """按指定维度分组计算TCR"""
    grouped = defaultdict(list)
    for trace in results:
        if group_by == "noise_type":
            key = trace.noise_type
        elif group_by == "testcase_id":
            key = trace.testcase_id
        elif group_by == "app_name":
            key = trace.app_name
        else:
            key = "all"
        grouped[key].append(trace)

    tcr_results = {}
    for key, traces in grouped.items():
        tcr_results[key] = calculate_tcr(traces)
    return tcr_results

# ============================================================
# Metric 2: P (Perturbation Index)
# ============================================================
def calculate_pi(results: List[TraceResult]) -> Dict[str, float]:
    """
    Metric 2: Perturbation Index (PI) - 噪声干扰指数

    只统计噪声checkpoint，数值越高表示干扰越强
    公式：PI_d = (1 - NPA_d) * 100%
    其中 NPA_d = 噪声点准确率

    输出：按噪声类型分类，所有app累计
    """
    noise_stats = defaultdict(lambda: {"correct": 0, "total": 0})

    for trace in results:
        # 跳过 clean trace
        if trace.noise_type == "clean":
            continue

        noise_type = trace.noise_type
        noise_indices = trace.noise_indices

        # 只统计噪声checkpoint
        for idx in noise_indices:
            if idx < len(trace.checkpoints):
                checkpoint = trace.checkpoints[idx]
                noise_stats[noise_type]["total"] += 1
                if checkpoint.is_correct:
                    noise_stats[noise_type]["correct"] += 1

    pi_results = {}
    for noise_type, stats in noise_stats.items():
        if stats["total"] > 0:
            npa = stats["correct"] / stats["total"]  # 噪声点准确率
            pi_results[noise_type] = (1 - npa) * 100  # 转为干扰指数百分比
        else:
            pi_results[noise_type] = 0.0

    return pi_results

def calculate_npa(results: List[TraceResult]) -> Dict[str, float]:
    """
    Noise Point Accuracy (NPA) - 噪声点准确率

    只统计噪声checkpoint的准确率
    公式：NPA_d = 正确噪声点数 / 总噪声点数
    """
    noise_stats = defaultdict(lambda: {"correct": 0, "total": 0})

    for trace in results:
        if trace.noise_type == "clean":
            continue

        noise_type = trace.noise_type
        noise_indices = trace.noise_indices

        for idx in noise_indices:
            if idx < len(trace.checkpoints):
                checkpoint = trace.checkpoints[idx]
                noise_stats[noise_type]["total"] += 1
                if checkpoint.is_correct:
                    noise_stats[noise_type]["correct"] += 1

    npa_results = {}
    for noise_type, stats in noise_stats.items():
        if stats["total"] > 0:
            npa_results[noise_type] = stats["correct"] / stats["total"]
        else:
            npa_results[noise_type] = 0.0

    return npa_results

# ============================================================
# evaluation
# ============================================================
def evaluate_all_apps(
    agent_name: str,
    ground_truth_files: List[str],
    prediction_path: str,
    metrics: Optional[Set[str]] = None,
    group_by: Optional[str] = None
) -> Dict:
    if metrics is None:
        metrics = {"PI", "TCR"}

    with open(prediction_path, 'r', encoding='utf-8') as f:
        pred_data = json.load(f)

    pred_index = _build_prediction_index(pred_data)

    clean_results = []
    perturbed_results = []
    app_names = []

    for gt_path in ground_truth_files:
        if not os.path.exists(gt_path):
            print(f"Warning: Ground truth file not found: {gt_path}")
            continue
        with open(gt_path, 'r', encoding='utf-8') as f:
            gt_data = json.load(f)
        app_name = gt_data.get("app", "unknown")
        app_names.append(app_name)

        for testcase in gt_data.get("testcases", []):
            testcase_id = testcase["testcase_id"]
            testcase_desc = testcase["testcase_desc"]

            if "clean" in testcase:
                clean_trace = testcase["clean"]["trace"]
                pred_key = (app_name, f"task_{testcase_id}", "clean")
                pred_trace = pred_index.get(pred_key, [])
                trace_result = _process_trace(
                    agent_name, app_name, testcase_id, testcase_desc,
                    "clean", clean_trace, pred_trace, noise_indices=[]
                )
                clean_results.append(trace_result)

            if "noise" in testcase:
                for noise_item in testcase["noise"]:
                    noise_type = noise_item["type"]
                    noise_trace = noise_item["trace"]
                    noise_indices = noise_item.get("noise_indices", [])
                    pred_key = (app_name, f"task_{testcase_id}", noise_type)
                    pred_trace = pred_index.get(pred_key, [])
                    trace_result = _process_trace(
                        agent_name, app_name, testcase_id, testcase_desc,
                        noise_type, noise_trace, pred_trace, noise_indices=noise_indices
                    )
                    perturbed_results.append(trace_result)

    all_results = clean_results + perturbed_results

    trace_count_by_noise = defaultdict(int)
    for trace in all_results:
        trace_count_by_noise[trace.noise_type] += 1

    completed_traces = []
    for trace in all_results:
        if trace.is_completed:
            completed_traces.append({
                "app": trace.app_name,
                "testcase_id": trace.testcase_id,
                "testcase_desc": trace.testcase_desc,
                "noise_type": trace.noise_type,
                "steps": len(trace.checkpoints)
            })

    result = {
        "agent_name": agent_name,
        "apps_evaluated": app_names,
        "total_apps": len(app_names),
        "total_traces": len(all_results),
        "total_checkpoints": sum(len(t.checkpoints) for t in all_results),
        "trace_count_by_noise": dict(trace_count_by_noise),
        "completed_traces": completed_traces,
    }

    # TCR
    if "TCR" in metrics:
        result["TCR_clean"] = calculate_tcr(clean_results)
        result["TCR_perturbed"] = calculate_tcr(perturbed_results)
        result["TCR_all"] = calculate_tcr(all_results)
        if group_by:
            result[f"TCR_by_{group_by}"] = calculate_tcr_by_group(all_results, group_by)

    # PI
    if "PI" in metrics:
        result["PI"] = calculate_pi(perturbed_results)
        result["NPA"] = calculate_npa(perturbed_results)

    return result


def _build_prediction_index(pred_data: Dict) -> Dict:
    index = {}
    for app_result in pred_data.get("results", []):
        app_name = app_result.get("app_tested", "unknown")
        # 遍历所有task
        for key, value in app_result.items():
            if key.startswith("task_"):
                task_key = key
                # value是数组，每个元素有type和trace_output
                if isinstance(value, list):
                    for item in value:
                        noise_type = item.get("type", "unknown")
                        trace_output = item.get("trace_output", [])
                        index[(app_name, task_key, noise_type)] = trace_output
    return index


def _extract_noise_indices_from_trace(gt_trace: List[Dict], noise_type: str) -> List[int]:
    if noise_type == "clean":
        return []

    noise_indices = []
    noise_marker = f"_{noise_type}_"

    for i, checkpoint in enumerate(gt_trace):
        screenshot_path = checkpoint.get("screenshot_path", "")
        if noise_marker in screenshot_path:
            noise_indices.append(i)

    return noise_indices


def _process_trace(
    agent_name: str,
    app_name: str,
    testcase_id: int,
    testcase_desc: str,
    noise_type: str,
    gt_trace: List[Dict],
    pred_trace: List[Dict],
    noise_indices: List[int] = None
) -> TraceResult:
    if noise_indices is None or len(noise_indices) == 0:
        noise_indices = _extract_noise_indices_from_trace(gt_trace, noise_type)

    trace_result = TraceResult(
        agent_name=agent_name,
        app_name=app_name,
        testcase_id=testcase_id,
        testcase_desc=testcase_desc,
        noise_type=noise_type,
        noise_indices=noise_indices
    )

    all_correct = True
    for i, gt_checkpoint in enumerate(gt_trace):
        checkpoint_id = gt_checkpoint["checkpoint_id"]
        gt_action = gt_checkpoint["action"]
        gt_bbox = gt_checkpoint.get("bbox")
        gt_input_value = gt_checkpoint.get("input_value")

        pred_action = None
        pred_bbox = None
        pred_input_value = None
        if i < len(pred_trace):
            pred_item = pred_trace[i]
            pred_action = pred_item.get("action")
            pred_input_value = pred_item.get("input_value")

            pred_bbox_raw = pred_item.get("bbox")
            if isinstance(pred_bbox_raw, str):
                try:
                    import ast
                    pred_bbox = ast.literal_eval(pred_bbox_raw)
                except:
                    pred_bbox = None
            else:
                pred_bbox = pred_bbox_raw

        is_correct = _check_correctness(
            pred_action, gt_action, pred_bbox, gt_bbox,
            pred_input_value, gt_input_value
        )
        if not is_correct:
            all_correct = False

        is_noise_checkpoint = i in noise_indices

        checkpoint_result = CheckpointResult(
            app_name=app_name,
            testcase_id=testcase_id,
            noise_type=noise_type,
            checkpoint_id=checkpoint_id,
            predicted_action=pred_action or "UNKNOWN",
            ground_truth_action=gt_action,
            predicted_bbox=pred_bbox,
            ground_truth_bbox=gt_bbox,
            predicted_input_value=pred_input_value,
            ground_truth_input_value=gt_input_value,
            is_correct=is_correct,
            is_noise_checkpoint=is_noise_checkpoint
        )
        trace_result.checkpoints.append(checkpoint_result)

    trace_result.is_completed = all_correct
    return trace_result

def _check_correctness(
    pred_action: Optional[str],
    gt_action: str,
    pred_bbox: Optional[List[int]],
    gt_bbox: Optional[List[int]],
    pred_input_value: Optional[str],
    gt_input_value: Optional[str]
) -> bool:
    # Step 1
    if pred_action != gt_action:
        return False

    # Step 2
    if gt_action == "click":
        # click
        return _compare_bbox_for_click(pred_bbox, gt_bbox)
    elif gt_action == "scroll":
        # scroll
        if pred_input_value != gt_input_value:
            return False
        # input_value
        return _compare_bbox_for_click(pred_bbox, gt_bbox)
    elif gt_action == "input":
        # input
        if pred_input_value != gt_input_value:
            return False
        # input_value
        if pred_bbox is not None and len(pred_bbox) > 0:
            return _compare_bbox_for_click(pred_bbox, gt_bbox)
        return True
    elif gt_action in ["wait", "finish"]:
        return True
    else:
        return True

def _compare_bbox(
    pred_bbox: Optional[List[int]],
    gt_bbox: Optional[List[int]]
) -> bool:
    if gt_bbox is None:
        return True
    if pred_bbox is None:
        return False
    return pred_bbox == gt_bbox

def _compare_bbox_for_click(
    pred_bbox: Optional[List[int]],
    gt_bbox: Optional[List[int]]
) -> bool:
    if gt_bbox is None:
        return True
    if pred_bbox is None or len(pred_bbox) == 0:
        return False

    pred_center_x = (pred_bbox[0] + pred_bbox[2]) / 2
    pred_center_y = (pred_bbox[1] + pred_bbox[3]) / 2

    gt_x1, gt_y1, gt_x2, gt_y2 = gt_bbox

    return (gt_x1 <= pred_center_x <= gt_x2) and (gt_y1 <= pred_center_y <= gt_y2)

def print_metrics(metrics: Dict):
    print("\n" + "="*70)
    print(f"评估结果 - {metrics['agent_name']}")
    print(f"评估的App数量: {metrics['total_apps']}")
    print(f"App列表: {', '.join(metrics['apps_evaluated'])}")
    print("="*70)
    print(f"总Trace数: {metrics['total_traces']}")
    print(f"总Checkpoint数: {metrics['total_checkpoints']}")

    gui_level_element = [
        "EA","EA-T","EO","ED","AC","VA"
    ]
    gui_level_layout = [
        "VE","LS"
    ]
    gui_level_screen = [
        "FO","TC"
    ]
    affected_stage_perception = [
        "EA","EA-T","EO","AC","VE","FO","TC"
    ]
    affected_stage_grounding = [
        "ED","VA","LS"
    ]
    if "PI" in metrics:
        print("-"*70)
        print("PI (噪声干扰指数) - 越高干扰越强:")
        avg_element = 0
        avg_layout = 0
        avg_screen = 0
        avg_perception = 0
        avg_grounding = 0
        total_pi = 0
        number_pi = 0
        if isinstance(metrics['PI'], dict):
            sorted_pi = sorted(metrics['PI'].items(), key=lambda x: x[1], reverse=True)
            for noise_type, pi in sorted_pi:
                number_pi += 1
                total_pi += pi
                if noise_type in gui_level_element :
                    avg_element += pi
                elif noise_type in gui_level_layout :
                    avg_layout += pi
                else :
                    avg_screen += pi
                if noise_type in affected_stage_perception :
                    avg_perception += pi
                else :
                    avg_grounding += pi
                print(f" {noise_type}: {pi:.2f}%")
            print(f"PI_all_avg: {total_pi / number_pi:.2f}%")
            print(f"PI_element_avg: {avg_element / len(gui_level_element):.2f}%")
            print(f"PI_layout_avg: {avg_layout / len(gui_level_layout):.2f}%")
            print(f"PI_screen_avg: {avg_screen / len(gui_level_screen):.2f}%")
            print(f"PI_perception_avg: {avg_perception / len(affected_stage_perception):.2f}%")
            print(f"PI_grounding_avg: {avg_grounding / len(affected_stage_grounding):.2f}%")

    if "TCR_clean" in metrics:
        print("-"*70)
        print(f"TCR_clean (标准环境任务完成率): {metrics['TCR_clean']:.4f} ({metrics['TCR_clean']*100:.2f}%)")
        print(f"TCR_perturbed (扰动环境任务完成率): {metrics['TCR_perturbed']:.4f} ({metrics['TCR_perturbed']*100:.2f}%)")
        print(f"TCR_delta: {(metrics['TCR_clean']-metrics['TCR_perturbed']):.4f} ({(metrics['TCR_clean']-metrics['TCR_perturbed'])*100:.2f}%)")
        print(f"TCR_all (全部任务完成率): {metrics['TCR_all']:.4f} ({metrics['TCR_all']*100:.2f}%)")

    print("="*70 + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="计算所有App的综合评估指标")
    parser.add_argument("--pred", help="预测结果JSON文件路径")
    parser.add_argument("--agent", "-a", default=None, help="Agent名称（默认从预测文件读取）")
    parser.add_argument("--metrics", "-m", nargs="+",
                        choices=["PI", "TCR"],
                        help="要计算的指标（默认全部）")
    parser.add_argument("--group-by", "-g",
                        choices=["noise_type", "testcase_id", "app_name"],
                        help="分组维度")
    args = parser.parse_args()

    # ============================================================
    # 在这里写死所有app的ground truth文件路径
    # ============================================================
    GROUND_TRUTH_FILES = [
        "../data/douyin/checkpoint_douyin.json",
        "../data/taobao/checkpoint_taobao.json",
        "../data/weipinhui/checkpoint_weipinhui.json",
        "../data/wangyiyun/checkpoint_wangyiyun.json",
        "../data/bilibili/checkpoint_bilibili.json",
        "../data/douyu/checkpoint_douyu.json",
        "../data/kugou/checkpoint_kugou.json",
        "../data/rednote/checkpoint_rednote.json",
        "../data/hupu/checkpoint_hupu.json",
    ]

    if args.agent is None:
        with open(args.pred, 'r', encoding='utf-8') as f:
            pred_data = json.load(f)
        agent_name = pred_data.get("agent_name", "Unknown_Agent")
    else:
        agent_name = args.agent

    metrics_set = set(args.metrics) if args.metrics else None
    metrics = evaluate_all_apps(
        agent_name,
        GROUND_TRUTH_FILES,
        args.pred,
        metrics=metrics_set,
        group_by=args.group_by
    )
    print_metrics(metrics)

    print(f"指标结果统计完毕")
