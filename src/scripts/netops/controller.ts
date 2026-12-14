/**
 * “VKG × 网络运维与动态本体”示例页面控制：
 * - 三栏外置停靠布局：左右双 Agent 对比栏位于三维图外侧，绝不遮挡画面，且各自支持一键收起/展开
 * - 参照 /examples/city/ 的 5 步沉浸式三维导览（伴随平滑镜头缩放与脉冲标注）
 * - 支持「重新开始」彻底重置全部运行状态与沙箱配置，随时从头演练
 */
import { NET_LINKS, NET_NODES, netQueries, type NetNode } from '../../lib/netops/network';
import { tr } from '../../i18n/runtime';
import { highlight } from '../../lib/highlight';
import { prefersReducedMotion } from '../lifecycle';
import type { Mode, NetopsScene, PlanView, View } from './scene';

const byId = new Map(NET_NODES.map((n) => [n.id, n]));

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

interface TourStepDef {
  stageIdx: number;
  leftOpen: boolean;
  rightOpen: boolean;
  title: string;
  text: string;
  showApply?: boolean;
  enter: () => void;
}

export function initNetops(root: HTMLElement, signal: AbortSignal): void {
  const boundaryQuery = netQueries()[0];
  const stage = root.querySelector<HTMLElement>('[data-netops-stage]')!;
  const viewport = root.querySelector<HTMLElement>('[data-netops-viewport]')!;
  const pinLayer = root.querySelector<HTMLElement>('[data-netops-pins]')!;
  const status = root.querySelector<HTMLElement>('[data-netops-status]')!;
  const stepButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-netops-step]')];
  const sandboxPill = root.querySelector<HTMLElement>('[data-sandbox-pill]')!;
  const sandboxText = root.querySelector<HTMLElement>('[data-sandbox-text]')!;
  const plan = root.querySelector<HTMLCanvasElement>('[data-netops-plan]')!;

  // 停靠侧栏收起/展开按钮
  const toggleLeftBtn = root.querySelector<HTMLButtonElement>('[data-toggle-left]')!;
  const toggleRightBtn = root.querySelector<HTMLButtonElement>('[data-toggle-right]')!;
  const expandLeftBtn = root.querySelector<HTMLButtonElement>('[data-expand-left]')!;
  const expandRightBtn = root.querySelector<HTMLButtonElement>('[data-expand-right]')!;
  const toggleBothBtn = root.querySelector<HTMLButtonElement>('[data-toggle-both]')!;

  // 工具栏按钮
  const restartButton = root.querySelector<HTMLButtonElement>('[data-netops-restart]')!;
  const viewButton = root.querySelector<HTMLButtonElement>('[data-netops-view]')!;
  const modeButton = root.querySelector<HTMLButtonElement>('[data-netops-mode]')!;
  const rotateButton = root.querySelector<HTMLButtonElement>('[data-netops-rotate]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-netops-reset]')!;
  const fsButton = root.querySelector<HTMLButtonElement>('[data-netops-fullscreen]')!;

  // 左侧传统 AI Agent 面板
  const tradBadge = root.querySelector<HTMLElement>('[data-trad-badge]')!;
  const runTradBtn = root.querySelector<HTMLButtonElement>('[data-run-trad]')!;
  const tradEmpty = root.querySelector<HTMLElement>('[data-trad-empty]')!;
  const tradBody = root.querySelector<HTMLElement>('[data-trad-body]')!;

  // 右侧动态本体 + Batfish + Agent 面板 & 四层检查器
  const ontoPane = root.querySelector<HTMLElement>('[data-onto-pane]')!;
  const ontoBadge = root.querySelector<HTMLElement>('[data-onto-badge]')!;
  const runOntoBtn = root.querySelector<HTMLButtonElement>('[data-run-onto]')!;
  const applySandboxBtn = root.querySelector<HTMLButtonElement>('[data-apply-sandbox]')!;
  const ontoEmpty = root.querySelector<HTMLElement>('[data-onto-empty]')!;
  const ontoBody = root.querySelector<HTMLElement>('[data-onto-body]')!;
  const info = root.querySelector<HTMLElement>('[data-netops-info]')!;

  // 导览浮层
  const tourBox = root.querySelector<HTMLElement>('[data-tour]')!;
  const tourBar = root.querySelector<HTMLElement>('[data-tour-bar]')!;
  const tourStepEl = root.querySelector<HTMLElement>('[data-tour-step]')!;
  const tourTitleEl = root.querySelector<HTMLElement>('[data-tour-title]')!;
  const tourTextEl = root.querySelector<HTMLElement>('[data-tour-text]')!;
  const tourSkipBtn = root.querySelector<HTMLButtonElement>('[data-tour-skip]')!;
  const tourPrevBtn = root.querySelector<HTMLButtonElement>('[data-tour-prev]')!;
  const tourApplyBtn = root.querySelector<HTMLButtonElement>('[data-tour-apply]')!;
  const tourNextBtn = root.querySelector<HTMLButtonElement>('[data-tour-next]')!;

  const reduced = prefersReducedMotion();

  let selected: string | null = null;
  let tradDone = false;
  let ontoDone = false;
  let repaired = false;
  let leftOpen = false;
  let rightOpen = false;
  let scene: NetopsScene | null = null;
  let view: PlanView | null = null;
  let userMode: Mode | null = null;
  let sceneView: View = 'topology';
  let autoRotate = false;
  let tourIndex = -1;

  const themeMode = (): Mode =>
    document.documentElement.dataset.theme === 'light' ? 'day' : 'night';
  const mode = () => userMode ?? themeMode();

  const setActiveStage = (idx: number) => {
    stepButtons.forEach((btn, i) => {
      btn.setAttribute('aria-pressed', String(i === idx));
      btn.classList.toggle('is-done', i < idx);
    });
  };

  const setDocks = (nextLeft: boolean, nextRight: boolean) => {
    leftOpen = nextLeft;
    rightOpen = nextRight;
    root.dataset.leftOpen = String(leftOpen);
    root.dataset.rightOpen = String(rightOpen);
    const anyOpen = leftOpen || rightOpen;
    toggleBothBtn.setAttribute('aria-pressed', String(anyOpen));
    const lbl = toggleBothBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) {
      lbl.textContent = anyOpen ? tr('收起两侧', 'Hide panels') : tr('展开对比', 'Show panels');
    }
  };

  const syncViewUi = (nextView: View) => {
    sceneView = nextView;
    root.dataset.view = nextView === 'layers' ? 'layers' : 'city';
    viewButton.setAttribute('aria-pressed', String(nextView === 'layers'));
    const lbl = viewButton.querySelector<HTMLElement>('[data-label]');
    if (lbl)
      lbl.textContent = nextView === 'layers' ? tr('分层', 'Layers') : tr('拓扑', 'Topology');
  };

  // ── 2D 拓扑平面图（右下角 planbox） ──
  const drawPlan = () => {
    const ctx = plan.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const width = plan.clientWidth;
    const height = plan.clientHeight;
    if (!width || !height) return;
    plan.width = Math.round(width * ratio);
    plan.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const css = getComputedStyle(root);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const minX = -430;
    const maxX = 430;
    const minZ = -215;
    const maxZ = 215;
    const pad = 10;
    const scale = Math.min((width - pad * 2) / (maxX - minX), (height - pad * 2) / (maxZ - minZ));
    const ox = width / 2;
    const oy = height / 2;
    const toPlan = (x: number, z: number) => ({ x: ox + x * scale, y: oy + z * scale });

    for (const link of NET_LINKS) {
      const a = byId.get(link.from)!;
      const b = byId.get(link.to)!;
      const pa = toPlan(a.pos[0], a.pos[1]);
      const pb = toPlan(b.pos[0], b.pos[1]);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo((pa.x + pb.x) / 2, pa.y);
      ctx.lineTo((pa.x + pb.x) / 2, pb.y);
      ctx.lineTo(pb.x, pb.y);
      const isBackup = link.kind === 'backup';
      ctx.strokeStyle = isBackup ? (repaired ? '#2fb67c' : '#e24c58') : color('--line-strong');
      ctx.lineWidth = isBackup ? 1.8 : 1.1;
      ctx.setLineDash(isBackup ? [3, 2] : []);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const node of NET_NODES) {
      const p = toPlan(node.pos[0], node.pos[1]);
      const isBackup = node.role === 'backup';
      ctx.fillStyle = isBackup
        ? repaired
          ? '#2fb67c'
          : '#e24c58'
        : node.id === selected
          ? color('--accent')
          : color('--muted');
      const r = node.id === selected ? 4.8 : 3.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      if (node.id === selected) {
        ctx.strokeStyle = color('--ink');
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
    }

    if (view) {
      const p = toPlan(
        Math.max(minX, Math.min(maxX, view.x)),
        Math.max(minZ, Math.min(maxZ, view.z)),
      );
      ctx.save();
      ctx.translate(Math.max(6, Math.min(width - 6, p.x)), Math.max(6, Math.min(height - 6, p.y)));
      ctx.rotate(view.angle);
      ctx.fillStyle = color('--ink');
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(2.8, 3);
      ctx.lineTo(0, 1.5);
      ctx.lineTo(-2.8, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  };

  // ── 右侧点击节点四层详情检查器 ──
  const renderInfo = () => {
    if (!selected) {
      info.hidden = true;
      ontoPane.hidden = false;
      return;
    }
    const node: NetNode | undefined = byId.get(selected);
    if (!node) {
      info.hidden = true;
      ontoPane.hidden = false;
      return;
    }
    const rows = repaired && node.repairedSourceRows ? node.repairedSourceRows : node.sourceRows;
    const subtitle =
      repaired && node.repairedDetailZh
        ? tr(node.repairedDetailZh, node.repairedDetailEn ?? node.repairedDetailZh)
        : tr(node.detailZh, node.detailEn);

    setDocks(leftOpen, true);
    ontoPane.hidden = true;
    info.hidden = false;
    info.innerHTML = `
      <button type="button" class="info-close" data-info-close>${escapeHtml(tr('← 返回动态本体 Agent', '← Back to Ontology Agent'))}</button>
      <p class="info-kind">${escapeHtml(node.inferredClass ?? node.rawClass)}</p>
      <h3 class="info-title">${escapeHtml(node.name)}</h3>
      <p class="info-text">${escapeHtml(subtitle)}</p>
      <p class="info-label">${escapeHtml(tr('底层数据源', 'Data source'))} · ${escapeHtml(node.sourceTable)}</p>
      <dl class="info-row">
        ${rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}
      </dl>
      <p class="info-label">${escapeHtml(tr('虚拟三元组与本体推理', 'Virtual triples & OWL inference'))} · ${escapeHtml(node.mappingId)}</p>
      <pre class="code"><code>${highlight(node.triples(repaired))}</code></pre>
    `;
    info
      .querySelector<HTMLButtonElement>('[data-info-close]')
      ?.addEventListener('click', () => selectNode(null), { signal });
  };

  const syncSceneQuery = () => {
    const run = boundaryQuery.run(repaired);
    scene?.showQuery({
      hits: run.hits.map((h) => ({ id: h.id, label: h.detail, risk: h.risk })),
      plan: run.plan,
      repaired,
    });
  };

  const selectNode = (id: string | null) => {
    selected = id;
    renderInfo();
    drawPlan();
    scene?.select(id);
  };

  // ── 同步沙箱状态（未修复红态 ↔ 已加固绿态） ──
  const syncSandboxState = (nextRepaired: boolean, flyToRepaired = false) => {
    repaired = nextRepaired;
    sandboxPill.dataset.state = repaired ? 'ok' : 'risk';
    sandboxText.textContent = repaired
      ? tr(
          '沙箱状态：主备双路已设防 · 外包 0 穿透 · 门户与线上支付零中断',
          'Sandbox: Primary & backup hardened · Zero breach · Zero downtime',
        )
      : tr(
          '沙箱状态：WAN-BACKUP 漏设拦截 · 断链直穿核心库',
          'Sandbox: WAN-BACKUP missing ACL · Failover exposes Core DB',
        );

    const applyLabel = applySandboxBtn.querySelector<HTMLElement>('[data-label]');
    applySandboxBtn.disabled = !ontoDone;
    applySandboxBtn.setAttribute('aria-pressed', String(repaired));
    if (applyLabel) {
      applyLabel.textContent = repaired
        ? tr('已应用到沙箱（重置）', 'Applied to sandbox (Reset)')
        : tr('应用方案到沙箱', 'Apply fix to sandbox');
    }

    const tourApplyLabel = tourApplyBtn.querySelector<HTMLElement>('[data-label]');
    if (tourApplyLabel) {
      tourApplyLabel.textContent = repaired
        ? tr('已应用（重置）', 'Applied (Reset)')
        : tr('应用到沙箱', 'Apply to sandbox');
    }

    scene?.setRepaired(repaired);
    syncSceneQuery();
    if (flyToRepaired && repaired) {
      setActiveStage(3);
      syncViewUi('layers');
      scene?.focusTour(
        'repaired',
        tr('已加固 · 主备双路 0 穿透', 'Hardened · Zero failover breach'),
      );
    }
    renderInfo();
    drawPlan();
  };

  // ── 彻底重置全部状态（解决「想要重新来」的核心闭环） ──
  const resetAll = (restartTour = true) => {
    selected = null;
    tradDone = false;
    ontoDone = false;
    repaired = false;

    // 还原左侧传统 Agent 面板至「待运行」
    tradBadge.dataset.state = 'idle';
    tradBadge.textContent = tr('待运行', 'Ready');
    tradEmpty.hidden = false;
    tradBody.hidden = true;
    const tradLbl = runTradBtn.querySelector<HTMLElement>('[data-label]');
    if (tradLbl) tradLbl.textContent = tr('运行传统 AI Agent', 'Run Traditional Agent');

    // 还原右侧动态本体面板至「待运行」
    ontoBadge.dataset.state = 'idle';
    ontoBadge.textContent = tr('待运行', 'Ready');
    ontoEmpty.hidden = false;
    ontoBody.hidden = true;
    applySandboxBtn.disabled = true;
    applySandboxBtn.setAttribute('aria-pressed', 'false');
    const ontoLbl = runOntoBtn.querySelector<HTMLElement>('[data-label]');
    if (ontoLbl) ontoLbl.textContent = tr('运行动态本体 Agent', 'Run Ontology Agent');

    // 还原节点检查器、沙箱与三维视角
    info.hidden = true;
    ontoPane.hidden = false;
    scene?.focusTour(null);
    syncSandboxState(false, false);
    setActiveStage(0);
    syncViewUi('topology');

    if (restartTour) {
      showTourStep(0);
    } else {
      tourIndex = -1;
      tourBox.hidden = true;
      setDocks(false, false);
      scene?.setView('topology');
    }
  };

  // ── 运行左侧：传统 AI Agent ──
  const runTraditional = (withFocus = true) => {
    selectNode(null);
    setActiveStage(1);
    tradDone = true;
    tradBadge.dataset.state = 'risk';
    tradBadge.textContent = 'Batfish 2/3';
    tradEmpty.hidden = true;
    tradBody.hidden = false;
    const lbl = runTradBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = tr('重新运行传统 Agent', 'Re-run Traditional Agent');
    if (repaired) syncSandboxState(false);
    if (withFocus) {
      syncViewUi('topology');
      scene?.focusTour('trad-breach', tr('断链直穿核心数据库！', 'Failover breaches Core DB!'));
    }
    drawPlan();
  };

  // ── 运行右侧：动态本体 + Batfish + Agent ──
  const runOntology = (withFocus = true) => {
    selectNode(null);
    setActiveStage(2);
    ontoDone = true;
    ontoBadge.dataset.state = 'ok';
    ontoBadge.textContent = 'Batfish 3/3';
    ontoEmpty.hidden = true;
    ontoBody.hidden = false;
    applySandboxBtn.disabled = false;
    const lbl = runOntoBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = tr('重新运行本体 Agent', 'Re-run Ontology Agent');
    if (withFocus) {
      syncViewUi('layers');
      syncSceneQuery();
      scene?.focusTour('onto-layers', tr('OWL 公理自动识别安全边界', 'OWL axiom flags WAN-BACKUP'));
    }
    drawPlan();
  };

  // ── 5 步沉浸式导览（伴随三维镜头平滑缩放与两侧停靠栏自动收放） ──
  const TOUR: TourStepDef[] = [
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      title: tr(
        '任务目标：禁止外包访问核心库，保障业务零中断',
        'Task: Block partner from Core DB with zero downtime',
      ),
      text: tr(
        '这是一套 5 台原生思科路由器组成的企业双线网络：外包商经由主备双线接入机房网关（DC-GW），右侧是门户网站、核心数据库与支撑线上支付的风控库。本次任务要求彻底阻断外包访问核心库，同时确保门户与线上支付零中断。',
        'Five native Cisco IOS routers connect an external partner over primary and backup WAN links to the data-center gateway (DC-GW) and core assets. The goal: block partner access to core databases while keeping the portal and online payment running.',
      ),
      enter() {
        selectNode(null);
        setActiveStage(0);
        syncViewUi('topology');
        scene?.focusTour(
          'overview',
          tr('保护目标：核心数据库与风控库', 'Target: Protect Core DB & Risk Cache'),
        );
      },
    },
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      title: tr(
        '隐蔽风险：主链已拦截，闲置备链 WAN-BACKUP 漏设防',
        'Hidden risk: Idle WAN-BACKUP is missing ACL',
      ),
      text: tr(
        '镜头聚焦左侧双线边界：主链路 EDGE-PRIMARY 平时走流且已配置拦截；但备用链路 WAN-BACKUP 平时没有流量且漏设了 ACL。一旦主链断线切换，外包流量就会经闲置备链直穿核心数据库。',
        'Zooming into the dual-WAN edge: primary link EDGE-PRIMARY carries live traffic with an ACL, whereas idle backup WAN-BACKUP has no traffic and no ACL. On failover, partner traffic bypasses directly into the core database.',
      ),
      enter() {
        selectNode(null);
        setActiveStage(0);
        syncViewUi('topology');
        scene?.focusTour('backup-risk', tr('闲置备链 · 漏设拦截', 'Idle backup · Missing ACL'));
      },
    },
    {
      stageIdx: 1,
      leftOpen: true,
      rightOpen: false,
      title: tr(
        '传统 AI Agent：黑盒 CLI 输出 + 漏改备链（2/3）',
        'Traditional AI Agent: Black-box CLI & failover breach (2/3)',
      ),
      text: tr(
        '左侧展开传统 AI Agent：它只读取零散文本和活跃路径，看到主链已有拦截就误判达标，只返回几行原始 CLI 片段，用户看不出改了什么、有没有隐患。三维场景中红点实时演示：主链断线后外包直穿核心库！',
        'The Traditional AI Agent opens on the left outside the 3D scene: it reads raw configs, sees the active primary ACL, and stops—returning raw CLI lines operators cannot audit while failover traffic breaches the core DB.',
      ),
      enter() {
        runTraditional(true);
      },
    },
    {
      stageIdx: 2,
      leftOpen: false,
      rightOpen: true,
      title: tr(
        '动态本体 + Batfish + Agent：公理补盲 + 双态验证（3/3）',
        'Dynamic Ontology + Batfish: Axiom discovery & 3/3 check',
      ),
      text: tr(
        '右侧展开动态本体方案：三维场景自动展开为四层 VKG 结构，顶层 OWL 公理自动揪出闲置备链 WAN-BACKUP，调用受控加固 Action 并经 Batfish 改前验证正常态与断链双态，全部 3/3 通过并输出清晰的白盒结论。',
        'The Dynamic Ontology panel opens on the right while the 3D scene unfolds into four VKG layers: OWL axioms flag idle WAN-BACKUP, invoke a constrained hardening Action, and pass all 3/3 Batfish checks.',
      ),
      enter() {
        runOntology(true);
      },
    },
    {
      stageIdx: 3,
      leftOpen: true,
      rightOpen: true,
      showApply: true,
      title: tr(
        '一键应用到沙箱：实时加固与双 Agent 闭环对比',
        'Apply to sandbox: Live hardening & side-by-side audit',
      ),
      text: tr(
        '左右对比栏现已并排展开在三维图外侧。点击「应用到沙箱」即可将编译好的思科隔离配置实时下发到沙箱：观察 WAN-BACKUP 由红转绿。你也可以随时收起任意侧栏，或点击左下角「重新开始」从头再走一遍。',
        'Both comparison panels sit cleanly outside the 3D canvas. Click "Apply to sandbox" to deploy the compiled Cisco ACL and watch WAN-BACKUP turn emerald. Collapse either panel or click "Restart tour" anytime.',
      ),
      enter() {
        if (!tradDone) runTraditional(false);
        if (!ontoDone) runOntology(false);
        setActiveStage(repaired ? 3 : 2);
        syncViewUi('layers');
        scene?.focusTour(
          repaired ? 'repaired' : 'onto-layers',
          repaired
            ? tr('已加固 · 主备双路 0 穿透', 'Hardened · Zero breach')
            : tr('点击按钮应用方案到沙箱', 'Ready to apply fix to sandbox'),
        );
      },
    },
  ];

  const showTourStep = (index: number) => {
    tourIndex = Math.max(0, Math.min(TOUR.length - 1, index));
    const step = TOUR[tourIndex];
    tourBox.hidden = false;
    setDocks(step.leftOpen, step.rightOpen);
    tourStepEl.textContent = `${tourIndex + 1} / ${TOUR.length}`;
    tourTitleEl.textContent = step.title;
    tourTextEl.textContent = step.text;
    tourBar.style.width = `${((tourIndex + 1) / TOUR.length) * 100}%`;
    tourPrevBtn.disabled = tourIndex === 0;
    tourApplyBtn.hidden = !step.showApply;
    const isLast = tourIndex === TOUR.length - 1;
    tourNextBtn.textContent = isLast ? tr('完成导览', 'Finish tour') : tr('下一步', 'Next');
    step.enter();
  };

  const endTour = () => {
    tourIndex = -1;
    tourBox.hidden = true;
    scene?.focusTour(null);
    scene?.resetView();
  };

  // ── 绑定按钮事件 ──
  restartButton.addEventListener('click', () => resetAll(true), { signal });
  tourSkipBtn.addEventListener('click', endTour, { signal });
  tourPrevBtn.addEventListener('click', () => tourIndex > 0 && showTourStep(tourIndex - 1), {
    signal,
  });
  tourNextBtn.addEventListener(
    'click',
    () => (tourIndex >= TOUR.length - 1 ? endTour() : showTourStep(tourIndex + 1)),
    { signal },
  );
  tourApplyBtn.addEventListener(
    'click',
    () => {
      if (!ontoDone) runOntology(false);
      syncSandboxState(!repaired, !repaired);
    },
    { signal },
  );

  // 左右侧栏收起/展开控制
  toggleLeftBtn.addEventListener('click', () => setDocks(false, rightOpen), { signal });
  toggleRightBtn.addEventListener('click', () => setDocks(leftOpen, false), { signal });
  expandLeftBtn.addEventListener('click', () => setDocks(true, rightOpen), { signal });
  expandRightBtn.addEventListener('click', () => setDocks(leftOpen, true), { signal });
  toggleBothBtn.addEventListener(
    'click',
    () => {
      const anyOpen = leftOpen || rightOpen;
      setDocks(!anyOpen, !anyOpen);
    },
    { signal },
  );

  runTradBtn.addEventListener(
    'click',
    () => {
      if (tourIndex >= 0) {
        tourBox.hidden = true;
        tourIndex = -1;
      }
      setDocks(true, rightOpen);
      runTraditional(true);
    },
    { signal },
  );

  runOntoBtn.addEventListener(
    'click',
    () => {
      if (tourIndex >= 0) {
        tourBox.hidden = true;
        tourIndex = -1;
      }
      setDocks(leftOpen, true);
      runOntology(true);
    },
    { signal },
  );

  applySandboxBtn.addEventListener(
    'click',
    () => {
      if (!ontoDone) runOntology(false);
      syncSandboxState(!repaired, !repaired);
    },
    { signal },
  );

  // 顶部 4 步流程条点击跳转
  stepButtons.forEach((btn, i) => {
    btn.addEventListener(
      'click',
      () => {
        if (i === 0) resetAll(true);
        else if (i === 1) showTourStep(2);
        else if (i === 2) showTourStep(3);
        else {
          if (!tradDone) runTraditional(false);
          if (!ontoDone) runOntology(false);
          showTourStep(4);
          syncSandboxState(true, true);
        }
      },
      { signal },
    );
  });

  viewButton.addEventListener(
    'click',
    () => {
      const next: View = sceneView === 'layers' ? 'topology' : 'layers';
      syncViewUi(next);
      scene?.setView(next);
    },
    { signal },
  );

  modeButton.addEventListener(
    'click',
    () => {
      userMode = mode() === 'night' ? 'day' : 'night';
      const isNight = userMode === 'night';
      modeButton.setAttribute('aria-pressed', String(isNight));
      const lbl = modeButton.querySelector<HTMLElement>('[data-label]');
      if (lbl) lbl.textContent = isNight ? tr('夜晚', 'Night') : tr('白天', 'Day');
      scene?.setMode(userMode);
      drawPlan();
    },
    { signal },
  );

  rotateButton.addEventListener(
    'click',
    () => {
      autoRotate = !autoRotate;
      rotateButton.setAttribute('aria-pressed', String(autoRotate));
      scene?.setAutoRotate(autoRotate);
    },
    { signal },
  );

  resetButton.addEventListener(
    'click',
    () => {
      selectNode(null);
      scene?.resetView();
    },
    { signal },
  );

  // 全屏切换 + F 快捷键
  const toggleFullscreen = () => {
    if (document.fullscreenElement === stage) {
      void document.exitFullscreen();
    } else {
      void stage.requestFullscreen?.();
    }
  };
  fsButton.addEventListener('click', toggleFullscreen, { signal });
  document.addEventListener(
    'fullscreenchange',
    () => {
      const full = document.fullscreenElement === stage;
      stage.classList.toggle('is-fullscreen', full);
      fsButton.setAttribute('aria-pressed', String(full));
    },
    { signal },
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') toggleFullscreen();
      }
    },
    { signal },
  );

  // 点击 2D 拓扑平面图选中对应路由器/资产
  plan.addEventListener(
    'click',
    (e) => {
      const rect = plan.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const pad = 10;
      const scale = Math.min((rect.width - pad * 2) / 860, (rect.height - pad * 2) / 430);
      const ox = rect.width / 2;
      const oy = rect.height / 2;
      let best: string | null = null;
      let bestDist = 18;
      for (const n of NET_NODES) {
        const nx = ox + n.pos[0] * scale;
        const ny = oy + n.pos[1] * scale;
        const d = Math.hypot(px - nx, py - ny);
        if (d < bestDist) {
          bestDist = d;
          best = n.id;
        }
      }
      if (best) selectNode(best === selected ? null : best);
    },
    { signal },
  );

  // 监听站点深浅主题切换
  const themeObserver = new MutationObserver(() => {
    if (!userMode) {
      const m = themeMode();
      modeButton.setAttribute('aria-pressed', String(m === 'night'));
      const lbl = modeButton.querySelector<HTMLElement>('[data-label]');
      if (lbl) lbl.textContent = m === 'night' ? tr('夜晚', 'Night') : tr('白天', 'Day');
      scene?.setMode(m);
      drawPlan();
    }
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  signal.addEventListener('abort', () => themeObserver.disconnect());

  // 按需加载 Three.js 场景，就绪后自动开启 5 步交互导览
  const mountScene = async () => {
    if (scene || signal.aborted) return;
    if (!webglAvailable()) {
      status.textContent = tr(
        '当前浏览器不支持 WebGL，可直接使用左右双 Agent 面板与拓扑图交互。',
        'WebGL unavailable; use the dual-Agent panels directly.',
      );
      setDocks(true, true);
      runTraditional(false);
      runOntology(false);
      return;
    }
    status.textContent = tr('正在加载三维网络与动态本体舞台...', 'Loading 3D VKG scene...');
    const { createNetopsScene } = await import('./scene');
    if (signal.aborted) return;
    scene = createNetopsScene(
      viewport,
      pinLayer,
      {
        onSelect: (id) => {
          selected = id;
          renderInfo();
          drawPlan();
        },
        onView: (v) => {
          view = v;
          drawPlan();
        },
        onPhase: () => {},
      },
      { mode: mode(), view: 'topology', repaired, reducedMotion: reduced },
    );
    status.textContent = '';
    stage.classList.add('is-ready');
    syncSceneQuery();
    showTourStep(0);
  };

  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        void mountScene();
      }
    },
    { rootMargin: '120px' },
  );
  io.observe(stage);

  signal.addEventListener('abort', () => {
    io.disconnect();
    scene?.dispose();
    scene = null;
  });

  syncViewUi('topology');
  setDocks(false, false);
  modeButton.setAttribute('aria-pressed', String(mode() === 'night'));
  const initModeLabel = modeButton.querySelector<HTMLElement>('[data-label]');
  if (initModeLabel) {
    initModeLabel.textContent = mode() === 'night' ? tr('夜晚', 'Night') : tr('白天', 'Day');
  }
  syncSandboxState(false);
}
