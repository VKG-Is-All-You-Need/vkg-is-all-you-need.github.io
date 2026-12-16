/**
 * “VKG × 网络运维与动态本体”示例的三维四层场景（2021 Facebook 全球断网 BGP/DNS 级联事故简化复现）。
 * - 14 节点（11 台思科 IOS 路由器 + 3 大业务/运维平面），采用同一套 Kenney CC0 低多边形科幻/工业硬件 GLB 模型。
 * - 支持拓扑视图（topology）与四层 VKG 分层视图（layers）平滑展开与 7 步导览相机聚焦。
 */
import * as THREE from 'three';
import type { Line2 } from 'three/addons/lines/Line2.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { NET_LINKS, NET_NODES, type ModelKind, type NetLayerPlan } from '../../lib/netops/network';
import { tr } from '../../i18n/runtime';
import { createStage, type Pin } from '../three/stage';
import { ACCENT, AMBER, PALETTE, type Mode } from '../three/world';
import { clamp01, easeInOut, easeOut, escapeHtml, rectOutline } from '../three/util';

export type { Mode } from '../three/world';
export type View = 'layers' | 'topology';
export type TourFocus =
  | 'overview'
  | 'cascade-risk'
  | 'mgmt-lockout'
  | 'trad-input'
  | 'trad-outage'
  | 'onto-input'
  | 'onto-safe'
  | 'repaired'
  | null;

export interface PlanView {
  x: number;
  z: number;
  angle: number;
}

export interface NetopsSceneCallbacks {
  onSelect(id: string | null): void;
  onView(view: PlanView): void;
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
  setOutage(outage: boolean): void;
  setMode(mode: Mode): void;
  setView(view: View): void;
  setAutoRotate(enabled: boolean): void;
  focusTour(focus: TourFocus, marker?: string): void;
  resetView(): void;
  dispose(): void;
}

const LAYER = { mapping: 145, graph: 285, ontology: 425 } as const;
const BOARD_HALF = { w: 495, d: 245 };

const MODEL_SPEC: Record<ModelKind, { targetSize: number; rotY: number; pinY: number }> = {
  internet: { targetSize: 66, rotY: Math.PI / 2, pinY: 78 },
  pop: { targetSize: 64, rotY: Math.PI / 2, pinY: 74 },
  dns: { targetSize: 68, rotY: Math.PI / 2, pinY: 78 },
  backbone: { targetSize: 66, rotY: 0, pinY: 72 },
  dccore: { targetSize: 76, rotY: 0, pinY: 82 },
  webapp: { targetSize: 62, rotY: -Math.PI / 2, pinY: 72 },
  dcdata: { targetSize: 72, rotY: -Math.PI / 2, pinY: 82 },
  opsmgmt: { targetSize: 58, rotY: -Math.PI / 2, pinY: 68 },
};

const CLASS_POS: Record<string, [number, number]> = {
  ':GlobalInternetAS': [-355, -20],
  ':CriticalBackboneNode': [-45, -140],
  ':AutoBGPWithdrawTrigger': [-195, 115],
  ':CoreDataCenterGW': [165, -25],
  ':Tier1CoreBusiness': [355, -120],
  ':CriticalControlPlane': [355, 120],
  ':ManagementPlane': [175, 155],
};

const STATIC_ONTOLOGY_EDGES: [string, string, boolean][] = [
  [':GlobalInternetAS', ':AutoBGPWithdrawTrigger', true],
  [':CriticalBackboneNode', ':CoreDataCenterGW', false],
  [':AutoBGPWithdrawTrigger', ':CoreDataCenterGW', true],
  [':Tier1CoreBusiness', ':CoreDataCenterGW', false],
  [':ManagementPlane', ':CriticalControlPlane', false],
  [':ManagementPlane', ':AutoBGPWithdrawTrigger', true],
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

interface NodeVisual {
  group: THREE.Group;
  modelRoot: THREE.Group;
  padMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshBasicMaterial;
  modelMats: THREE.MeshStandardMaterial[];
  baseGlow: THREE.Color;
  pin: Pin;
}

export function createNetopsScene(
  container: HTMLElement,
  pinLayer: HTMLElement,
  callbacks: NetopsSceneCallbacks,
  options: { mode: Mode; view: View; repaired: boolean; reducedMotion: boolean },
): NetopsScene {
  const stage = createStage(container, pinLayer, { reducedMotion: options.reducedMotion });
  const { scene, camera, controls, reduced } = stage;

  const baseUrl = import.meta.env.BASE_URL.replace(/\/$/, '');
  let currentMode: Mode = options.mode;
  let currentView: View = options.view;
  let currentRepaired = options.repaired;
  let outageActive = false;
  let selectedId: string | null = null;
  let currentQuery: NetopsQueryState | null = null;
  let disposed = false;

  stage.mix = currentView === 'layers' ? 1 : 0;
  let mixTarget = stage.mix;
  let animElapsed = 0;
  let animPlaying = false;
  let lastPhase = -1;
  let tweens: Tween[] = [];
  let particles: Particle[] = [];

  const nodeById = new Map(NET_NODES.map((n) => [n.id, n]));
  const nodeDisplayName = (node: (typeof NET_NODES)[number]) =>
    node.role === 'asset' ? tr(node.name, node.labelEn) : node.name;

  // ── 1. 底层物理设备平台（Data Source Layer: y = 0） ──
  const floorGroup = new THREE.Group();
  scene.add(floorGroup);

  const floorGeo = new THREE.BoxGeometry(BOARD_HALF.w * 2, 10, BOARD_HALF.d * 2);
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.1 });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -5;
  floorMesh.receiveShadow = true;
  floorGroup.add(floorMesh);

  const gridHelper = new THREE.GridHelper(1040, 26, 0x263442, 0x16202b);
  gridHelper.position.y = 0.6;
  (gridHelper.material as THREE.Material).transparent = true;
  (gridHelper.material as THREE.Material).opacity = 0.32;
  floorGroup.add(gridHelper);

  // 逻辑分区底框（边缘 DNS 区 / 核心骨干区 / 数据中心与平面区）
  const edgeZone = stage.makeLine(rectOutline(80, 195), 0x49bbdd, 1.1, 0.28, true);
  edgeZone.position.set(-210, 1.4, 10);
  const backboneZone = stage.makeLine(rectOutline(80, 195), 0xf2b35e, 1.1, 0.3, true);
  backboneZone.position.set(-10, 1.4, 10);
  const dcZone = stage.makeLine(rectOutline(165, 195), 0x49bbdd, 1.1, 0.28, true);
  dcZone.position.set(295, 1.4, 10);
  floorGroup.add(edgeZone, backboneZone, dcZone);

  // ── 2. 节点底座 + 异步加载统一风格 Kenney CC0 GLB 硬件模型 ──
  const pickables: THREE.Object3D[] = [];
  const nodeVisuals = new Map<string, NodeVisual>();
  const padGeo = new THREE.CylinderGeometry(34, 38, 6, 8);
  const ringGeo = new THREE.RingGeometry(39, 45, 32);
  stage.markShared(padGeo);
  stage.markShared(ringGeo);

  for (const node of NET_NODES) {
    const g = new THREE.Group();
    g.position.set(node.pos[0], 0, node.pos[1]);
    floorGroup.add(g);

    const baseGlow =
      node.role === 'dns'
        ? AMBER.clone()
        : node.id === 'opsmgmt'
          ? CRIMSON.clone()
          : node.role === 'dccore'
            ? new THREE.Color('#57c7ff')
            : ACCENT.clone();

    const padMat = new THREE.MeshStandardMaterial({
      color: 0x253445,
      roughness: 0.48,
      metalness: 0.35,
      emissive: baseGlow.clone(),
      emissiveIntensity: 0.14,
    });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.y = 3;
    pad.receiveShadow = true;
    pad.castShadow = true;
    pad.userData.nodeId = node.id;
    g.add(pad);
    pickables.push(pad);

    const ringMat = new THREE.MeshBasicMaterial({
      color: baseGlow.clone(),
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.6;
    g.add(ring);

    const modelRoot = new THREE.Group();
    modelRoot.position.y = 6;
    g.add(modelRoot);

    const spec = MODEL_SPEC[node.model];
    const pin = stage.addPin(
      `<b>${escapeHtml(nodeDisplayName(node))}</b>`,
      new THREE.Vector3(node.pos[0], spec.pinY, node.pos[1]),
      'pin-device',
      'both',
      true,
    );

    nodeVisuals.set(node.id, {
      group: g,
      modelRoot,
      padMat,
      ringMat,
      modelMats: [],
      baseGlow,
      pin,
    });
  }

  // 加载 8 套统一风格 Kenney CC0 GLB 模型并归一化尺寸、居中落地
  const loader = new GLTFLoader();
  const uniqueKinds = [...new Set(NET_NODES.map((n) => n.model))];
  const loadTemplate = (kind: ModelKind): Promise<THREE.Group | null> =>
    new Promise((resolve) => {
      loader.load(
        `${baseUrl}/models/${kind}.glb`,
        (gltf) => resolve(gltf.scene),
        undefined,
        () => resolve(null),
      );
    });

  void Promise.all(uniqueKinds.map(async (kind) => [kind, await loadTemplate(kind)] as const)).then(
    (entries) => {
      if (disposed) return;
      const templates = new Map<ModelKind, THREE.Group>();
      for (const [kind, sceneObj] of entries) {
        if (sceneObj) templates.set(kind, sceneObj);
      }

      for (const node of NET_NODES) {
        const tmpl = templates.get(node.model);
        const vis = nodeVisuals.get(node.id);
        if (!tmpl || !vis) continue;

        const clone = tmpl.clone(true);
        const spec = MODEL_SPEC[node.model];

        // 归一化包围盒：按最大边缩放到 targetSize，水平居中且底部精准贴合底座 y=0
        const box = new THREE.Box3().setFromObject(clone);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const scaleFactor = spec.targetSize / maxDim;
        clone.scale.setScalar(scaleFactor);

        const scaledBox = new THREE.Box3().setFromObject(clone);
        const center = new THREE.Vector3();
        scaledBox.getCenter(center);
        clone.position.set(-center.x, -scaledBox.min.y, -center.z);

        const wrapper = new THREE.Group();
        wrapper.rotation.y = spec.rotY;
        wrapper.add(clone);

        const mats: THREE.MeshStandardMaterial[] = [];
        wrapper.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            obj.userData.nodeId = node.id;
            pickables.push(obj);

            const applyMat = (m: THREE.Material): THREE.Material => {
              const cloned = m.clone();
              if (cloned instanceof THREE.MeshStandardMaterial) {
                cloned.roughness = Math.min(0.75, Math.max(0.32, cloned.roughness));
                cloned.metalness = Math.min(0.45, cloned.metalness);
                mats.push(cloned);
              }
              return cloned;
            };
            obj.material = Array.isArray(obj.material)
              ? obj.material.map(applyMat)
              : applyMat(obj.material);
          }
        });

        vis.modelRoot.add(wrapper);
        vis.modelMats = mats;
      }
      syncVisualState();
    },
  );

  // ── 3. 物理光纤与协议联动连线（19 条拓扑链路） ──
  const linkLines: { line: Line2; kind: string }[] = [];
  for (const link of NET_LINKS) {
    const a = nodeById.get(link.from)!;
    const b = nodeById.get(link.to)!;
    const midX = (a.pos[0] + b.pos[0]) / 2;
    const pts =
      Math.abs(a.pos[0] - b.pos[0]) < 10
        ? [new THREE.Vector3(a.pos[0], 9, a.pos[1]), new THREE.Vector3(b.pos[0], 9, b.pos[1])]
        : [
            new THREE.Vector3(a.pos[0], 9, a.pos[1]),
            new THREE.Vector3(midX, 9, a.pos[1]),
            new THREE.Vector3(midX, 9, b.pos[1]),
            new THREE.Vector3(b.pos[0], 9, b.pos[1]),
          ];
    const isDashed = link.kind === 'healthcheck' || link.kind === 'mgmt';
    const color =
      link.kind === 'healthcheck'
        ? AMBER
        : link.kind === 'mgmt'
          ? CRIMSON
          : link.kind === 'backbone-b'
            ? ACCENT
            : 0x5c7288;
    const line = stage.makeLine(pts, color, isDashed ? 2.1 : 1.9, isDashed ? 0.8 : 0.7, isDashed);
    floorGroup.add(line);
    linkLines.push({ line, kind: link.kind });
  }

  // ── 4. 四层 VKG 叠加平台（Mapping / Virtual Graph / OWL 2 RL Ontology） ──
  const layersGroup = new THREE.Group();
  scene.add(layersGroup);

  const planeMats: THREE.MeshBasicMaterial[] = [];
  const planeConfigs: [number, number, string][] = [
    [LAYER.mapping, 0x2b5f74, tr('映射层 · OBDA Mappings', 'Mappings · OBDA')],
    [LAYER.graph, 0x3b6e8c, tr('虚拟知识图谱 · VKG', 'Virtual Knowledge Graph')],
    [LAYER.ontology, 0x4f4678, tr('顶层本体 · OWL 2 RL', 'Ontology · OWL 2 RL')],
  ];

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

    stage.addPin(
      `<b>${escapeHtml(label)}</b>`,
      new THREE.Vector3(BOARD_HALF.w - 28, y + 8, -BOARD_HALF.d + 22),
      'pin-layer',
      'layers',
      true,
    );
  }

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

  const vkgNodes = new Map<
    string,
    { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; pillar: Line2; pos: THREE.Vector3 }
  >();
  const sphereGeo = new THREE.SphereGeometry(13, 18, 14);
  stage.markShared(sphereGeo);

  for (const node of NET_NODES) {
    const mat = new THREE.MeshStandardMaterial({
      color: ACCENT.clone(),
      emissive: ACCENT.clone(),
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    const pos = new THREE.Vector3(node.pos[0], LAYER.graph, node.pos[1]);
    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.position.copy(pos);
    mesh.userData.nodeId = node.id;
    layersGroup.add(mesh);
    pickables.push(mesh);

    const pillar = stage.makeLine(
      [new THREE.Vector3(node.pos[0], 32, node.pos[1]), pos],
      0x49bbdd,
      1.1,
      0.24,
      true,
    );
    layersGroup.add(pillar);

    vkgNodes.set(node.id, { mesh, mat, pillar, pos });
  }

  // 动态查询与底层故障/安全脉冲组
  const fxGroup = new THREE.Group();
  layersGroup.add(fxGroup);

  const floorFxGroup = new THREE.Group();
  floorGroup.add(floorFxGroup);

  interface FlowPulse {
    mesh: THREE.Mesh;
    pts: THREE.Vector3[];
    offset: number;
    speed: number;
  }
  let floorFlows: FlowPulse[] = [];

  const particleGeo = new THREE.SphereGeometry(6, 12, 10);
  stage.markShared(particleGeo);

  function clearFx(): void {
    stage.disposeGroup(fxGroup);
    tweens = [];
    particles = [];
    lastPhase = -1;
  }

  function clearFloorFlows(): void {
    stage.disposeGroup(floorFxGroup);
    floorFlows = [];
  }

  const vecOf = (id: string, y = 24) => {
    const n = nodeById.get(id)!;
    return new THREE.Vector3(n.pos[0], y, n.pos[1]);
  };

  /** 播放传统 AI Agent 批量断链后的红色级联雪崩脉冲 */
  function startCascadeOutageFlows(): void {
    clearFloorFlows();
    const paths: [THREE.Vector3[], number, number, boolean][] = [
      [[vecOf('bb-a'), vecOf('dc-east')], 2, 0.38, true],
      [[vecOf('bb-b'), vecOf('dc-east'), vecOf('dc-west')], 2, 0.36, true],
      [[vecOf('dc-east'), vecOf('bb-b'), vecOf('dns-01'), vecOf('inet-eu')], 3, 0.3, false],
      [[vecOf('dns-01'), vecOf('inet-na')], 2, 0.34, false],
      [
        [vecOf('dc-west'), vecOf('bb-b'), vecOf('bb-transit'), vecOf('dns-02'), vecOf('inet-ap')],
        3,
        0.26,
        false,
      ],
      [[vecOf('dc-west'), vecOf('opsmgmt')], 2, 0.36, true],
    ];
    for (const [pts, count, speed, dashed] of paths) {
      floorFxGroup.add(
        stage.makeLine(pts, CRIMSON, dashed ? 2.6 : 3.2, dashed ? 0.8 : 0.92, dashed),
      );
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(particleGeo, new THREE.MeshBasicMaterial({ color: CRIMSON }));
        mesh.scale.setScalar(1.2);
        floorFxGroup.add(mesh);
        floorFlows.push({ mesh, pts, offset: i / count, speed });
      }
    }
  }

  /** 播放安全分阶段维护后的绿色健康流（全部经 BACKBONE-B 稳定承载） */
  function startSafeFlows(): void {
    clearFloorFlows();
    const paths: [THREE.Vector3[], number, number][] = [
      [
        [vecOf('inet-na'), vecOf('pop-01'), vecOf('bb-b'), vecOf('dc-east'), vecOf('webapp')],
        3,
        0.25,
      ],
      [
        [vecOf('inet-eu'), vecOf('dns-01'), vecOf('bb-b'), vecOf('dc-east'), vecOf('dcdata')],
        2,
        0.24,
      ],
      [
        [
          vecOf('inet-ap'),
          vecOf('dns-02'),
          vecOf('bb-transit'),
          vecOf('bb-b'),
          vecOf('dc-west'),
          vecOf('opsmgmt'),
        ],
        3,
        0.22,
      ],
    ];
    for (const [pts, count, speed] of paths) {
      floorFxGroup.add(stage.makeLine(pts, EMERALD, 2.8, 0.82, false));
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(particleGeo, new THREE.MeshBasicMaterial({ color: EMERALD }));
        mesh.scale.setScalar(1.08);
        floorFxGroup.add(mesh);
        floorFlows.push({ mesh, pts, offset: i / count, speed });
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
    const isNight = currentMode === 'night';

    for (const node of NET_NODES) {
      const vis = nodeVisuals.get(node.id)!;
      const vn = vkgNodes.get(node.id)!;
      const hit = hitMap.get(node.id);
      const isSelected = node.id === selectedId;

      let stateColor = vis.baseGlow.clone();
      let tintStrength = isNight ? 0.16 : 0.04;
      let pinClass = 'pin-device';
      let subLabel = '';

      if (currentRepaired) {
        if (node.id === 'bb-a') {
          stateColor = AMBER.clone();
          tintStrength = isNight ? 0.34 : 0.18;
          pinClass = 'pin-hit';
          subLabel = tr('单链排空', 'Draining');
        } else if (
          node.id === 'bb-b' ||
          node.id === 'dns-01' ||
          node.id === 'dns-02' ||
          node.id === 'opsmgmt'
        ) {
          stateColor = EMERALD.clone();
          tintStrength = isNight ? 0.32 : 0.16;
          pinClass = 'pin-safe';
          subLabel =
            node.id === 'bb-b'
              ? tr('全量承载', 'Active')
              : node.id === 'opsmgmt'
                ? tr('运维在线', 'Online')
                : tr('BGP 稳定', 'BGP OK');
        }
      } else if (outageActive) {
        if (
          node.id === 'bb-a' ||
          node.id === 'bb-b' ||
          node.id === 'dns-01' ||
          node.id === 'dns-02' ||
          node.id === 'opsmgmt'
        ) {
          stateColor = CRIMSON.clone();
          tintStrength = isNight ? 0.42 : 0.24;
          pinClass = 'pin-risk';
          subLabel =
            node.id === 'opsmgmt'
              ? tr('运维反锁！', 'LOCKED OUT!')
              : node.role === 'dns'
                ? tr('撤销 BGP！', 'WITHDRAWN!')
                : tr('骨干断连！', 'SEVERED!');
        }
      } else if (hit?.risk) {
        stateColor = node.role === 'dns' ? AMBER.clone() : CRIMSON.clone();
        tintStrength = isNight ? 0.24 : 0.1;
        pinClass = 'pin-risk';
        subLabel = hit.label;
      } else if (hit) {
        pinClass = 'pin-hit';
        subLabel = hit.label;
      }

      if (isSelected) {
        stateColor = AMBER.clone();
        tintStrength = 0.38;
        pinClass = 'pin-selected';
      }

      vis.padMat.color.setHex(isNight ? 0x1e2c3b : 0x3b4d60);
      vis.padMat.emissive.copy(stateColor);
      vis.padMat.emissiveIntensity = isSelected
        ? 0.48
        : pinClass === 'pin-risk' || pinClass === 'pin-safe'
          ? 0.34
          : isNight
            ? 0.18
            : 0.08;

      vis.ringMat.color.copy(stateColor);
      vis.ringMat.opacity = isSelected
        ? 0.88
        : pinClass === 'pin-risk' || pinClass === 'pin-safe'
          ? 0.68
          : isNight
            ? 0.28
            : 0.16;

      // 给统一套件 GLB 材质施加克制的状态自发光染色（保留原有立体结构与阴影）
      for (const m of vis.modelMats) {
        m.emissive.copy(stateColor);
        m.emissiveIntensity = tintStrength;
      }

      vis.pin.element.className = `geo-pin ${pinClass}`;
      vis.pin.element.innerHTML = `<b>${escapeHtml(nodeDisplayName(node))}</b>${
        subLabel ? ` <span>${escapeHtml(subLabel)}</span>` : ''
      }`;

      const vColor = currentRepaired
        ? node.id === 'bb-a'
          ? AMBER
          : activeEntities.has(node.id)
            ? EMERALD
            : 0x4b6378
        : outageActive && pinClass === 'pin-risk'
          ? CRIMSON
          : activeEntities.has(node.id)
            ? ACCENT
            : 0x4b6378;
      vn.mat.color.set(vColor);
      vn.mat.emissive.set(vColor);
      vn.mat.emissiveIntensity = activeEntities.has(node.id) ? 0.62 : 0.12;
      vn.mesh.scale.setScalar(activeEntities.has(node.id) ? 1.24 : 0.85);
    }

    for (const item of linkLines) {
      if (currentRepaired) {
        if (item.kind === 'backbone-a') item.line.material.color.copy(AMBER);
        else if (
          item.kind === 'backbone-b' ||
          item.kind === 'public' ||
          item.kind === 'healthcheck' ||
          item.kind === 'mgmt'
        ) {
          item.line.material.color.copy(EMERALD);
        }
      } else if (outageActive) {
        if (item.kind !== 'core') item.line.material.color.copy(CRIMSON);
      } else {
        if (item.kind === 'healthcheck') item.line.material.color.copy(AMBER);
        else if (item.kind === 'mgmt') item.line.material.color.copy(CRIMSON);
        else if (item.kind === 'backbone-b') item.line.material.color.copy(ACCENT);
        else item.line.material.color.setHex(0x5c7288);
      }
    }

    for (const [cname, c] of classNodes.entries()) {
      const on = activeClasses.has(cname);
      c.mat.color.copy(on ? ACCENT : PURPLE);
      c.mat.emissive.copy(on ? ACCENT : PURPLE);
      c.mat.emissiveIntensity = on ? 0.68 : 0.16;
      c.mesh.scale.setScalar(on ? 1.22 : 0.9);
      c.pin.element.className = `geo-pin ${on ? 'pin-hit' : 'pin-class'}`;
    }
  }

  function playQueryAnimation(q: NetopsQueryState): void {
    clearFx();
    const hitColor = currentRepaired ? EMERALD : q.hits.some((h) => h.risk) ? CRIMSON : ACCENT;

    for (const [fromC, toC] of q.plan.axioms) {
      const a = classNodes.get(fromC)?.pos;
      const b = classNodes.get(toC)?.pos;
      if (a && b) addBeam(a, b, hitColor, 0.05, 0.78);
    }

    const primaryClass =
      classNodes.get(q.plan.classes[0])?.pos ?? new THREE.Vector3(0, LAYER.ontology, 0);
    for (const eid of q.plan.entities) {
      const vpos = vkgNodes.get(eid)?.pos;
      if (vpos) addBeam(primaryClass, vpos, AMBER, 0.88, 1.62);
    }

    for (const eid of q.plan.entities) {
      const vpos = vkgNodes.get(eid)?.pos;
      const n = nodeById.get(eid);
      if (vpos && n) {
        addBeam(vpos, new THREE.Vector3(n.pos[0], 34, n.pos[1]), hitColor, 1.72, 2.4);
      }
    }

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
    stage.hemi.intensity = mode === 'night' ? Math.max(p.hemi, 0.95) : p.hemi;
    stage.sun.color.setHex(p.sun);
    stage.sun.intensity = mode === 'night' ? Math.max(p.sunIntensity, 1.05) : p.sunIntensity;
    stage.renderer.toneMappingExposure = p.exposure;
    stage.bloom.strength = mode === 'night' ? Math.min(p.bloom, 0.34) : p.bloom;
    floorMat.color.setHex(mode === 'day' ? 0xdbe2e6 : 0x101824);
    for (const pm of planeMats) pm.opacity = mode === 'day' ? 0.11 : 0.14;
    syncVisualState();
  }

  function flyToDefault(instant = false): void {
    const scale = stage.framingScale(1.35, 1.75);
    const pos =
      currentView === 'layers'
        ? new THREE.Vector3(175 * scale, 665 * scale, 1520 * scale)
        : new THREE.Vector3(0, 650 * scale, 920 * scale);
    const target =
      currentView === 'layers' ? new THREE.Vector3(0, 210, 0) : new THREE.Vector3(0, 18, 10);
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
    if (Math.abs(stage.mix - mixTarget) > 0.002) {
      const step = reduced ? 1 : Math.min(1, dt * 3.4);
      stage.mix += (mixTarget - stage.mix) * step;
      if (Math.abs(stage.mix - mixTarget) < 0.003) stage.mix = mixTarget;
    }
    layersGroup.visible = stage.mix > 0.02;
    layersGroup.scale.y = Math.max(0.01, easeInOut(stage.mix));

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

    if (floorFlows.length > 0) {
      const tSec = _now * 0.001;
      for (const f of floorFlows) {
        const u = (tSec * f.speed + f.offset) % 1;
        const segs = f.pts.length - 1;
        const scaled = u * segs;
        const idx = Math.min(segs - 1, Math.floor(scaled));
        const local = scaled - idx;
        f.mesh.position.lerpVectors(f.pts[idx], f.pts[idx + 1], local);
      }
    }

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
          new THREE.Vector3(node.pos[0], currentView === 'layers' ? 190 : 32, node.pos[1]),
          currentView === 'layers' ? 780 : 540,
        );
      }
    },
    setRepaired(repaired) {
      currentRepaired = repaired;
      if (repaired) {
        outageActive = false;
        startSafeFlows();
      } else {
        clearFloorFlows();
      }
      if (currentQuery) {
        currentQuery = { ...currentQuery, repaired };
      }
      syncVisualState();
    },
    setOutage(outage) {
      outageActive = outage;
      if (outage && !currentRepaired) {
        startCascadeOutageFlows();
      } else if (!currentRepaired) {
        clearFloorFlows();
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
      if (!focus) return;
      const scale = stage.framingScale(1.35, 1.75);

      if (focus === 'overview') {
        currentView = 'topology';
        mixTarget = 0;
        outageActive = false;
        if (!currentRepaired) clearFloorFlows();
        syncVisualState();
        stage.flyToPose(
          new THREE.Vector3(25 * scale, 615 * scale, 880 * scale),
          new THREE.Vector3(0, 18, 12),
          1050,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-10, 128, -145),
            'pin-marker',
            'both',
            true,
          );
        }
      } else if (focus === 'cascade-risk') {
        currentView = 'topology';
        mixTarget = 0;
        outageActive = false;
        if (!currentRepaired) clearFloorFlows();
        syncVisualState();
        stage.flyToPose(
          new THREE.Vector3(-135 * scale, 355 * scale, 520 * scale),
          new THREE.Vector3(-115, 22, 20),
          1120,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-210, 102, 10),
            'pin-marker pin-marker-risk',
            'both',
            true,
          );
        }
      } else if (focus === 'mgmt-lockout') {
        currentView = 'topology';
        mixTarget = 0;
        outageActive = false;
        if (!currentRepaired) clearFloorFlows();
        syncVisualState();
        stage.flyToPose(
          new THREE.Vector3(245 * scale, 320 * scale, 470 * scale),
          new THREE.Vector3(295, 20, 120),
          1120,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(395, 98, 165),
            'pin-marker pin-marker-risk',
            'both',
            true,
          );
        }
      } else if (focus === 'trad-input') {
        currentView = 'topology';
        mixTarget = 0;
        outageActive = false;
        if (!currentRepaired) clearFloorFlows();
        syncVisualState();
        stage.flyToPose(
          new THREE.Vector3(-35 * scale, 470 * scale, 700 * scale),
          new THREE.Vector3(-25, 22, 10),
          1050,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-10, 96, -140),
            'pin-marker',
            'both',
            true,
          );
        }
      } else if (focus === 'trad-outage') {
        currentView = 'topology';
        mixTarget = 0;
        if (!currentRepaired) {
          outageActive = true;
          startCascadeOutageFlows();
          syncVisualState();
        }
        stage.flyToPose(
          new THREE.Vector3(-10 * scale, 445 * scale, 665 * scale),
          new THREE.Vector3(-15, 22, 20),
          1100,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-210, 98, 12),
            'pin-marker pin-marker-risk',
            'both',
            true,
          );
        }
      } else if (focus === 'onto-input') {
        currentView = 'layers';
        mixTarget = 1;
        outageActive = false;
        if (!currentRepaired) clearFloorFlows();
        syncVisualState();
        stage.flyToPose(
          new THREE.Vector3(175 * scale, 610 * scale, 1450 * scale),
          new THREE.Vector3(-10, 220, 0),
          1150,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-45, LAYER.ontology + 42, -140),
            'pin-marker',
            'layers',
            true,
          );
        }
      } else if (focus === 'onto-safe') {
        currentView = 'layers';
        mixTarget = 1;
        outageActive = false;
        syncVisualState();
        stage.flyToPose(
          new THREE.Vector3(160 * scale, 635 * scale, 1490 * scale),
          new THREE.Vector3(0, 215, 0),
          1100,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-195, LAYER.ontology + 42, 115),
            'pin-marker pin-marker-ok',
            'layers',
            true,
          );
        }
      } else if (focus === 'repaired') {
        currentView = 'topology';
        mixTarget = 0;
        outageActive = false;
        startSafeFlows();
        syncVisualState();
        stage.flyToPose(
          new THREE.Vector3(15 * scale, 540 * scale, 780 * scale),
          new THREE.Vector3(0, 18, 12),
          1100,
        );
        if (marker) {
          stage.addPin(
            `<i></i>${escapeHtml(marker)}`,
            new THREE.Vector3(-10, 96, 10),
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
      disposed = true;
      clearFx();
      clearFloorFlows();
      stage.dispose();
    },
  };
}
