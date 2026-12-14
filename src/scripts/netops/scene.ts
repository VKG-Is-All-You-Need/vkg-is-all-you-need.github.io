/**
 * “VKG × 网络运维与动态本体”示例的三维四层场景。
 * 复用全站 scripts/three/stage.ts 舞台基础设施（OrbitControls、UnrealBloomPass、Line2、昼夜切换与相机飞行）。
 *
 * 两种视图：
 * - 拓扑视图（topology）：展示底层 5 台思科 IOS 路由器与核心资产区数据中心机架及主备光纤连线。
 * - 分层视图（layers）：自下而上展开数据源（Cisco IOS / Batfish）、OBDA 映射、虚拟知识图谱与 OWL 2 本体四层，
 *   按「本体推理 → 映射改写 → Batfish 仿真 → 返回结果」逐层播放查询动画。
 */
import * as THREE from 'three';
import type { Line2 } from 'three/addons/lines/Line2.js';
import { NET_LINKS, NET_NODES, type NetLayerPlan } from '../../lib/netops/network';
import { tr } from '../../i18n/runtime';
import { createStage, type Pin } from '../three/stage';
import { ACCENT, AMBER, PALETTE, type Mode } from '../three/world';
import { clamp01, easeInOut, easeOut, escapeHtml, rectOutline } from '../three/util';

export type { Mode } from '../three/world';
export type View = 'layers' | 'topology';
export type TourFocus =
  'overview' | 'backup-risk' | 'trad-breach' | 'onto-layers' | 'repaired' | null;

export interface PlanView {
  x: number;
  z: number;
  angle: number;
}

export interface NetopsSceneCallbacks {
  onSelect(id: string | null): void;
  onView(view: PlanView): void;
  /** 分层视图中查询动画进入的阶段：0 本体推理、1 映射改写、2 Batfish 仿真、3 返回结果。 */
  onPhase(phase: number): void;
}

export interface NetopsQueryState {
  hits: { id: string; label: string; risk?: boolean }[];
  plan: NetLayerPlan;
  repaired: boolean;
}

export interface NetopsScene {
  showQuery(state: NetopsQueryState): void;
  select(id: string | null): void;
  setRepaired(repaired: boolean): void;
  setMode(mode: Mode): void;
  setView(view: View): void;
  setAutoRotate(enabled: boolean): void;
  focusTour(focus: TourFocus, marker?: string): void;
  resetView(): void;
  dispose(): void;
}

const LAYER = { mapping: 135, graph: 270, ontology: 405 } as const;
const BOARD_HALF = { w: 430, d: 230 };

const CLASS_POS: Record<string, [number, number]> = {
  ':ExternalPartnerAS': [-305, -145],
  ':NetworkDevice': [-95, -175],
  ':SecurityBoundary': [-165, 55],
  ':CriticalDataAsset': [120, -145],
  ':DatabaseAsset': [305, -110],
  ':CacheAsset': [280, 45],
  ':Tier1CoreBusiness': [95, 155],
};

const STATIC_ONTOLOGY_EDGES: [string, string, boolean][] = [
  [':ExternalPartnerAS', ':SecurityBoundary', true],
  [':NetworkDevice', ':SecurityBoundary', false],
  [':DatabaseAsset', ':CriticalDataAsset', false],
  [':CacheAsset', ':CriticalDataAsset', false],
  [':Tier1CoreBusiness', ':CacheAsset', true],
];

const PHASES = [0, 0.85, 1.7, 2.5];
const CRIMSON = new THREE.Color('#e24c58');
const EMERALD = new THREE.Color('#2fb67c');
const PURPLE = new THREE.Color('#9a7ef5');

interface Tween {
  t0: number;
  t1: number;
  update(k: number): void;
}

interface Particle {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  start: number;
  duration: number;
}

export function createNetopsScene(
  container: HTMLElement,
  pinLayer: HTMLElement,
  callbacks: NetopsSceneCallbacks,
  options: { mode: Mode; view: View; repaired: boolean; reducedMotion: boolean },
): NetopsScene {
  const stage = createStage(container, pinLayer, { reducedMotion: options.reducedMotion });
  const { scene, camera, controls, reduced } = stage;

  let currentMode: Mode = options.mode;
  let currentView: View = options.view;
  let currentRepaired = options.repaired;
  let selectedId: string | null = null;
  let currentQuery: NetopsQueryState | null = null;

  stage.mix = currentView === 'layers' ? 1 : 0;
  let mixTarget = stage.mix;
  let animElapsed = 0;
  let animPlaying = false;
  let lastPhase = -1;
  let tweens: Tween[] = [];
  let particles: Particle[] = [];

  const nodeById = new Map(NET_NODES.map((n) => [n.id, n]));

  // ── 1. 底层物理设备平台（Data Source Layer: y = 0） ──
  const floorGroup = new THREE.Group();
  scene.add(floorGroup);

  const floorGeo = new THREE.BoxGeometry(BOARD_HALF.w * 2, 10, BOARD_HALF.d * 2);
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.1 });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -5;
  floorMesh.receiveShadow = true;
  floorGroup.add(floorMesh);

  const gridHelper = new THREE.GridHelper(920, 24, 0x263442, 0x16202b);
  gridHelper.position.y = 0.6;
  (gridHelper.material as THREE.Material).transparent = true;
  (gridHelper.material as THREE.Material).opacity = 0.35;
  floorGroup.add(gridHelper);

  // 逻辑分区底框（左侧外包双线区 + 右侧核心资产区）
  const partnerZone = stage.makeLine(rectOutline(100, 72.5), 0x49bbdd, 1.2, 0.35, true);
  partnerZone.position.set(-245, 1.5, -62);
  const dcZone = stage.makeLine(rectOutline(100, 105), 0x49bbdd, 1.2, 0.35, true);
  dcZone.position.set(245, 1.5, 15);
  floorGroup.add(partnerZone, dcZone);

  // 3D 路由器与资产机架
  const pickables: THREE.Object3D[] = [];
  const nodeVisuals = new Map<
    string,
    {
      group: THREE.Group;
      bodyMat: THREE.MeshStandardMaterial;
      edgeMat: THREE.LineBasicMaterial;
      ledMat: THREE.MeshStandardMaterial;
      ringMat: THREE.MeshBasicMaterial;
      baseColor: THREE.Color;
      glowColor: THREE.Color;
      pin: Pin;
    }
  >();

  for (const node of NET_NODES) {
    const g = new THREE.Group();
    g.position.set(node.pos[0], 0, node.pos[1]);
    floorGroup.add(g);

    const isAsset = node.role === 'asset';
    const isGw = node.role === 'gateway';
    const isCriticalAsset = node.id === 'db' || node.id === 'redis';
    const baseColor =
      node.role === 'backup'
        ? currentRepaired
          ? EMERALD.clone()
          : CRIMSON.clone()
        : isGw
          ? new THREE.Color('#2d6da3')
          : isCriticalAsset
            ? new THREE.Color('#3b4e63')
            : isAsset
              ? new THREE.Color('#344c61')
              : new THREE.Color('#3c5268');

    const glowColor =
      node.role === 'backup'
        ? currentRepaired
          ? EMERALD.clone()
          : CRIMSON.clone()
        : isCriticalAsset
          ? AMBER.clone()
          : isGw
            ? new THREE.Color('#57c7ff')
            : ACCENT.clone();

    const bodyMat = new THREE.MeshStandardMaterial({
      color: baseColor.clone(),
      roughness: 0.4,
      metalness: 0.32,
      emissive: baseColor.clone(),
      emissiveIntensity: node.role === 'backup' ? 0.42 : 0.24,
    });

    const w = isAsset ? 66 : isGw ? 78 : 74;
    const h = isAsset ? 56 : isGw ? 42 : 28;
    const d = isAsset ? 46 : isGw ? 66 : 48;
    const boxGeo = new THREE.BoxGeometry(w, h, d);
    const body = new THREE.Mesh(boxGeo, bodyMat);
    body.position.y = h / 2 + 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.nodeId = node.id;
    g.add(body);
    pickables.push(body);

    // 柔和轮廓描边（黑夜模式下清晰辨识器件轮廓，不过曝）
    const edgeMat = new THREE.LineBasicMaterial({
      color: glowColor.clone(),
      transparent: true,
      opacity: currentMode === 'night' ? 0.58 : 0.32,
    });
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), edgeMat);
    edges.position.copy(body.position);
    edges.scale.setScalar(1.01);
    g.add(edges);

    // 克制的面板状态灯条
    const ledMat = new THREE.MeshStandardMaterial({
      color: glowColor.clone(),
      emissive: glowColor.clone(),
      emissiveIntensity: currentMode === 'night' ? 0.72 : 0.52,
      roughness: 0.28,
    });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w - 16, 2.8, 3.2), ledMat);
    strip.position.set(0, h - 4, d / 2 + 0.6);
    g.add(strip);

    if (isAsset) {
      const slotMat = new THREE.MeshStandardMaterial({
        color: 0x26384a,
        emissive: glowColor.clone(),
        emissiveIntensity: 0.16,
        roughness: 0.6,
      });
      for (let slot = 0; slot < 3; slot++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w - 18, 3.4, 1.5), slotMat);
        bar.position.set(0, 13 + slot * 13, d / 2 + 0.6);
        g.add(bar);
      }
    }

    // 选中 / 命中光环
    const ringMat = new THREE.MeshBasicMaterial({
      color: glowColor.clone(),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(44, 51, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.6;
    g.add(ring);

    const pin = stage.addPin(
      `<span>${escapeHtml(node.name)}</span>`,
      new THREE.Vector3(node.pos[0], h + 16, node.pos[1]),
      node.role === 'backup' ? 'pin-hit' : 'pin-device',
      'both',
      true,
    );

    nodeVisuals.set(node.id, {
      group: g,
      bodyMat,
      edgeMat,
      ledMat,
      ringMat,
      baseColor,
      glowColor,
      pin,
    });
  }

  // 物理光纤连线
  const linkLines: { line: Line2; kind: string }[] = [];
  for (const link of NET_LINKS) {
    const a = nodeById.get(link.from)!;
    const b = nodeById.get(link.to)!;
    const midX = (a.pos[0] + b.pos[0]) / 2;
    const pts = [
      new THREE.Vector3(a.pos[0], 10, a.pos[1]),
      new THREE.Vector3(midX, 10, a.pos[1]),
      new THREE.Vector3(midX, 10, b.pos[1]),
      new THREE.Vector3(b.pos[0], 10, b.pos[1]),
    ];
    const isBackup = link.kind === 'backup';
    const color = isBackup ? (currentRepaired ? EMERALD : CRIMSON) : 0x5c7288;
    const line = stage.makeLine(pts, color, isBackup ? 2.6 : 1.8, isBackup ? 0.92 : 0.65, isBackup);
    floorGroup.add(line);
    linkLines.push({ line, kind: link.kind });
  }

  // ── 2. 四层 VKG 叠加平台（Mapping / Virtual Graph / OWL 2 Ontology） ──
  const layersGroup = new THREE.Group();
  scene.add(layersGroup);

  const planeMats: THREE.MeshBasicMaterial[] = [];
  const planeConfigs: [number, number, string][] = [
    [LAYER.mapping, 0x2b5f74, tr('映射层 · OBDA Mappings', 'Mappings · OBDA')],
    [LAYER.graph, 0x3b6e8c, tr('虚拟知识图谱 · VKG', 'Virtual Knowledge Graph')],
    [LAYER.ontology, 0x4f4678, tr('顶层本体 · OWL 2 RL', 'Ontology · OWL 2 RL')],
  ];

  const layerPins: Pin[] = [];
  for (const [y, hex, label] of planeConfigs) {
    const pMat = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    planeMats.push(pMat);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_HALF.w * 2, BOARD_HALF.d * 2), pMat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = y;
    layersGroup.add(plane);

    const outline = stage.makeLine(rectOutline(BOARD_HALF.w, BOARD_HALF.d), hex, 1.3, 0.55, false);
    outline.position.y = y;
    layersGroup.add(outline);

    layerPins.push(
      stage.addPin(
        `<b>${escapeHtml(label)}</b>`,
        new THREE.Vector3(BOARD_HALF.w - 25, y + 8, -BOARD_HALF.d + 22),
        'pin-layer',
        'layers',
        true,
      ),
    );
  }

  // 本体层静态类节点与公理边
  const classNodes = new Map<
    string,
    { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; pin: Pin; pos: THREE.Vector3 }
  >();
  const classGeo = new THREE.CylinderGeometry(20, 20, 10, 24);
  stage.markShared(classGeo);

  for (const [cname, [cx, cz]] of Object.entries(CLASS_POS)) {
    const mat = new THREE.MeshStandardMaterial({
      color: PURPLE.clone(),
      emissive: PURPLE.clone(),
      emissiveIntensity: 0.28,
      roughness: 0.35,
      metalness: 0.2,
    });
    const mesh = new THREE.Mesh(classGeo, mat);
    mesh.position.set(cx, LAYER.ontology + 5, cz);
    layersGroup.add(mesh);

    const pin = stage.addPin(
      `<code>${escapeHtml(cname)}</code>`,
      new THREE.Vector3(cx, LAYER.ontology + 20, cz),
      'pin-class',
      'layers',
      true,
    );
    classNodes.set(cname, { mesh, mat, pin, pos: new THREE.Vector3(cx, LAYER.ontology + 5, cz) });
  }

  for (const [a, b, dashed] of STATIC_ONTOLOGY_EDGES) {
    const pa = classNodes.get(a)!.pos;
    const pb = classNodes.get(b)!.pos;
    layersGroup.add(stage.makeLine([pa, pb], 0x7b6ec7, 1.5, 0.45, dashed));
  }

  // 虚拟知识图谱实体节点（位于对应路由器/资产正上方）
  const vkgNodes = new Map<
    string,
    { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; pillar: Line2; pos: THREE.Vector3 }
  >();
  const sphereGeo = new THREE.SphereGeometry(14, 20, 16);
  stage.markShared(sphereGeo);

  for (const node of NET_NODES) {
    const isRiskBackup = node.role === 'backup' && !currentRepaired;
    const mat = new THREE.MeshStandardMaterial({
      color: isRiskBackup ? CRIMSON.clone() : ACCENT.clone(),
      emissive: isRiskBackup ? CRIMSON.clone() : ACCENT.clone(),
      emissiveIntensity: isRiskBackup ? 0.55 : 0.25,
      roughness: 0.3,
    });
    const pos = new THREE.Vector3(node.pos[0], LAYER.graph, node.pos[1]);
    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.position.copy(pos);
    mesh.userData.nodeId = node.id;
    layersGroup.add(mesh);
    pickables.push(mesh);

    // 垂直映射虚线（Data Source → Mapping → VKG）
    const pillar = stage.makeLine(
      [new THREE.Vector3(node.pos[0], 24, node.pos[1]), pos],
      0x49bbdd,
      1.2,
      0.26,
      true,
    );
    layersGroup.add(pillar);

    vkgNodes.set(node.id, { mesh, mat, pillar, pos });
  }

  // 动态查询高亮与粒子组（分层视图） + 底层断链穿透粒子组（拓扑/分层通用）
  const fxGroup = new THREE.Group();
  layersGroup.add(fxGroup);

  const floorFxGroup = new THREE.Group();
  floorGroup.add(floorFxGroup);

  interface BreachFlow {
    mesh: THREE.Mesh;
    pts: THREE.Vector3[];
    offset: number;
    speed: number;
  }
  let breachFlows: BreachFlow[] = [];

  const particleGeo = new THREE.SphereGeometry(6, 12, 10);
  stage.markShared(particleGeo);

  function clearFx(): void {
    stage.disposeGroup(fxGroup);
    tweens = [];
    particles = [];
    lastPhase = -1;
  }

  function clearBreachFlows(): void {
    stage.disposeGroup(floorFxGroup);
    breachFlows = [];
  }

  function startBreachFlows(): void {
    clearBreachFlows();
    const nPartner = nodeById.get('partner');
    const nBackup = nodeById.get('wan');
    const nDc = nodeById.get('dcgw');
    const nDb = nodeById.get('db');
    const nRedis = nodeById.get('redis');
    if (!nPartner || !nBackup || !nDc || !nDb || !nRedis) return;
    const y = 22;
    const pathDb = [
      new THREE.Vector3(nPartner.pos[0], y, nPartner.pos[1]),
      new THREE.Vector3(nBackup.pos[0], y, nBackup.pos[1]),
      new THREE.Vector3(nDc.pos[0], y, nDc.pos[1]),
      new THREE.Vector3(nDb.pos[0], y, nDb.pos[1]),
    ];
    const pathRedis = [
      new THREE.Vector3(nPartner.pos[0], y, nPartner.pos[1]),
      new THREE.Vector3(nBackup.pos[0], y, nBackup.pos[1]),
      new THREE.Vector3(nDc.pos[0], y, nDc.pos[1]),
      new THREE.Vector3(nRedis.pos[0], y, nRedis.pos[1]),
    ];
    floorFxGroup.add(stage.makeLine(pathDb, CRIMSON, 3.2, 0.9, false));
    floorFxGroup.add(stage.makeLine(pathRedis, CRIMSON, 2.2, 0.65, true));
    for (const [pts, count] of [
      [pathDb, 3],
      [pathRedis, 2],
    ] as [THREE.Vector3[], number][]) {
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(particleGeo, new THREE.MeshBasicMaterial({ color: CRIMSON }));
        mesh.scale.setScalar(1.25);
        floorFxGroup.add(mesh);
        breachFlows.push({ mesh, pts, offset: i / count, speed: 0.34 });
      }
    }
  }

  function addBeam(
    from: THREE.Vector3,
    to: THREE.Vector3,
    color: THREE.ColorRepresentation,
    t0: number,
    t1: number,
  ): void {
    const line = stage.makeLine([from.clone(), from.clone()], color, 2.8, 0.95, false);
    fxGroup.add(line);
    tweens.push({
      t0,
      t1,
      update(k) {
        const cur = new THREE.Vector3().lerpVectors(from, to, easeOut(k));
        stage.setSegment(line, from, cur);
      },
    });

    const pMat = new THREE.MeshBasicMaterial({ color });
    const pm = new THREE.Mesh(particleGeo, pMat);
    pm.position.copy(from);
    pm.visible = false;
    fxGroup.add(pm);
    particles.push({
      mesh: pm,
      from: from.clone(),
      to: to.clone(),
      start: t0,
      duration: Math.max(0.45, t1 - t0),
    });
  }

  function syncVisualState(): void {
    const hitMap = new Map((currentQuery?.hits ?? []).map((h) => [h.id, h]));
    const activeClasses = new Set(currentQuery?.plan.classes ?? []);
    const activeEntities = new Set(currentQuery?.plan.entities ?? []);

    // 更新物理节点与 VKG 节点颜色
    for (const node of NET_NODES) {
      const vis = nodeVisuals.get(node.id)!;
      const vn = vkgNodes.get(node.id)!;
      const hit = hitMap.get(node.id);
      const isSelected = node.id === selectedId;
      const isBackup = node.role === 'backup';

      const isNight = currentMode === 'night';
      const base = isBackup ? (currentRepaired ? EMERALD : CRIMSON) : vis.baseColor;
      const glow = isBackup ? (currentRepaired ? EMERALD : CRIMSON) : vis.glowColor;
      vis.bodyMat.color.copy(base);
      vis.bodyMat.emissive.copy(hit?.risk ? CRIMSON : hit ? ACCENT : isNight ? glow : base);
      vis.bodyMat.emissiveIntensity = isSelected
        ? 0.42
        : hit
          ? 0.3
          : isBackup
            ? 0.3
            : isNight
              ? 0.14
              : 0.06;
      vis.edgeMat.color.copy(isSelected ? AMBER : hit?.risk ? CRIMSON : glow);
      vis.edgeMat.opacity = isNight ? (isSelected || hit ? 0.8 : 0.54) : isSelected ? 0.78 : 0.32;
      vis.ledMat.color.copy(glow);
      vis.ledMat.emissive.copy(glow);
      vis.ledMat.emissiveIntensity = isNight ? 0.72 : 0.52;

      vis.ringMat.color.copy(hit?.risk ? CRIMSON : isSelected ? AMBER : glow);
      vis.ringMat.opacity = isSelected ? 0.88 : hit ? 0.65 : isNight ? 0.14 : 0.0;

      const pinClass = hit?.risk
        ? 'pin-risk'
        : isBackup && currentRepaired
          ? 'pin-safe'
          : isSelected
            ? 'pin-selected'
            : hit
              ? 'pin-hit'
              : 'pin-device';
      vis.pin.element.className = `geo-pin ${pinClass}`;
      const subText = hit
        ? `<span>${escapeHtml(hit.label)}</span>`
        : isBackup
          ? `<span>${escapeHtml(currentRepaired ? tr('已补齐拦截', 'Hardened') : tr('漏设拦截', 'Missing ACL'))}</span>`
          : '';
      vis.pin.element.innerHTML = `<b>${escapeHtml(node.name)}</b>${subText ? ` ${subText}` : ''}`;

      const vColor = hit?.risk ? CRIMSON : activeEntities.has(node.id) ? ACCENT : 0x4b6378;
      vn.mat.color.set(vColor);
      vn.mat.emissive.set(vColor);
      vn.mat.emissiveIntensity = activeEntities.has(node.id) ? 0.65 : 0.12;
      vn.mesh.scale.setScalar(activeEntities.has(node.id) ? 1.25 : 0.85);
    }

    // 更新备链颜色（未修复红虚线 → 修复后绿实线/绿虚线）
    for (const item of linkLines) {
      if (item.kind === 'backup') {
        item.line.material.color.copy(currentRepaired ? EMERALD : CRIMSON);
      }
    }

    // 更新本体类节点高亮
    for (const [cname, c] of classNodes.entries()) {
      const on = activeClasses.has(cname);
      c.mat.color.copy(on ? ACCENT : PURPLE);
      c.mat.emissive.copy(on ? ACCENT : PURPLE);
      c.mat.emissiveIntensity = on ? 0.7 : 0.16;
      c.mesh.scale.setScalar(on ? 1.22 : 0.9);
      c.pin.element.className = `geo-pin ${on ? 'pin-hit' : 'pin-class'}`;
    }
  }

  function playQueryAnimation(q: NetopsQueryState): void {
    clearFx();
    const hitColor = q.hits.some((h) => h.risk) ? CRIMSON : ACCENT;

    // Phase 0 (0.0 -> 0.85s): 本体层公理推理连线
    for (const [fromC, toC] of q.plan.axioms) {
      const a = classNodes.get(fromC)?.pos;
      const b = classNodes.get(toC)?.pos;
      if (a && b) addBeam(a, b, hitColor, 0.05, 0.78);
    }

    // Phase 1 (0.85 -> 1.7s): 映射改写（从本体层向下投影至虚拟图谱实体）
    const primaryClass =
      classNodes.get(q.plan.classes[0])?.pos ?? new THREE.Vector3(0, LAYER.ontology, 0);
    for (const eid of q.plan.entities) {
      const vpos = vkgNodes.get(eid)?.pos;
      if (vpos) addBeam(primaryClass, vpos, AMBER, 0.88, 1.62);
    }

    // Phase 2 (1.7 -> 2.45s): Batfish 仿真求值（下推至底层设备）
    for (const eid of q.plan.entities) {
      const vpos = vkgNodes.get(eid)?.pos;
      const n = nodeById.get(eid);
      if (vpos && n) {
        addBeam(vpos, new THREE.Vector3(n.pos[0], 26, n.pos[1]), hitColor, 1.72, 2.4);
      }
    }

    // Phase 3 (2.45 -> 3.1s): 虚拟知识图谱结果连线
    for (const [e1, e2] of q.plan.entityEdges) {
      const p1 = vkgNodes.get(e1)?.pos;
      const p2 = vkgNodes.get(e2)?.pos;
      if (p1 && p2) addBeam(p1, p2, currentRepaired ? EMERALD : hitColor, 2.48, 3.05);
    }

    animElapsed = reduced ? 3.2 : 0;
    animPlaying = true;
    lastPhase = -1;
  }

  function applyTheme(mode: Mode): void {
    const p = PALETTE[mode];
    scene.background = new THREE.Color(p.background);
    stage.fog.color.setHex(p.background);
    stage.hemi.color.setHex(p.hemiSky);
    stage.hemi.groundColor.setHex(p.hemiGround);
    stage.hemi.intensity = p.hemi;
    stage.sun.color.setHex(p.sun);
    stage.sun.intensity = p.sunIntensity;
    stage.renderer.toneMappingExposure = p.exposure;
    stage.bloom.strength = mode === 'night' ? Math.min(p.bloom, 0.35) : p.bloom;
    floorMat.color.setHex(mode === 'day' ? 0xdbe2e6 : 0x101824);
    for (const pm of planeMats) pm.opacity = mode === 'day' ? 0.11 : 0.14;
    syncVisualState();
  }

  function flyToDefault(instant = false): void {
    const scale = stage.framingScale(1.35, 1.75);
    const pos =
      currentView === 'layers'
        ? new THREE.Vector3(165 * scale, 635 * scale, 1420 * scale)
        : new THREE.Vector3(0, 620 * scale, 840 * scale);
    const target =
      currentView === 'layers' ? new THREE.Vector3(0, 200, 0) : new THREE.Vector3(0, 15, 0);
    if (instant || reduced) {
      camera.position.copy(pos);
      controls.target.copy(target);
      controls.update();
    } else {
      stage.flyToPose(pos, target, 950);
    }
  }

  applyTheme(currentMode);
  flyToDefault(true);

  stage.onClick((event) => {
    const hit = stage.pick(event, pickables);
    const id = (hit?.object.userData.nodeId as string | undefined) ?? null;
    selectedId = id;
    syncVisualState();
    callbacks.onSelect(id);
  });

  stage.onFrame((_now, dt) => {
    // 平滑展开/折叠四层视图
    if (Math.abs(stage.mix - mixTarget) > 0.002) {
      const step = reduced ? 1 : Math.min(1, dt * 3.4);
      stage.mix += (mixTarget - stage.mix) * step;
      if (Math.abs(stage.mix - mixTarget) < 0.003) stage.mix = mixTarget;
    }
    layersGroup.visible = stage.mix > 0.02;
    layersGroup.scale.y = Math.max(0.01, easeInOut(stage.mix));

    // 播放 4 阶段查询光束动画
    if (animPlaying) {
      animElapsed += dt;
      for (const tw of tweens) {
        const k = clamp01((animElapsed - tw.t0) / Math.max(0.01, tw.t1 - tw.t0));
        tw.update(k);
      }
      for (const pt of particles) {
        const local = animElapsed - pt.start;
        if (local >= 0 && local <= pt.duration) {
          pt.mesh.visible = true;
          pt.mesh.position.lerpVectors(pt.from, pt.to, easeInOut(local / pt.duration));
        } else {
          pt.mesh.visible = false;
        }
      }
      let phase = 0;
      for (let i = 0; i < PHASES.length; i++) {
        if (animElapsed >= PHASES[i]) phase = i;
      }
      if (phase !== lastPhase) {
        lastPhase = phase;
        callbacks.onPhase(phase);
      }
      if (animElapsed > 3.4) animPlaying = false;
    }

    // 播放传统 AI Agent 漏改闲置备链后的断链穿透脉冲
    if (breachFlows.length > 0) {
      const tSec = _now * 0.001;
      for (const f of breachFlows) {
        const u = (tSec * f.speed + f.offset) % 1;
        const segs = f.pts.length - 1;
        const scaled = u * segs;
        const idx = Math.min(segs - 1, Math.floor(scaled));
        const local = scaled - idx;
        f.mesh.position.lerpVectors(f.pts[idx], f.pts[idx + 1], local);
      }
    }

    // 汇报相机方向给右下角 2D 拓扑平面图
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    callbacks.onView({
      x: controls.target.x,
      z: controls.target.z,
      angle: Math.atan2(dir.x, -dir.z),
    });
  });

  return {
    showQuery(state) {
      currentQuery = state;
      currentRepaired = state.repaired;
      syncVisualState();
      playQueryAnimation(state);
    },
    select(id) {
      selectedId = id;
      syncVisualState();
      const node = id ? nodeById.get(id) : null;
      if (node) {
        stage.flyTo(
          new THREE.Vector3(node.pos[0], currentView === 'layers' ? 180 : 25, node.pos[1]),
          currentView === 'layers' ? 760 : 520,
        );
      }
    },
    setRepaired(repaired) {
      currentRepaired = repaired;
      if (repaired) clearBreachFlows();
      if (currentQuery) {
        currentQuery = { ...currentQuery, repaired };
      }
      syncVisualState();
    },
    setMode(mode) {
      currentMode = mode;
      applyTheme(mode);
    },
    setView(view) {
      currentView = view;
      mixTarget = view === 'layers' ? 1 : 0;
      flyToDefault(false);
    },
    setAutoRotate(enabled) {
      controls.autoRotate = enabled;
    },
    focusTour(focus, marker) {
      stage.removePins('pin-marker');
      clearBreachFlows();
      if (!focus) return;
      const scale = stage.framingScale(1.35, 1.75);
      if (focus === 'overview') {
        currentView = 'topology';
        mixTarget = 0;
        stage.flyToPose(
          new THREE.Vector3(30 * scale, 560 * scale, 780 * scale),
          new THREE.Vector3(0, 12, 10),
          1050,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(295, 68, 5),
            'pin-marker',
            'both',
            true,
          );
        }
      } else if (focus === 'backup-risk') {
        currentView = 'topology';
        mixTarget = 0;
        stage.flyToPose(
          new THREE.Vector3(-195 * scale, 290 * scale, 415 * scale),
          new THREE.Vector3(-135, 16, -8),
          1150,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-120, 62, 10),
            'pin-marker pin-marker-risk',
            'both',
            true,
          );
        }
      } else if (focus === 'trad-breach') {
        currentView = 'topology';
        mixTarget = 0;
        if (!currentRepaired) startBreachFlows();
        stage.flyToPose(
          new THREE.Vector3(-10 * scale, 370 * scale, 575 * scale),
          new THREE.Vector3(45, 16, 15),
          1150,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(45, 58, 12),
            'pin-marker pin-marker-risk',
            'both',
            true,
          );
        }
      } else if (focus === 'onto-layers') {
        currentView = 'layers';
        mixTarget = 1;
        stage.flyToPose(
          new THREE.Vector3(165 * scale, 560 * scale, 1340 * scale),
          new THREE.Vector3(-15, 215, 0),
          1200,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-165, LAYER.ontology + 38, 55),
            'pin-marker',
            'layers',
            true,
          );
        }
      } else if (focus === 'repaired') {
        currentView = 'layers';
        mixTarget = 1;
        stage.flyToPose(
          new THREE.Vector3(150 * scale, 615 * scale, 1410 * scale),
          new THREE.Vector3(0, 200, 0),
          1100,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-120, 62, 10),
            'pin-marker pin-marker-ok',
            'both',
            true,
          );
        }
      }
    },
    resetView() {
      stage.removePins('pin-marker');
      flyToDefault(false);
    },
    dispose() {
      clearFx();
      stage.dispose();
    },
  };
}
