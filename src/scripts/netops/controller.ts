/**
 * “VKG × 网络运维与动态本体”示例页面控制（2021 Facebook 全球断网简化复现）：
 * - 三栏外置停靠布局：左右双 Agent 对比栏位于三维图外侧，绝不遮挡画面，支持独立收起/展开
 * - 7 步沉浸式三维导览：完整展示「事件背景 → 连锁风险 → 传统 Agent 原始输入 → 传统 Agent 盲改雪崩 → Batfish+本体处理后输入 → 动态本体安全门禁 → 应用到沙箱并排对比」
 * - 支持「重新开始」彻底重置全部运行状态与沙箱配置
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
  const backboneQuery = netQueries()[0];
  const stage = root.querySelector<HTMLElement>('[data-netops-stage]')!;
  const viewport = root.querySelector<HTMLElement>('[data-netops-viewport]')!;
  const pinLayer = root.querySelector<HTMLElement>('[data-netops-pins]')!;
  const status = root.querySelector<HTMLElement>('[data-netops-status]')!;
  const stepButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-netops-step]')];
  const sandboxPill = root.querySelector<HTMLElement>('[data-sandbox-pill]')!;
  const sandboxText = root.querySelector<HTMLElement>('[data-sandbox-text]')!;
  const plan = root.querySelector<HTMLCanvasElement>('[data-netops-plan]')!;

  // 停靠侧栏收起/展开按钮与滚动容器
  const toggleLeftBtn = root.querySelector<HTMLButtonElement>('[data-toggle-left]')!;
  const toggleRightBtn = root.querySelector<HTMLButtonElement>('[data-toggle-right]')!;
  const expandLeftBtn = root.querySelector<HTMLButtonElement>('[data-expand-left]')!;
  const expandRightBtn = root.querySelector<HTMLButtonElement>('[data-expand-right]')!;
  const toggleBothBtn = root.querySelector<HTMLButtonElement>('[data-toggle-both]')!;
  const leftScroll = root.querySelector<HTMLElement>('[data-left-scroll]')!;
  const rightScroll = root.querySelector<HTMLElement>('[data-right-scroll]')!;

  // 工具栏按钮
  const restartButton = root.querySelector<HTMLButtonElement>('[data-netops-restart]')!;
  const viewButton = root.querySelector<HTMLButtonElement>('[data-netops-view]')!;
  const rotateButton = root.querySelector<HTMLButtonElement>('[data-netops-rotate]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-netops-reset]')!;
  const fsButton = root.querySelector<HTMLButtonElement>('[data-netops-fullscreen]')!;

  // 左侧传统 AI Agent 面板
  const tradBadge = root.querySelector<HTMLElement>('[data-trad-badge]')!;
  const runTradBtn = root.querySelector<HTMLButtonElement>('[data-run-trad]')!;
  const tradInputCard = root.querySelector<HTMLElement>('[data-trad-input-card]')!;
  const tradEmpty = root.querySelector<HTMLElement>('[data-trad-empty]')!;
  const tradBody = root.querySelector<HTMLElement>('[data-trad-body]')!;

  // 右侧动态本体 + Batfish + Agent 面板 & 四层检查器
  const ontoPane = root.querySelector<HTMLElement>('[data-onto-pane]')!;
  const ontoBadge = root.querySelector<HTMLElement>('[data-onto-badge]')!;
  const runOntoBtn = root.querySelector<HTMLButtonElement>('[data-run-onto]')!;
  const applySandboxBtn = root.querySelector<HTMLButtonElement>('[data-apply-sandbox]')!;
  const ontoInputCard = root.querySelector<HTMLElement>('[data-onto-input-card]')!;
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
  let outageShown = false;
  let leftOpen = false;
  let rightOpen = false;
  let scene: NetopsScene | null = null;
  let view: PlanView | null = null;
  let sceneView: View = 'topology';
  let autoRotate = false;
  let tourIndex = -1;

  const themeMode = (): Mode =>
    document.documentElement.dataset.theme === 'light' ? 'day' : 'night';
  const mode = () => themeMode();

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

  const setInputHighlight = (which: 'trad' | 'onto' | null) => {
    tradInputCard.classList.toggle('is-focus-box', which === 'trad');
    ontoInputCard.classList.toggle('is-focus-box', which === 'onto');
    if (which === 'trad') leftScroll.scrollTop = 0;
    if (which === 'onto') rightScroll.scrollTop = 0;
  };

  const syncViewUi = (nextView: View) => {
    sceneView = nextView;
    root.dataset.view = nextView === 'layers' ? 'layers' : 'city';
    viewButton.setAttribute('aria-pressed', String(nextView === 'layers'));
    const lbl = viewButton.querySelector<HTMLElement>('[data-label]');
    if (lbl)
      lbl.textContent = nextView === 'layers' ? tr('分层', 'Layers') : tr('拓扑', 'Topology');
  };

  // ── 2D 拓扑平面图 ──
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
    const minX = -495;
    const maxX = 495;
    const minZ = -235;
    const maxZ = 235;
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
      const isDashed = link.kind === 'healthcheck' || link.kind === 'mgmt';
      if (repaired) {
        ctx.strokeStyle =
          link.kind === 'backbone-a'
            ? '#f2b35e'
            : link.kind === 'backbone-b' || link.kind === 'public' || isDashed
              ? '#2fb67c'
              : color('--line-strong');
      } else if (outageShown && link.kind !== 'core') {
        ctx.strokeStyle = '#e24c58';
      } else {
        ctx.strokeStyle =
          link.kind === 'healthcheck'
            ? '#f2b35e'
            : link.kind === 'mgmt'
              ? '#e24c58'
              : color('--line-strong');
      }
      ctx.lineWidth = isDashed ? 1.6 : 1.2;
      ctx.setLineDash(isDashed ? [3, 2] : []);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const node of NET_NODES) {
      const p = toPlan(node.pos[0], node.pos[1]);
      let fill = color('--muted');
      if (repaired) {
        if (node.id === 'bb-a') fill = '#f2b35e';
        else if (
          node.id === 'bb-b' ||
          node.id === 'dns-01' ||
          node.id === 'dns-02' ||
          node.id === 'opsmgmt'
        ) {
          fill = '#2fb67c';
        }
      } else if (
        outageShown &&
        (node.id === 'bb-a' ||
          node.id === 'bb-b' ||
          node.id === 'dns-01' ||
          node.id === 'dns-02' ||
          node.id === 'opsmgmt')
      ) {
        fill = '#e24c58';
      } else if (node.id === selected) {
        fill = color('--accent');
      } else if (node.role === 'dns') {
        fill = '#f2b35e';
      } else if (node.id === 'opsmgmt') {
        fill = '#e24c58';
      }
      ctx.fillStyle = fill;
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

  // ── 右侧点击节点四层检查器 ──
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
      <h3 class="info-title">${escapeHtml(node.role === 'asset' ? tr(node.name, node.labelEn) : node.name)}</h3>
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
    const run = backboneQuery.run(repaired);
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

  // ── 同步沙箱状态（待维护风险态 / 灾难断网态 / 安全分阶段维护绿态） ──
  const syncSandboxState = (nextRepaired: boolean, flyToRepaired = false) => {
    repaired = nextRepaired;
    if (repaired) outageShown = false;

    sandboxPill.dataset.state = repaired ? 'ok' : 'risk';
    sandboxText.textContent = repaired
      ? tr(
          '沙箱状态：BACKBONE-A 安全单链排空 · BACKBONE-B 全量承载 · DNS 与运维零中断',
          'Sandbox: BACKBONE-A safely drained · BACKBONE-B active · DNS & Ops online',
        )
      : outageShown
        ? tr(
            '灾难演示：骨干主备全断 → DNS 撤销公网 BGP → 全球失联且运维被反锁！',
            'Outage: Both backbones cut -> DNS withdrew BGP -> Global blackout & ops locked out!',
          )
        : tr(
            '沙箱状态：待执行骨干网容量维护（存在全网级联断网与运维反锁风险）',
            'Sandbox: Pending backbone maintenance (cascading outage & lockout risk)',
          );

    const applyLabel = applySandboxBtn.querySelector<HTMLElement>('[data-label]');
    applySandboxBtn.disabled = !ontoDone;
    applySandboxBtn.setAttribute('aria-pressed', String(repaired));
    if (applyLabel) {
      applyLabel.textContent = repaired
        ? tr('已应用安全方案（重置）', 'Safe plan applied (Reset)')
        : tr('应用安全方案到沙箱', 'Apply safe plan to sandbox');
    }

    const tourApplyLabel = tourApplyBtn.querySelector<HTMLElement>('[data-label]');
    if (tourApplyLabel) {
      tourApplyLabel.textContent = repaired
        ? tr('已应用（重置）', 'Applied (Reset)')
        : tr('应用安全方案到沙箱', 'Apply safe plan');
    }

    scene?.setRepaired(repaired);
    syncSceneQuery();
    if (flyToRepaired && repaired) {
      setActiveStage(3);
      syncViewUi('topology');
      scene?.focusTour(
        'repaired',
        tr('安全分阶段维护 · BACKBONE-B 稳定承载', 'Staged maintenance · BACKBONE-B active'),
      );
    }
    renderInfo();
    drawPlan();
  };

  // ── 彻底重置全部状态 ──
  const resetAll = (restartTour = true) => {
    selected = null;
    tradDone = false;
    ontoDone = false;
    repaired = false;
    outageShown = false;

    tradBadge.dataset.state = 'idle';
    tradBadge.textContent = tr('待运行', 'Ready');
    tradEmpty.hidden = false;
    tradBody.hidden = true;
    const tradLbl = runTradBtn.querySelector<HTMLElement>('[data-label]');
    if (tradLbl) tradLbl.textContent = tr('运行传统 AI Agent', 'Run Traditional Agent');

    ontoBadge.dataset.state = 'idle';
    ontoBadge.textContent = tr('待运行', 'Ready');
    ontoEmpty.hidden = false;
    ontoBody.hidden = true;
    applySandboxBtn.disabled = true;
    applySandboxBtn.setAttribute('aria-pressed', 'false');
    const ontoLbl = runOntoBtn.querySelector<HTMLElement>('[data-label]');
    if (ontoLbl) ontoLbl.textContent = tr('运行动态本体 Agent', 'Run Ontology Agent');

    setInputHighlight(null);
    info.hidden = true;
    ontoPane.hidden = false;
    scene?.setOutage(false);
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

  // ── 运行左侧：传统 AI Agent（输出 0/3 + 触发全网级联雪崩动画） ──
  const runTraditional = (withFocus = true) => {
    selectNode(null);
    setActiveStage(1);
    tradDone = true;
    outageShown = !repaired;
    tradBadge.dataset.state = 'risk';
    tradBadge.textContent = 'Batfish 0/3';
    tradEmpty.hidden = true;
    tradBody.hidden = false;
    const lbl = runTradBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = tr('重新运行传统 Agent', 'Re-run Traditional Agent');
    if (repaired) syncSandboxState(false, false);
    else {
      sandboxPill.dataset.state = 'risk';
      sandboxText.textContent = tr(
        '灾难演示：骨干主备全断 → DNS 撤销公网 BGP → 全球失联且运维被反锁！',
        'Outage: Both backbones cut -> DNS withdrew BGP -> Global blackout & ops locked out!',
      );
    }
    if (withFocus) {
      setInputHighlight(null);
      syncViewUi('topology');
      scene?.focusTour(
        'trad-outage',
        tr('DNS 自动撤销 BGP · 全球失联 + 运维反锁！', 'DNS withdrew BGP · Blackout & lockout!'),
      );
      // 滚到输出区域让用户一眼看到 0/3 验收失败
      requestAnimationFrame(() => {
        tradBody.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
      });
    }
    drawPlan();
  };

  // ── 运行右侧：动态本体 + Batfish + Agent（门禁拦截 + 安全分阶段方案 3/3） ──
  const runOntology = (withFocus = true) => {
    selectNode(null);
    setActiveStage(2);
    ontoDone = true;
    outageShown = false;
    ontoBadge.dataset.state = 'ok';
    ontoBadge.textContent = 'Batfish 3/3';
    ontoEmpty.hidden = true;
    ontoBody.hidden = false;
    applySandboxBtn.disabled = false;
    const lbl = runOntoBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = tr('重新运行本体 Agent', 'Re-run Ontology Agent');
    if (!repaired) {
      sandboxPill.dataset.state = 'risk';
      sandboxText.textContent = tr(
        'Batfish 改前门禁通过（3/3）：已拦截全量断链，可一键应用安全单链排空方案',
        'Batfish gate passed (3/3): Bulk cut blocked — ready to apply staged drain',
      );
    }
    if (withFocus) {
      setInputHighlight(null);
      syncViewUi('layers');
      syncSceneQuery();
      scene?.focusTour(
        'onto-safe',
        tr(
          '门禁拦截全量断链 · 仅排空 BACKBONE-A（3/3）',
          'Bulk cut blocked · Drain BACKBONE-A only',
        ),
      );
      requestAnimationFrame(() => {
        ontoBody.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
      });
    }
    drawPlan();
  };

  // ── 7 步沉浸式导览（显式对比双 Agent 的「输入」与「执行输出」） ──
  const TOUR: TourStepDef[] = [
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      title: tr(
        '真实事件背景：2021 Facebook 全球断网 6 小时简化复现',
        'Real Incident: 2021 Facebook 6-Hour Global Outage (Simplified)',
      ),
      text: tr(
        '2021 年 10 月 4 日，一次常规的骨干网容量评估维护意外切断了连接核心机房的全部骨干链路，导致 Facebook / Instagram / WhatsApp 从互联网消失 6 小时。本场景用 11 台思科路由器与 3 大平面复现这一经典运维任务：安全下线骨干链路维护，同时确保业务不断、运维不失联。',
        'On Oct 4, 2021, a routine backbone capacity maintenance cut all backbone links to core data centers, erasing Facebook/Instagram/WhatsApp for 6 hours. This 14-node Cisco network reproduces the exact operational challenge: perform backbone maintenance with zero global outage or lockout.',
      ),
      enter() {
        selectNode(null);
        setInputHighlight(null);
        setActiveStage(0);
        outageShown = false;
        syncViewUi('topology');
        scene?.focusTour(
          'overview',
          tr('例行维护任务：评估骨干网容量', 'Routine task: Backbone capacity maintenance'),
        );
        drawPlan();
      },
    },
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      title: tr(
        '隐患 ①：骨干全断 → 双权威 DNS 自动撤销公网 BGP',
        'Risk ①: Backbone Cut -> Dual DNS Withdraws Public BGP',
      ),
      text: tr(
        '镜头聚焦骨干与边缘区：双权威 DNS（DNS-EDGE-01 / 02）配置了自动健康探活——一旦主备骨干（BACKBONE-A 与 BACKBONE-B）同时断开、连不到核心机房，它们就会自动撤销公网 BGP 路由宣告，让全球三区用户瞬间“找不到”网站。',
        'Zooming into the backbone & DNS edge: DNS-EDGE-01 and 02 run automated health probes—if both BACKBONE-A and BACKBONE-B lose connectivity to the core data centers, they automatically withdraw public BGP routes, erasing the service globally.',
      ),
      enter() {
        selectNode(null);
        setInputHighlight(null);
        setActiveStage(0);
        outageShown = false;
        syncViewUi('topology');
        scene?.focusTour(
          'cascade-risk',
          tr('DNS-EDGE：骨干全断即撤销公网 BGP', 'DNS-EDGE: Auto-withdraws BGP on backbone loss'),
        );
        drawPlan();
      },
    },
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      title: tr(
        '隐患 ②：带内耦合反锁 → 远程运维通道随之失联',
        'Risk ②: In-Band Coupling -> Remote Ops Locked Out',
      ),
      text: tr(
        '镜头转向右下角「远程运维通道」：它并非独立带外网络，而是与生产业务共用同一张骨干网与权威 DNS。一旦骨干全断并触发 DNS 撤路由，工程师的远程登录与回滚通道也会同步中断，彻底被锁在系统门外。',
        'Panning to Remote Ops Mgmt on the bottom-right: it is not truly out-of-band—it shares the same backbone and DNS. Once both backbones are severed and BGP is withdrawn, remote recovery is cut off and engineers are locked out.',
      ),
      enter() {
        selectNode(null);
        setInputHighlight(null);
        setActiveStage(0);
        outageShown = false;
        syncViewUi('topology');
        scene?.focusTour(
          'mgmt-lockout',
          tr('远程运维：共用生产骨干，断网即被反锁', 'Remote Ops: Shares backbone -> lockout risk'),
        );
        drawPlan();
      },
    },
    {
      stageIdx: 1,
      leftOpen: true,
      rightOpen: false,
      title: tr(
        '输入 ①：给传统 AI Agent 的原始输入（零散 .cfg 裸文本）',
        'Input ①: Raw Input to Traditional AI Agent',
      ),
      text: tr(
        '请看左侧亮框中的「INPUT」：传统 AI Agent 拿到的只是自然语言维护工单 + 分散在 11 份思科文件里的原始配置行（约 3,400 tokens）。这些裸文本里没有任何“主备骨干不可同断”“双 DNS 自动撤路由”或“运维同网耦合”的高层语义关联。',
        'Look at the highlighted INPUT box on the left: the Traditional AI Agent receives only a plain-text ticket plus raw Cisco CLI lines scattered across 11 files (~3,400 tokens), with zero semantic link between redundancy, dual DNS BGP withdrawal, or ops lockout.',
      ),
      enter() {
        selectNode(null);
        setActiveStage(1);
        outageShown = false;
        // 仅展示输入，隐藏尚未执行的输出
        if (!tradDone) {
          tradEmpty.hidden = false;
          tradBody.hidden = true;
        }
        setInputHighlight('trad');
        syncViewUi('topology');
        scene?.focusTour(
          'trad-input',
          tr('传统 Agent 仅见零散 .cfg 裸文本', 'Traditional Agent sees raw .cfg lines only'),
        );
        drawPlan();
      },
    },
    {
      stageIdx: 1,
      leftOpen: true,
      rightOpen: false,
      title: tr(
        '传统 AI Agent 执行结果：盲改批量断链引发全网雪崩（0/3）',
        'Traditional AI Agent Execution: Bulk Shutdown Triggers Outage (0/3)',
      ),
      text: tr(
        '传统 Agent 看到工单要求“下线骨干 BGP”，便直接生成批量 shutdown 脚本同时切断 BACKBONE-A 与 BACKBONE-B！三维场景中的红色脉冲实时重演当年惨剧：骨干全断 → DNS-EDGE 自动撤销公网 BGP → 全球失联且远程运维彻底反锁（Batfish 0/3 全挂）。',
        'Following the literal ticket, the Traditional Agent shuts down both BACKBONE-A and BACKBONE-B together. Crimson pulses replay the 2021 catastrophe in 3D: both backbones severed -> DNS-EDGE withdraws public BGP -> global blackout & remote ops locked out (0/3).',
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
        '输入 ②：经 Batfish + 动态本体处理后的输入（结构化语义图谱）',
        'Input ②: Batfish + Dynamic Ontology Preprocessed Input',
      ),
      text: tr(
        '现在看右侧亮框中的「VKG + BATFISH」输入，同时三维图展开为四层 VKG 结构：Batfish 先把 11 份思科配置算清全网 BGP 最小割与 SLA 探活规则，再经 OBDA 映射与 OWL 2 RL 公理推导，压缩成约 410 tokens 的强语义输入——明确标出“骨干最小冗余 ≥ 1”“双 DNS 自动撤路由触发器”和“运维传递反锁链”！',
        'Now look at the highlighted VKG + BATFISH input on the right as the 3D view unfolds into 4 VKG layers: Batfish resolves real BGP cutsets & SLA probes across 11 routers, and OWL 2 RL distills them into ~410 tokens of explicit constraints—backbone minActive >= 1, dual DNS BGP triggers, and ops lockout chain.',
      ),
      enter() {
        selectNode(null);
        setActiveStage(2);
        outageShown = false;
        if (!ontoDone) {
          ontoEmpty.hidden = false;
          ontoBody.hidden = true;
        }
        if (!repaired) {
          sandboxPill.dataset.state = 'risk';
          sandboxText.textContent = tr(
            'Batfish + OWL 语义解析完成：已识别骨干冗余约束、DNS 撤路由与运维反锁链',
            'Batfish + OWL context ready: Backbone redundancy, DNS trigger & ops lockout exposed',
          );
        }
        setInputHighlight('onto');
        syncViewUi('layers');
        syncSceneQuery();
        scene?.focusTour(
          'onto-input',
          tr('Batfish 解析 + OWL 公理生成结构化输入', 'Batfish + OWL distills structured input'),
        );
        drawPlan();
      },
    },
    {
      stageIdx: 2,
      leftOpen: false,
      rightOpen: true,
      title: tr(
        '动态本体 + Batfish + Agent：改前门禁拦截与安全单链排空（3/3）',
        'Dynamic Ontology + Batfish Execution: Guardrail & Staged Drain (3/3)',
      ),
      text: tr(
        '基于这份高质量语义输入，Agent 拒绝并发断链，自动调用受约束动作 act:DrainBackboneLink 仅对 BACKBONE-A 做优雅排空并锁定 BACKBONE-B 兜底承载；Batfish 改前级联差分验证 3/3 全部通过，输出白盒可审计结论与标准思科配置。',
        'Armed with this structured input, the Agent rejects bulk shutdown and invokes constrained act:DrainBackboneLink to gracefully drain BACKBONE-A while locking BACKBONE-B active. Batfish pre-change cascade diff passes 3/3 with a white-box audit trail.',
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
        '左右完整对比 & 一键应用安全方案到沙箱',
        'Full Side-by-Side Comparison & Apply Safe Plan to Sandbox',
      ),
      text: tr(
        '左右两侧现已并排展开在三维图外侧，可直观对比双 Agent 的「输入差异」与「输出/验收差异」。点击「应用安全方案到沙箱」，观察三维网络进入安全分阶段维护态：BACKBONE-A 琥珀色排空、BACKBONE-B 与权威 DNS、远程运维全部绿色畅通！',
        'Both panels now sit side-by-side outside the 3D scene so you can compare both Input and Output directly. Click "Apply safe plan" to watch BACKBONE-A drain in amber while BACKBONE-B, DNS-EDGE and Remote Ops stay green and online.',
      ),
      enter() {
        setInputHighlight(null);
        if (!tradDone) runTraditional(false);
        if (!ontoDone) runOntology(false);
        setActiveStage(repaired ? 3 : 2);
        syncViewUi(repaired ? 'topology' : 'layers');
        scene?.focusTour(
          repaired ? 'repaired' : 'onto-safe',
          repaired
            ? tr('安全分阶段维护 · 全网与运维零中断', 'Staged maintenance · Zero outage')
            : tr('点击按钮应用安全单链排空方案', 'Click to apply safe staged drain'),
        );
        drawPlan();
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
    setInputHighlight(null);
    scene?.focusTour(null);
    scene?.resetView();
  };

  // ── 绑定事件 ──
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

  // 顶部 4 步流程条快捷跳转
  stepButtons.forEach((btn, i) => {
    btn.addEventListener(
      'click',
      () => {
        if (i === 0) resetAll(true);
        else if (i === 1) showTourStep(3);
        else if (i === 2) showTourStep(5);
        else {
          if (!tradDone) runTraditional(false);
          if (!ontoDone) runOntology(false);
          showTourStep(7);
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

  plan.addEventListener(
    'click',
    (e) => {
      const rect = plan.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const pad = 10;
      const scale = Math.min((rect.width - pad * 2) / 990, (rect.height - pad * 2) / 470);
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

  const themeObserver = new MutationObserver(() => {
    const m = themeMode();
    scene?.setMode(m);
    drawPlan();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  signal.addEventListener('abort', () => themeObserver.disconnect());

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
  syncSandboxState(false);
}
