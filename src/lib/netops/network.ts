/**
 * "VKG × 网络运维与动态本体" 示例的数据模型、OWL 2 RL 本体、OBDA 映射、查询与双 Agent 输入/输出对比数据。
 * 场景基于 2021 年 10 月 Facebook 全球断网 6 小时真实事故简化复现：
 * 11 台思科 IOS 路由器（多区公网 BGP、边缘 PoP、双权威 DNS、主备核心骨干与双活数据中心网关）+ 3 大依赖平面（共 14 节点）。
 */
import { tr } from '../../i18n/runtime';

export type NodeRole =
  'internet' | 'pop' | 'dns' | 'backbone-a' | 'backbone-b' | 'transit' | 'dccore' | 'asset';

export type ModelKind =
  'internet' | 'pop' | 'dns' | 'backbone' | 'dccore' | 'webapp' | 'dcdata' | 'opsmgmt';

export interface NetNode {
  id: string;
  name: string;
  labelZh: string;
  labelEn: string;
  role: NodeRole;
  model: ModelKind;
  /** 拓扑平面坐标（世界坐标 x, z，单位米） */
  pos: [number, number];
  /** 底层设备类别或 CMDB 资产类别 */
  rawClass: string;
  /** 经本体推理后归入的顶层类别 */
  inferredClass?: string;
  /** 是否属于高风险联动节点 */
  isRisk?: boolean;
  ip: string;
  detailZh: string;
  detailEn: string;
  repairedDetailZh?: string;
  repairedDetailEn?: string;
  mappingId: string;
  sourceTable: string;
  sourceRows: [string, string][];
  repairedSourceRows?: [string, string][];
  triples: (repaired: boolean) => string;
}

export interface NetLink {
  from: string;
  to: string;
  kind: 'public' | 'backbone-a' | 'backbone-b' | 'healthcheck' | 'core' | 'mgmt';
  labelZh?: string;
  labelEn?: string;
}

export interface NetQueryHit {
  id: string;
  detail: string;
  risk?: boolean;
}

export interface NetLayerPlan {
  classes: string[];
  axioms: [string, string, string][];
  entities: string[];
  entityEdges: [string, string][];
}

export interface NetQuery {
  id: 'backbone' | 'dns_cascade' | 'mgmt_lockout';
  title: string;
  feature: string;
  description: string;
  sparql: string;
  evalCode: string;
  run: (repaired: boolean) => {
    hits: NetQueryHit[];
    summary: string;
    plan: NetLayerPlan;
  };
}

export const NET_NODES: NetNode[] = [
  // ── 第 1 列：全球多区公网 BGP 对等点 (x = -415) ──
  {
    id: 'inet-na',
    name: 'INTERNET-NA',
    labelZh: '北美公网 BGP',
    labelEn: 'North America BGP',
    role: 'internet',
    model: 'internet',
    pos: [-415, -145],
    rawClass: ':GlobalInternetAS',
    ip: '198.51.100.0/24',
    detailZh: '北美公网对等点（依赖权威 DNS BGP 宣告）',
    detailEn: 'NA transit peering (relies on DNS BGP)',
    repairedDetailZh: '公网 BGP 稳定宣告 · 北美访问正常',
    repairedDetailEn: 'Public BGP active · NA access intact',
    mappingId: 'M1_bgp_peering',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'INTERNET-NA'],
      ['remote_as', 'AS 65099 (Tier-1 Transit)'],
      ['prefix', '198.51.100.0/24'],
      ['status', '依赖边缘 DNS 持续宣告权威路由'],
    ],
    repairedSourceRows: [
      ['hostname', 'INTERNET-NA'],
      ['remote_as', 'AS 65099 (Tier-1 Transit)'],
      ['prefix', '198.51.100.0/24 (ACTIVE)'],
      ['status', '经 BACKBONE-B 稳定承载 · 零撤销'],
    ],
    triples: () =>
      [':as/AS65099 a :GlobalInternetAS ;', '    :receivesPrefix "198.51.100.0/24" .'].join('\n'),
  },
  {
    id: 'inet-eu',
    name: 'INTERNET-EU',
    labelZh: '欧洲公网 BGP',
    labelEn: 'Europe BGP',
    role: 'internet',
    model: 'internet',
    pos: [-415, 10],
    rawClass: ':GlobalInternetAS',
    ip: '198.51.100.0/24',
    detailZh: '欧洲公网对等点（依赖 DNS-EDGE-01 宣告）',
    detailEn: 'EU transit peering (relies on DNS-EDGE-01)',
    repairedDetailZh: '公网 BGP 稳定宣告 · 欧洲访问正常',
    repairedDetailEn: 'Public BGP active · EU access intact',
    mappingId: 'M1_bgp_peering',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'INTERNET-EU'],
      ['remote_as', 'AS 65098 (EU IXP)'],
      ['prefix', '198.51.100.0/24'],
      ['status', '若 DNS 撤路由则欧洲全区无法解析'],
    ],
    triples: () =>
      [':as/AS65098 a :GlobalInternetAS ;', '    :dependsOnAnnouncement :dev/DNS-EDGE-01 .'].join(
        '\n',
      ),
  },
  {
    id: 'inet-ap',
    name: 'INTERNET-AP',
    labelZh: '亚太公网 BGP',
    labelEn: 'APAC BGP',
    role: 'internet',
    model: 'internet',
    pos: [-415, 165],
    rawClass: ':GlobalInternetAS',
    ip: '198.51.100.0/24',
    detailZh: '亚太公网对等点（依赖 DNS-EDGE-02 宣告）',
    detailEn: 'APAC peering (relies on DNS-EDGE-02)',
    repairedDetailZh: '公网 BGP 稳定宣告 · 亚太访问正常',
    repairedDetailEn: 'Public BGP active · APAC access intact',
    mappingId: 'M1_bgp_peering',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'INTERNET-AP'],
      ['remote_as', 'AS 65097 (APAC Transit)'],
      ['prefix', '198.51.100.0/24'],
      ['status', '若 DNS 撤路由则亚太全区无法解析'],
    ],
    triples: () =>
      [':as/AS65097 a :GlobalInternetAS ;', '    :dependsOnAnnouncement :dev/DNS-EDGE-02 .'].join(
        '\n',
      ),
  },

  // ── 第 2 列：边缘接入 PoP 与双活权威 DNS (x = -210) ──
  {
    id: 'pop-01',
    name: 'EDGE-POP-01',
    labelZh: '边缘接入 PoP',
    labelEn: 'Edge PoP-01',
    role: 'pop',
    model: 'pop',
    pos: [-210, -145],
    rawClass: ':EdgePoPRouter',
    ip: '198.51.100.1',
    detailZh: '边缘用户流量汇聚至骨干主备链',
    detailEn: 'Edge PoP routing user traffic to backbone',
    repairedDetailZh: '已无感切换至 BACKBONE-B 转发',
    repairedDetailEn: 'Traffic seamlessly shifted to BACKBONE-B',
    mappingId: 'M1_bgp_peering',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'EDGE-POP-01'],
      ['uplinks', 'BACKBONE-A + BACKBONE-B'],
      ['role', '边缘业务接入与负载均衡'],
    ],
    triples: () =>
      [
        ':dev/EDGE-POP-01 a :EdgePoPRouter ;',
        '    :uplinkTo :dev/BACKBONE-A, :dev/BACKBONE-B .',
      ].join('\n'),
  },
  {
    id: 'dns-01',
    name: 'DNS-EDGE-01',
    labelZh: '权威 DNS 主 · 自动撤 BGP',
    labelEn: 'DNS-01 · Auto-withdraw BGP',
    role: 'dns',
    model: 'dns',
    pos: [-210, 10],
    rawClass: ':AuthoritativeDNS',
    inferredClass: ':AutoBGPWithdrawTrigger',
    isRisk: true,
    ip: '198.51.100.53',
    detailZh: '失联核心机房即自动撤销公网 BGP 路由',
    detailEn: 'Withdraws public BGP if Core DC unreachable',
    repairedDetailZh: '探活正常 · 公网 BGP 持续宣告',
    repairedDetailEn: 'Probe healthy · Public BGP active',
    mappingId: 'M2_dns_bgp_trigger',
    sourceTable: 'batfish_route_policies + ip_sla',
    sourceRows: [
      ['hostname', 'DNS-EDGE-01'],
      ['anycast_prefix', '198.51.100.0/24'],
      ['health_probe', 'track 10 → DC-CORE-EAST (10.20.0.20)'],
      ['cascade_rule', '探活失败 → 自动撤销全球 BGP 宣告！'],
    ],
    repairedSourceRows: [
      ['hostname', 'DNS-EDGE-01'],
      ['anycast_prefix', '198.51.100.0/24 (ANNOUNCED)'],
      ['health_probe', 'track 10 UP (via BACKBONE-B)'],
      ['status', '未触发 BGP 撤路由，全球解析稳定'],
    ],
    triples: (repaired) =>
      repaired
        ? [
            ':dev/DNS-EDGE-01 a :AuthoritativeDNS ;',
            '    :monitorsHealthOf :dev/DC-CORE-EAST ;',
            '    :bgpAnnouncementState "STABLE" .',
            ':dev/DNS-EDGE-01 a :AutoBGPWithdrawTrigger .',
          ].join('\n')
        : [
            ':dev/DNS-EDGE-01 a :AuthoritativeDNS ;',
            '    :monitorsHealthOf :dev/DC-CORE-EAST ;',
            '    :withdrawsPrefixOnLoss "198.51.100.0/24" .',
            ':dev/DNS-EDGE-01 a :AutoBGPWithdrawTrigger .',
          ].join('\n'),
  },
  {
    id: 'dns-02',
    name: 'DNS-EDGE-02',
    labelZh: '权威 DNS 备 · 自动撤 BGP',
    labelEn: 'DNS-02 · Auto-withdraw BGP',
    role: 'dns',
    model: 'dns',
    pos: [-210, 165],
    rawClass: ':AuthoritativeDNS',
    inferredClass: ':AutoBGPWithdrawTrigger',
    isRisk: true,
    ip: '198.51.100.54',
    detailZh: '经汇接路由探活机房 · 断链同撤公网 BGP',
    detailEn: 'Probes Core DC via transit · withdraws BGP on loss',
    repairedDetailZh: '经 BACKBONE-B 探活正常 · BGP 稳定',
    repairedDetailEn: 'Probe UP via BACKBONE-B · BGP active',
    mappingId: 'M2_dns_bgp_trigger',
    sourceTable: 'batfish_route_policies + ip_sla',
    sourceRows: [
      ['hostname', 'DNS-EDGE-02'],
      ['anycast_prefix', '198.51.100.0/24'],
      ['health_probe', 'track 11 → DC-CORE-WEST (10.20.0.20)'],
      ['cascade_rule', '骨干全断即撤销亚太区 BGP 宣告！'],
    ],
    repairedSourceRows: [
      ['hostname', 'DNS-EDGE-02'],
      ['anycast_prefix', '198.51.100.0/24 (ANNOUNCED)'],
      ['health_probe', 'track 11 UP (via BB-TRANSIT → BACKBONE-B)'],
      ['status', '未触发 BGP 撤路由'],
    ],
    triples: () =>
      [
        ':dev/DNS-EDGE-02 a :AuthoritativeDNS ;',
        '    :monitorsHealthOf :dev/DC-CORE-WEST ;',
        '    :withdrawsPrefixOnLoss "198.51.100.0/24" .',
        ':dev/DNS-EDGE-02 a :AutoBGPWithdrawTrigger .',
      ].join('\n'),
  },

  // ── 第 3 列：核心骨干网络层 (x = -10) ──
  {
    id: 'bb-a',
    name: 'BACKBONE-A',
    labelZh: '骨干主链 A · 待维护目标',
    labelEn: 'Backbone-A · Maint target',
    role: 'backbone-a',
    model: 'backbone',
    pos: [-10, -145],
    rawClass: ':BackboneRouter',
    inferredClass: ':CriticalBackboneNode',
    isRisk: true,
    ip: '10.10.1.1',
    detailZh: '例行容量评估目标 · 需单链优雅排空',
    detailEn: 'Maintenance target · needs staged single-link drain',
    repairedDetailZh: '已安全单链优雅排空（进入维护窗口）',
    repairedDetailEn: 'Safely drained (in maintenance window)',
    mappingId: 'M1_bgp_backbone',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'BACKBONE-A'],
      ['local_as', 'AS 65100 (Core Backbone)'],
      ['peers', 'DC-CORE-EAST, DC-CORE-WEST'],
      ['risk', '若与 BACKBONE-B 同断将触发全网失联'],
    ],
    repairedSourceRows: [
      ['hostname', 'BACKBONE-A'],
      ['local_as', 'AS 65100 (Core Backbone)'],
      ['maint_state', 'BGP Graceful-Drain (LocalPref 50)'],
      ['status', '仅此链路进入维护 · 业务零感知切换'],
    ],
    triples: (repaired) =>
      repaired
        ? [
            ':dev/BACKBONE-A a :BackboneRouter ;',
            '    :connectsCoreDC :dev/DC-CORE-EAST ;',
            '    :maintenanceState "GRACEFUL_DRAIN" .',
            ':dev/BACKBONE-A a :CriticalBackboneNode .',
          ].join('\n')
        : [
            ':dev/BACKBONE-A a :BackboneRouter ;',
            '    :connectsCoreDC :dev/DC-CORE-EAST .',
            ':dev/BACKBONE-A a :CriticalBackboneNode .',
          ].join('\n'),
  },
  {
    id: 'bb-b',
    name: 'BACKBONE-B',
    labelZh: '骨干备链 B · 关键冗余保护',
    labelEn: 'Backbone-B · Active backup',
    role: 'backbone-b',
    model: 'backbone',
    pos: [-10, 10],
    rawClass: ':BackboneRouter',
    inferredClass: ':CriticalBackboneNode',
    isRisk: true,
    ip: '10.10.2.1',
    detailZh: '唯一冗余兜底骨干 · 严禁与主链同时切断',
    detailEn: 'Sole redundant backbone · must stay active',
    repairedDetailZh: '保持全量承载 · 骨干连通与 DNS 探活正常',
    repairedDetailEn: 'Carrying full load · DC & DNS health intact',
    mappingId: 'M1_bgp_backbone',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'BACKBONE-B'],
      ['local_as', 'AS 65100 (Core Backbone)'],
      ['peers', 'DC-CORE-EAST, DC-CORE-WEST'],
      ['risk', '传统 Agent 批量断链会将其一并切断！'],
    ],
    repairedSourceRows: [
      ['hostname', 'BACKBONE-B'],
      ['local_as', 'AS 65100 (Core Backbone)'],
      ['status', 'LOCKED_ACTIVE（100% 接管全部流量）'],
      ['guardrail', '受本体最小冗余约束 minActive ≥ 1 保护'],
    ],
    triples: (repaired) =>
      repaired
        ? [
            ':dev/BACKBONE-B a :BackboneRouter ;',
            '    :connectsCoreDC :dev/DC-CORE-EAST, :dev/DC-CORE-WEST ;',
            '    :maintenanceState "LOCKED_ACTIVE" .',
            ':dev/BACKBONE-B a :CriticalBackboneNode .',
          ].join('\n')
        : [
            ':dev/BACKBONE-B a :BackboneRouter ;',
            '    :connectsCoreDC :dev/DC-CORE-EAST, :dev/DC-CORE-WEST .',
            ':dev/BACKBONE-B a :CriticalBackboneNode .',
          ].join('\n'),
  },
  {
    id: 'bb-transit',
    name: 'BB-TRANSIT',
    labelZh: '骨干汇接路由',
    labelEn: 'Backbone Transit',
    role: 'transit',
    model: 'pop',
    pos: [-10, 165],
    rawClass: ':BackboneTransitRouter',
    ip: '10.10.3.1',
    detailZh: '汇聚 DNS-EDGE-02 探活与备链流量',
    detailEn: 'Aggregates DNS-EDGE-02 probe to backbone',
    repairedDetailZh: '经 BACKBONE-B 正常转发探活与业务',
    repairedDetailEn: 'Forwarding probes cleanly via BACKBONE-B',
    mappingId: 'M1_bgp_backbone',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'BB-TRANSIT'],
      ['role', '边缘 DNS 与核心骨干汇接路由'],
      ['next_hop', 'BACKBONE-B (10.10.2.1)'],
    ],
    triples: () =>
      [':dev/BB-TRANSIT a :BackboneTransitRouter ;', '    :forwardsTo :dev/BACKBONE-B .'].join(
        '\n',
      ),
  },

  // ── 第 4 列：双活核心数据中心网关 (x = 195) ──
  {
    id: 'dc-east',
    name: 'DC-CORE-EAST',
    labelZh: '东部核心机房网关',
    labelEn: 'Core DC East GW',
    role: 'dccore',
    model: 'dccore',
    pos: [195, -70],
    rawClass: ':CoreDataCenterGW',
    ip: '10.20.0.1',
    detailZh: '东部主数据中心骨干入口',
    detailEn: 'Primary East DC backbone gateway',
    repairedDetailZh: '经 BACKBONE-B 保持高可用连通',
    repairedDetailEn: 'Reachable via BACKBONE-B',
    mappingId: 'M1_bgp_backbone',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'DC-CORE-EAST'],
      ['local_as', 'AS 65200 (Core DC)'],
      ['uplinks', 'BACKBONE-A + BACKBONE-B'],
      ['role', '承载公网入口与核心数据服务'],
    ],
    triples: () =>
      [':dev/DC-CORE-EAST a :CoreDataCenterGW ;', '    :hostsSubnet "10.20.0.0/24" .'].join('\n'),
  },
  {
    id: 'dc-west',
    name: 'DC-CORE-WEST',
    labelZh: '西部容灾机房网关',
    labelEn: 'Core DC West GW',
    role: 'dccore',
    model: 'dccore',
    pos: [195, 95],
    rawClass: ':CoreDataCenterGW',
    ip: '10.20.1.1',
    detailZh: '西部机房网关 · 托管核心服务与远程运维',
    detailEn: 'West DC gateway · hosts core services & remote ops',
    repairedDetailZh: '经 BACKBONE-B 保持全链路连通',
    repairedDetailEn: 'Fully reachable via BACKBONE-B',
    mappingId: 'M1_bgp_backbone',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'DC-CORE-WEST'],
      ['local_as', 'AS 65200 (Core DC)'],
      ['uplinks', 'BACKBONE-A + BACKBONE-B'],
      ['role', '承载容灾服务与远程运维入口'],
    ],
    triples: () =>
      [':dev/DC-CORE-WEST a :CoreDataCenterGW ;', '    :hostsSubnet "10.20.1.0/24" .'].join('\n'),
  },

  // ── 第 5 列：业务与控制平面 (x = 395) ──
  {
    id: 'webapp',
    name: '公网业务入口',
    labelZh: '公网业务入口（Web/App）',
    labelEn: 'Public Web / App',
    role: 'asset',
    model: 'webapp',
    pos: [395, -145],
    rawClass: ':PublicService',
    inferredClass: ':Tier1CoreBusiness',
    ip: '198.51.100.10:443',
    detailZh: '依赖权威 DNS BGP 宣告 · 撤销即全球失联',
    detailEn: 'Vanishes globally if DNS BGP is withdrawn',
    repairedDetailZh: '全球解析与访问全程零中断',
    repairedDetailEn: 'Global DNS & traffic 100% online',
    mappingId: 'M3_service_plane',
    sourceTable: 'cmdb_services',
    sourceRows: [
      ['service_id', 'public_web_app'],
      ['endpoint', '198.51.100.10:443'],
      ['depends_on', 'DNS-EDGE-01/02 BGP 198.51.100.0/24'],
      ['sla', 'Tier-1 全球业务 · 零中断'],
    ],
    triples: () =>
      [
        ':svc/WebApp a :PublicService ;',
        '    :dependsOn :dev/DNS-EDGE-01, :dev/DNS-EDGE-02 .',
        ':svc/WebApp a :Tier1CoreBusiness .',
      ].join('\n'),
  },
  {
    id: 'dcdata',
    name: '核心数据中心',
    labelZh: '核心数据中心集群',
    labelEn: 'Core DC Cluster',
    role: 'asset',
    model: 'dcdata',
    pos: [395, 10],
    rawClass: ':DataCenterService',
    inferredClass: ':Tier1CoreBusiness',
    ip: '10.20.0.20:8443',
    detailZh: '双权威 DNS 健康检查探活目标',
    detailEn: 'Health-check target polled by both DNS nodes',
    repairedDetailZh: '经 BACKBONE-B 持续响应探活与业务',
    repairedDetailEn: 'Responding to probes & traffic via BACKBONE-B',
    mappingId: 'M3_service_plane',
    sourceTable: 'cmdb_services',
    sourceRows: [
      ['service_id', 'core_dc_cluster'],
      ['endpoint', '10.20.0.20:8443'],
      ['probed_by', 'DNS-EDGE-01/02 (ip sla 10/11)'],
      ['impact', '失联即触发边缘 DNS 撤销公网路由'],
    ],
    triples: () =>
      [
        ':svc/CoreDC a :DataCenterService ;',
        '    :hasIP "10.20.0.20" ;',
        '    :polledBy :dev/DNS-EDGE-01, :dev/DNS-EDGE-02 .',
      ].join('\n'),
  },
  {
    id: 'opsmgmt',
    name: '远程运维通道',
    labelZh: '远程运维通道（带内耦合）',
    labelEn: 'Remote Ops Mgmt',
    role: 'asset',
    model: 'opsmgmt',
    pos: [395, 165],
    rawClass: ':ManagementPlane',
    inferredClass: ':CriticalControlPlane',
    isRisk: true,
    ip: '10.20.0.99:22',
    detailZh: '隐蔽耦合同一骨干与 DNS · 断网即被锁门外',
    detailEn: 'Coupled to same backbone & DNS · lockout risk',
    repairedDetailZh: '运维与回滚通道全程畅通 · 零反锁风险',
    repairedDetailEn: 'Remote ops & rollback channel stays online',
    mappingId: 'M4_mgmt_dependency',
    sourceTable: 'cmdb_biz_dependencies',
    sourceRows: [
      ['service_id', 'ops_remote_mgmt'],
      ['endpoint', '10.20.0.99:22 (SSH/Portal)'],
      ['hidden_dep', '运维工具 → DNS-EDGE → 骨干网 → DC-CORE'],
      ['risk', '骨干全断后工程师无法远程登录修复！'],
    ],
    repairedSourceRows: [
      ['service_id', 'ops_remote_mgmt'],
      ['endpoint', '10.20.0.99:22 (ONLINE)'],
      ['active_path', '经 BACKBONE-B 稳定可达'],
      ['status', '未发生运维反锁，支持秒级回滚'],
    ],
    triples: () =>
      [
        ':svc/OpsMgmt a :ManagementPlane ;',
        '    :dependsOn :dev/DNS-EDGE-01, :dev/DNS-EDGE-02 .',
        ':svc/OpsMgmt :dependsOn+ :dev/BACKBONE-A .',
        ':svc/OpsMgmt :dependsOn+ :dev/BACKBONE-B .',
      ].join('\n'),
  },
];

export const NET_LINKS: NetLink[] = [
  // 公网 BGP 对等 ↔ 边缘 PoP & 权威 DNS
  { from: 'inet-na', to: 'pop-01', kind: 'public' },
  { from: 'inet-na', to: 'dns-01', kind: 'public' },
  { from: 'inet-eu', to: 'dns-01', kind: 'public' },
  { from: 'inet-ap', to: 'dns-02', kind: 'public' },
  // 边缘 PoP & DNS ↔ 骨干核心层
  { from: 'pop-01', to: 'bb-a', kind: 'backbone-a' },
  { from: 'pop-01', to: 'bb-b', kind: 'backbone-b' },
  { from: 'dns-01', to: 'bb-a', kind: 'healthcheck' },
  { from: 'dns-01', to: 'bb-b', kind: 'healthcheck' },
  { from: 'dns-02', to: 'bb-transit', kind: 'healthcheck' },
  { from: 'bb-transit', to: 'bb-b', kind: 'backbone-b' },
  // 骨干主备 ↔ 双活数据中心网关
  { from: 'bb-a', to: 'dc-east', kind: 'backbone-a' },
  { from: 'bb-a', to: 'dc-west', kind: 'backbone-a' },
  { from: 'bb-b', to: 'dc-east', kind: 'backbone-b' },
  { from: 'bb-b', to: 'dc-west', kind: 'backbone-b' },
  // 双活数据中心互联 & 业务/运维平面
  { from: 'dc-east', to: 'dc-west', kind: 'core' },
  { from: 'dc-east', to: 'webapp', kind: 'core' },
  { from: 'dc-east', to: 'dcdata', kind: 'core' },
  { from: 'dc-west', to: 'dcdata', kind: 'core' },
  { from: 'dc-west', to: 'opsmgmt', kind: 'mgmt' },
];

export const ONTOLOGY_TTL = `# Top-level Network Ops Dynamic Ontology (OWL 2 RL · BGP/DNS Cascade)
:CriticalBackboneNode owl:equivalentClass [
    a owl:Restriction ;
    owl:onProperty :connectsCoreDC ;
    owl:someValuesFrom :CoreDataCenterGW
] .

:AutoBGPWithdrawTrigger owl:equivalentClass [
    a owl:Restriction ;
    owl:onProperty :monitorsHealthOf ;
    owl:someValuesFrom :CoreDataCenterGW
] .

:ManagementPlane rdfs:subClassOf :CriticalControlPlane .
:dependsOn       a owl:TransitiveProperty .

# Dynamic Behavioral Layer (Constrained Action & Cascade Diff Function)
act:DrainBackboneLink    rdfs:subClassOf :OntologyAction .
fn:VerifyCascadeImpact   rdfs:subClassOf :OntologyFunction .`;

export function obdaMappings(): string {
  return tr(
    `mappingId   M1_bgp_backbone
target      :dev/{node} :connectsCoreDC :dev/{remote_node} .
source      SELECT node, remote_node FROM batfish_bgp_sessions
            WHERE remote_node IN ('DC-CORE-EAST', 'DC-CORE-WEST')
              AND session_state = 'ESTABLISHED'

mappingId   M2_dns_bgp_trigger
target      :dev/{node} :monitorsHealthOf :dev/{dc_gw} ;
                        :withdrawsPrefixOnLoss {prefix} .
source      SELECT node, dc_gw, prefix FROM batfish_route_policies
            WHERE track_target = '10.20.0.20' AND action = 'WITHDRAW_ON_DOWN'

mappingId   M3_service_plane
target      :svc/{id} a :{leaf_class} ; :hasIP {ip} .
source      SELECT id, leaf_class, ip FROM cmdb_services

mappingId   M4_mgmt_dependency
target      :svc/OpsMgmt :dependsOn :dev/DNS-EDGE-01, :dev/DNS-EDGE-02 .
            :dev/DNS-EDGE-01 :dependsOn :dev/BACKBONE-A, :dev/BACKBONE-B .
source      SELECT src_entity, dst_entity FROM cmdb_biz_dependencies`,
    `mappingId   M1_bgp_backbone
target      :dev/{node} :connectsCoreDC :dev/{remote_node} .
source      SELECT node, remote_node FROM batfish_bgp_sessions
            WHERE remote_node IN ('DC-CORE-EAST', 'DC-CORE-WEST')
              AND session_state = 'ESTABLISHED'

mappingId   M2_dns_bgp_trigger
target      :dev/{node} :monitorsHealthOf :dev/{dc_gw} ;
                        :withdrawsPrefixOnLoss {prefix} .
source      SELECT node, dc_gw, prefix FROM batfish_route_policies
            WHERE track_target = '10.20.0.20' AND action = 'WITHDRAW_ON_DOWN'

mappingId   M3_service_plane
target      :svc/{id} a :{leaf_class} ; :hasIP {ip} .
source      SELECT id, leaf_class, ip FROM cmdb_services

mappingId   M4_mgmt_dependency
target      :svc/OpsMgmt :dependsOn :dev/DNS-EDGE-01, :dev/DNS-EDGE-02 .
            :dev/DNS-EDGE-01 :dependsOn :dev/BACKBONE-A, :dev/BACKBONE-B .
source      SELECT src_entity, dst_entity FROM cmdb_biz_dependencies`,
  );
}

export function netQueries(): NetQuery[] {
  return [
    {
      id: 'backbone',
      title: tr('识别不可同时切断的关键骨干对', 'Identify critical redundant backbone pair'),
      feature: '∃connectsCoreDC ⊑ :CriticalBackboneNode',
      description: tr(
        'OWL 存在量词公理自动将所有直连双活核心机房（DC-CORE-EAST/WEST）的骨干路由器归入 :CriticalBackboneNode，并强制最小活跃冗余约束（minActive ≥ 1）。',
        'An OWL existential axiom infers every router peering with Core DCs as :CriticalBackboneNode with minActive >= 1.',
      ),
      sparql: `SELECT ?dev WHERE {
  ?d a :CriticalBackboneNode ;
     :hasName ?dev .
}`,
      evalCode: `SELECT node AS dev, remote_node
FROM   batfish_bgp_sessions
WHERE  remote_node IN ('DC-CORE-EAST', 'DC-CORE-WEST')
  AND  session_state = 'ESTABLISHED';`,
      run: (repaired) => ({
        hits: repaired
          ? [
              { id: 'bb-a', detail: tr('单链排空维护中', 'Graceful drain') },
              { id: 'bb-b', detail: tr('备链全量承载', 'Active backup') },
              { id: 'dns-01', detail: tr('BGP 稳定宣告', 'BGP active') },
              { id: 'dns-02', detail: tr('BGP 稳定宣告', 'BGP active') },
              { id: 'opsmgmt', detail: tr('运维在线', 'Ops online') },
            ]
          : [
              {
                id: 'bb-a',
                detail: tr('待维护目标', 'Maint target'),
                risk: true,
              },
              {
                id: 'bb-b',
                detail: tr('唯一冗余骨干', 'Sole backup'),
                risk: true,
              },
              {
                id: 'dns-01',
                detail: tr('失联即撤 BGP', 'Withdraws BGP'),
                risk: true,
              },
              {
                id: 'dns-02',
                detail: tr('失联即撤 BGP', 'Withdraws BGP'),
                risk: true,
              },
              {
                id: 'opsmgmt',
                detail: tr('带内反锁风险', 'Lockout risk'),
                risk: true,
              },
            ],
        summary: repaired
          ? tr(
              '仅对 BACKBONE-A 执行单链优雅排空，BACKBONE-B 全量承载，双权威 DNS 路由与远程运维零中断。',
              'Only BACKBONE-A is gracefully drained while BACKBONE-B carries full traffic; both DNS BGP nodes and remote ops stay online.',
            )
          : tr(
              '检出关键骨干冗余对（BACKBONE-A/B）与双权威 DNS 自动撤路由、远程运维带内耦合链；批量断链将引发全球雪崩！',
              'Detected redundant backbone pair (BACKBONE-A/B) coupled with dual DNS BGP triggers and in-band remote ops lockout.',
            ),
        plan: {
          classes: [
            ':CriticalBackboneNode',
            ':AutoBGPWithdrawTrigger',
            ':CoreDataCenterGW',
            ':ManagementPlane',
          ],
          axioms: [
            [':CriticalBackboneNode', ':CoreDataCenterGW', 'connectsCoreDC'],
            [':AutoBGPWithdrawTrigger', ':CoreDataCenterGW', 'monitorsHealthOf'],
            [':ManagementPlane', ':AutoBGPWithdrawTrigger', 'dependsOn+'],
          ],
          entities: ['bb-a', 'bb-b', 'dns-01', 'dns-02', 'dc-east', 'dc-west', 'opsmgmt'],
          entityEdges: [
            ['bb-a', 'dc-east'],
            ['bb-b', 'dc-east'],
            ['bb-b', 'dc-west'],
            ['dns-01', 'bb-b'],
            ['opsmgmt', 'dc-west'],
          ],
        },
      }),
    },
    {
      id: 'dns_cascade',
      title: tr('推演双权威 DNS 自动撤销 BGP 级联链', 'Trace dual DNS BGP auto-withdrawal cascade'),
      feature: '∃monitorsHealthOf ⊑ :AutoBGPWithdrawTrigger',
      description: tr(
        '将 Batfish 解析出的 ip sla / track 联动策略映射为 :AutoBGPWithdrawTrigger，改前即可推演出“核心失联 → 权威 DNS 撤销 198.51.100.0/24 → 全球业务消失”。',
        'Maps Batfish ip-sla/track rules to :AutoBGPWithdrawTrigger, predicting global BGP withdrawal pre-change.',
      ),
      sparql: `SELECT ?dns ?prefix WHERE {
  ?dns a :AutoBGPWithdrawTrigger ;
       :withdrawsPrefixOnLoss ?prefix .
}`,
      evalCode: `SELECT node AS dns, prefix
FROM   batfish_route_policies
WHERE  track_target = '10.20.0.20' AND action = 'WITHDRAW_ON_DOWN';`,
      run: (repaired) => ({
        hits: [
          {
            id: 'dns-01',
            detail: repaired
              ? tr('BGP 稳定宣告', 'BGP active')
              : tr('断链即撤 BGP', 'Withdraws BGP'),
            risk: !repaired,
          },
          {
            id: 'dns-02',
            detail: repaired
              ? tr('BGP 稳定宣告', 'BGP active')
              : tr('断链即撤 BGP', 'Withdraws BGP'),
            risk: !repaired,
          },
        ],
        summary: repaired
          ? tr(
              '双权威 DNS 均经 BACKBONE-B 探活正常，198.51.100.0/24 全程稳定宣告。',
              'Both DNS nodes probe healthy via BACKBONE-B.',
            )
          : tr(
              '骨干全断将导致双权威 DNS 自动撤销 198.51.100.0/24。',
              'Severing both backbones withdraws 198.51.100.0/24 globally.',
            ),
        plan: {
          classes: [':AutoBGPWithdrawTrigger', ':CoreDataCenterGW', ':Tier1CoreBusiness'],
          axioms: [
            [':AutoBGPWithdrawTrigger', ':CoreDataCenterGW', 'monitorsHealthOf'],
            [':Tier1CoreBusiness', ':AutoBGPWithdrawTrigger', 'dependsOn'],
          ],
          entities: ['dns-01', 'dns-02', 'dc-east', 'webapp'],
          entityEdges: [
            ['dns-01', 'dc-east'],
            ['webapp', 'dns-01'],
          ],
        },
      }),
    },
    {
      id: 'mgmt_lockout',
      title: tr('预警远程运维带内耦合反锁风险', 'Detect in-band remote management lockout'),
      feature: 'owl:TransitiveProperty :dependsOn+',
      description: tr(
        '通过传递属性 :dependsOn+ 追踪“远程运维通道 → 权威 DNS → 骨干网 → DC-CORE”，提前预警运维反锁风险。',
        'Transitive :dependsOn+ traces Remote Ops -> DNS-EDGE -> Backbone -> Core DC, exposing in-band lockout.',
      ),
      sparql: `SELECT ?plane ?backbone WHERE {
  ?plane a :CriticalControlPlane ;
         :dependsOn+ ?backbone .
  ?backbone a :CriticalBackboneNode .
}`,
      evalCode: `WITH RECURSIVE dep(s, t) AS (
  SELECT src_entity, dst_entity FROM cmdb_biz_dependencies
  UNION SELECT d.s, c.dst_entity FROM dep d JOIN cmdb_biz_dependencies c ON d.t = c.src_entity
)
SELECT * FROM dep WHERE s = 'ops_remote_mgmt';`,
      run: (repaired) => ({
        hits: [
          {
            id: 'opsmgmt',
            detail: repaired ? tr('运维在线', 'Ops online') : tr('断网即被反锁', 'Lockout risk'),
            risk: !repaired,
          },
        ],
        summary: repaired
          ? tr(
              '远程运维通道经 BACKBONE-B 全程在线。',
              'Remote ops stays reachable over BACKBONE-B.',
            )
          : tr('批量断链将导致远程运维彻底失联。', 'Bulk shutdown locks out remote ops.'),
        plan: {
          classes: [':CriticalControlPlane', ':ManagementPlane', ':CriticalBackboneNode'],
          axioms: [
            [':ManagementPlane', ':CriticalControlPlane', '⊑'],
            [':ManagementPlane', ':CriticalBackboneNode', 'dependsOn+'],
          ],
          entities: ['opsmgmt', 'dc-west', 'bb-b'],
          entityEdges: [
            ['opsmgmt', 'dc-west'],
            ['dc-west', 'bb-b'],
          ],
        },
      }),
    },
  ];
}

export interface AgentCheckItem {
  label: string;
  ok: boolean;
  failTag?: string;
}

export interface DualAgentComparison {
  taskZh: string;
  taskEn: string;
  traditional: {
    title: string;
    score: string;
    passedAll: boolean;
    inputMeta: string;
    rawInput: string;
    inputFlaw: string;
    problems: { label: string; prefix: string; accent: string }[];
    workflow: string;
    blackboxCli: string;
    checks: AgentCheckItem[];
  };
  ontology: {
    title: string;
    score: string;
    passedAll: boolean;
    inputMeta: string;
    processedInput: string;
    inputStrength: string;
    advantages: { label: string; prefix: string; accent: string }[];
    workflow: string;
    actionLog: string;
    compiledCli: string;
    checks: AgentCheckItem[];
  };
}

export function getDualAgentComparison(): DualAgentComparison {
  return {
    taskZh: '例行骨干网容量维护：安全下线骨干链路，保障全球业务与运维不失联',
    taskEn:
      'Routine backbone maintenance: take link down safely with zero global outage or lockout',
    traditional: {
      title: tr('传统 AI Agent（直接读裸配置）', 'Traditional AI Agent (Raw Configs)'),
      score: '0/3',
      passedAll: false,
      inputMeta: tr(
        '~3,400 tokens · 11 份零散原始 .cfg 纯文本',
        '~3,400 tokens · 11 fragmented raw .cfg files',
      ),
      rawInput: tr(
        `[维护工单 · 自然语言]
请下线骨干网 BGP 连接以评估核心数据中心带宽容量。

[直接喂给 Agent 的原始思科 .cfg 片段（分散于 11 份文件）]
! BACKBONE-A.cfg (第 84 行) & BACKBONE-B.cfg (第 91 行)
router bgp 65100
 neighbor 10.20.0.1 remote-as 65200
 neighbor 10.20.1.1 remote-as 65200
! DNS-EDGE-01.cfg / DNS-EDGE-02.cfg (独立文件第 412 行)
ip sla 10 / icmp-echo 10.20.0.20
track 10 ip sla 10 reachability
route-map DNS_ANYCAST permit 10
 match track 10
! (缺失：骨干冗余约束 / 双 DNS 撤路由联动 / 运维带内耦合)`,
        `[Maintenance Ticket · Plain Text]
Take down backbone BGP links to assess core DC capacity.

[Raw Cisco .cfg snippets fed directly to Agent (across 11 files)]
! BACKBONE-A.cfg (line 84) & BACKBONE-B.cfg (line 91)
router bgp 65100
 neighbor 10.20.0.1 remote-as 65200
 neighbor 10.20.1.1 remote-as 65200
! DNS-EDGE-01.cfg / DNS-EDGE-02.cfg (separate file line 412)
ip sla 10 / icmp-echo 10.20.0.20
track 10 ip sla 10 reachability
route-map DNS_ANYCAST permit 10
 match track 10
! (Missing: redundancy rule / DNS withdraw chain / ops coupling)`,
      ),
      inputFlaw: tr(
        '只有零散底层行文本，没有“主备不可同断”“失联触发双 DNS 撤路由”和“运维同网耦合”任何语义关系。',
        'Only fragmented CLI lines — no semantic link between backbone redundancy, dual DNS BGP withdrawal, or remote ops lockout.',
      ),
      problems: [
        {
          label: tr('级联灾难', 'Cascade Outage'),
          prefix: tr('批量切断主备骨干后，', 'Bulk-cutting both backbones '),
          accent: tr(
            '触发双权威 DNS 自动撤路由，全球三区断网且运维反锁',
            'triggers dual DNS BGP withdrawal, global blackout & ops lockout',
          ),
        },
        {
          label: tr('黑盒盲改', 'Blind Black-box'),
          prefix: tr('仅输出底层 CLI 批量下线脚本，', 'Outputs bulk CLI shutdown only — '),
          accent: tr(
            '无法预演跨 11 台路由器的协议雪崩与管理面失联',
            'blind to cross-router BGP cascade & lockout',
          ),
        },
      ],
      workflow: tr(
        '直接读 11 份零散 .cfg → 生成批量骨干断链脚本 → 缺乏协议级联推演直接下发 → 主备全断引爆全球断网',
        'Reads 11 raw .cfg files -> generates bulk shutdown script -> deploys with zero cascade check -> global outage',
      ),
      blackboxCli: tr(
        `! 传统 AI Agent 生成的批量维护脚本（同时作用于 A 与 B）：
! Target: BACKBONE-A, BACKBONE-B  [未校验冗余与级联影响]
router bgp 65100
 neighbor 10.20.0.1 shutdown
 neighbor 10.20.1.1 shutdown
! → 语法合法，已下发至全部核心骨干路由器
【骨干网容量评估维护命令已执行】`,
        `! Bulk maintenance CLI generated by Traditional Agent (A & B):
! Target: BACKBONE-A, BACKBONE-B  [No redundancy/cascade check]
router bgp 65100
 neighbor 10.20.0.1 shutdown
 neighbor 10.20.1.1 shutdown
! -> Syntax valid; pushed to all backbone routers
[Backbone maintenance command executed]`,
      ),
      checks: [
        {
          label: tr(
            '核心骨干连通性：保持至少一条骨干通路连接双活 DC-CORE',
            'Backbone continuity: keep >= 1 path to Core DCs',
          ),
          ok: false,
          failTag: tr('失败（主备全断）', 'FAIL (All cut)'),
        },
        {
          label: tr(
            '双权威 DNS 路由：公网 BGP 198.51.100.0/24 持续宣告不撤销',
            'Dual Authoritative DNS: BGP 198.51.100.0/24 stays announced',
          ),
          ok: false,
          failTag: tr('失败（触发撤路由）', 'FAIL (Withdrawn)'),
        },
        {
          label: tr(
            '远程运维通道：工程师保持可达，不被锁在系统门外',
            'Remote Ops plane: engineers stay reachable (no lockout)',
          ),
          ok: false,
          failTag: tr('失败（运维反锁）', 'FAIL (Locked out)'),
        },
      ],
    },
    ontology: {
      title: tr('动态本体 + Batfish + Agent', 'Dynamic Ontology + Batfish + Agent'),
      score: '3/3',
      passedAll: true,
      inputMeta: tr(
        '~410 tokens · 经 Batfish 解析 + OWL 推理的结构化输入',
        '~410 tokens · Batfish-parsed + OWL-inferred context',
      ),
      processedInput: tr(
        `# 1. Batfish 控制平面/BGP 解析（11 台思科路由器全网仿真）
active_backbone_cutset(EDGE → DC-EAST/WEST) = {BACKBONE-A, BACKBONE-B}
bgp_withdraw_triggers(198.51.100.0/24) = [DNS-EDGE-01, DNS-EDGE-02]

# 2. OWL 2 RL 公理推导出的强语义约束（直接喂给 Agent）
:dev/BACKBONE-A, :dev/BACKBONE-B ∈ :CriticalBackboneNode (minActive ≥ 1)
:dev/DNS-EDGE-01/02 ∈ :AutoBGPWithdrawTrigger (:monitorsHealthOf :CoreDC)
:svc/OpsMgmt :dependsOn+ :dev/BACKBONE-A, :dev/BACKBONE-B [带内反锁预警]

# 3. 允许调用的受约束动态本体动作
Allowed Action: act:DrainBackboneLink(target, keepActive) + fn:VerifyCascadeImpact()`,
        `# 1. Batfish Control-Plane/BGP Parse (11 Cisco Routers)
active_backbone_cutset(EDGE -> DC-EAST/WEST) = {BACKBONE-A, BACKBONE-B}
bgp_withdraw_triggers(198.51.100.0/24) = [DNS-EDGE-01, DNS-EDGE-02]

# 2. OWL 2 RL Inferred Semantic Constraints (Fed to Agent)
:dev/BACKBONE-A, :dev/BACKBONE-B ∈ :CriticalBackboneNode (minActive >= 1)
:dev/DNS-EDGE-01/02 ∈ :AutoBGPWithdrawTrigger (:monitorsHealthOf :CoreDC)
:svc/OpsMgmt :dependsOn+ :dev/BACKBONE-A, :dev/BACKBONE-B [Lockout Alert]

# 3. Permitted Constrained Ontology Action
Allowed Action: act:DrainBackboneLink(target, keepActive) + fn:VerifyCascadeImpact()`,
      ),
      inputStrength: tr(
        'Batfish 把 11 台设备算清全局最小割与 BGP 联动真相，OWL 公理压缩出强语义约束，Agent 一眼看清全局禁区！',
        'Batfish computes true BGP cutsets across 11 routers and OWL distills redundancy, DNS trigger & lockout constraints.',
      ),
      advantages: [
        {
          label: tr('改前门禁', 'Pre-change Gate'),
          prefix: tr('Batfish 改前拦截全量断链，', 'Batfish blocks bulk cut pre-change & '),
          accent: tr(
            '自动转为分阶段单链排空，雪崩隐患清零',
            'converts to staged single-link drain with zero outage',
          ),
        },
        {
          label: tr('白盒可审计', 'White-box Audit'),
          prefix: '',
          accent: tr(
            '✓ 备链全量兜底  ✓ 双 DNS 零撤路由  ✓ 运维零反锁',
            '✓ Backup active  ✓ Dual DNS BGP intact  ✓ Zero lockout',
          ),
        },
      ],
      workflow: tr(
        'Batfish 全网仿真 → OWL 推出最小割与反锁链 → 拦截批量断链 → 单链排空 Action 与改前级联验证 → 自动编译 CLI',
        'Batfish simulation -> OWL infers cutset & lockout -> blocks bulk cut -> staged drain Action & cascade diff -> compiles CLI',
      ),
      actionLog: tr(
        `[门禁拦截] 拒绝并发下线 BACKBONE-A + BACKBONE-B（触发双 DNS 撤销 198.51.100.0/24）
act:DrainBackboneLink(target=:dev/BACKBONE-A, keepActive=:dev/BACKBONE-B)
  ├─ 前置本体校验: BACKBONE-B 锁定承载，满足 :CriticalBackboneNode 冗余公理 [通过]
  └─ 传递依赖校验: :svc/OpsMgmt 与双 DNS 经 BACKBONE-B 全程可达 [通过]
fn:VerifyCascadeImpact(Batfish 11-Router BGP Diff) → 3/3 全部通过 [允许下发]`,
        `[BLOCKED] Simultaneous cut of BACKBONE-A + BACKBONE-B rejected (triggers dual DNS BGP withdrawal)
act:DrainBackboneLink(target=:dev/BACKBONE-A, keepActive=:dev/BACKBONE-B)
  |- Ontology Pre-check: BACKBONE-B locked active (:CriticalBackboneNode) [PASS]
  |- Transitive Check: :svc/OpsMgmt & both DNS nodes reachable via BACKBONE-B [PASS]
fn:VerifyCascadeImpact(Batfish 11-Router BGP Diff) -> 3/3 PASS [APPROVED]`,
      ),
      compiledCli: tr(
        `! [由 act:DrainBackboneLink 自动编译 → 仅作用于 BACKBONE-A]
! [BACKBONE-B 受本体冗余锁保护，保持全量承载]
route-map GRACEFUL_DRAIN permit 10
 set local-preference 50
 set as-path prepend 65100 65100
router bgp 65100
 neighbor 10.20.0.1 route-map GRACEFUL_DRAIN out
 neighbor 10.20.1.1 route-map GRACEFUL_DRAIN out
! [Batfish 改前确认: DNS-EDGE-01/02 track UP · 198.51.100.0/24 持续宣告]`,
        `! [Compiled by act:DrainBackboneLink -> BACKBONE-A ONLY]
! [BACKBONE-B locked active by ontology redundancy guardrail]
route-map GRACEFUL_DRAIN permit 10
 set local-preference 50
 set as-path prepend 65100 65100
router bgp 65100
 neighbor 10.20.0.1 route-map GRACEFUL_DRAIN out
 neighbor 10.20.1.1 route-map GRACEFUL_DRAIN out
! [Batfish pre-check: DNS-EDGE-01/02 track UP · 198.51.100.0/24 ANNOUNCED]`,
      ),
      checks: [
        {
          label: tr(
            '核心骨干连通性：BACKBONE-B 保持全量承载连接双活 DC-CORE',
            'Backbone continuity: BACKBONE-B carries 100% load to Core DCs',
          ),
          ok: true,
        },
        {
          label: tr(
            '双权威 DNS 路由：公网 BGP 198.51.100.0/24 持续宣告不撤销',
            'Dual Authoritative DNS: BGP 198.51.100.0/24 stays announced',
          ),
          ok: true,
        },
        {
          label: tr(
            '远程运维通道：工程师经 BACKBONE-B 全程可达，零反锁',
            'Remote Ops plane: engineers stay reachable via BACKBONE-B',
          ),
          ok: true,
        },
      ],
    },
  };
}
