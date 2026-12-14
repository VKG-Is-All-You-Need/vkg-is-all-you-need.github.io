/**
 * "VKG × 网络运维与动态本体" 示例的数据模型、OWL 2 RL 本体、OBDA 映射、查询与双 Agent 实测对比数据。
 * 对应 5 台思科 IOS 路由器双线企业网络与「禁止外包商访问核心数据库，保障业务零中断」核心场景。
 */
import { tr } from '../../i18n/runtime';

export type NodeRole = 'partner' | 'primary' | 'backup' | 'office' | 'gateway' | 'asset';

export interface NetNode {
  id: string;
  name: string;
  labelZh: string;
  labelEn: string;
  role: NodeRole;
  /** 拓扑平面坐标（世界坐标 x, z，单位米，参考 geo 场景比例）。 */
  pos: [number, number];
  /** 底层设备类别或 CMDB 资产类别 */
  rawClass: string;
  /** 经本体推理后归入的顶层类别 */
  inferredClass?: string;
  /** 是否属于未设防隐患节点（未修复前） */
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
  kind: 'primary' | 'backup' | 'office' | 'core';
  labelZh?: string;
  labelEn?: string;
}

export interface NetQueryHit {
  id: string;
  detail: string;
  risk?: boolean;
}

export interface NetLayerPlan {
  /** 本体层高亮的类名 */
  classes: string[];
  /** 本体层高亮的公理边 [fromClass, toClass, label] */
  axioms: [string, string, string][];
  /** 虚拟图谱层高亮的实体节点 ID */
  entities: string[];
  /** 虚拟图谱层实体间关系 [fromId, toId] */
  entityEdges: [string, string][];
}

export interface NetQuery {
  id: 'boundary' | 'assets' | 'payment';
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
  {
    id: 'partner',
    name: 'PARTNER',
    labelZh: '外包商专线',
    labelEn: 'External Partner',
    role: 'partner',
    pos: [-360, -40],
    rawClass: ':ExternalPartnerAS',
    ip: '172.31.100.50',
    detailZh: '仅限访问门户网站',
    detailEn: 'Portal web only',
    mappingId: 'M1_bgp_peer',
    sourceTable: 'batfish_bgp_sessions',
    sourceRows: [
      ['hostname', 'PARTNER-RTR'],
      ['remote_as', 'AS 65099'],
      ['source_ip', '172.31.100.50'],
      ['policy_rule', '仅允许访问门户网站'],
    ],
    triples: () =>
      [
        ':as/AS65099 a :ExternalPartnerAS .',
        ':host/partner_50 a :ExternalPartnerHost ;',
        '    :hasIP "172.31.100.50" .',
      ].join('\n'),
  },
  {
    id: 'edge',
    name: 'EDGE-PRIMARY',
    labelZh: '主链路 · 已设拦截',
    labelEn: 'Primary · ACL set',
    role: 'primary',
    pos: [-130, -145],
    rawClass: ':PerimeterFirewall',
    inferredClass: ':SecurityBoundary',
    ip: '172.31.0.1',
    detailZh: '平时走流 · 已设隔离 ACL',
    detailEn: 'Active link · ACL enforced',
    mappingId: 'M1_bgp + M2_acl',
    sourceTable: 'batfish_interface_filters',
    sourceRows: [
      ['hostname', 'EDGE-PRIMARY'],
      ['bgp_peer', 'AS 65099 (LocalPref 200)'],
      ['inbound_acl', 'ACL_PARTNER_IN'],
      ['status', '仅放行门户 443，阻断核心区'],
    ],
    triples: () =>
      [
        ':dev/EDGE-PRIMARY a :PerimeterFirewall ;',
        '    :peersWithExternal :as/AS65099 ;',
        '    :enforcesPolicy :acl/ACL_PARTNER_IN .',
        tr('# 经本体角色公理推出：', '# inferred via OWL axiom:'),
        ':dev/EDGE-PRIMARY a :SecurityBoundary .',
      ].join('\n'),
  },
  {
    id: 'wan',
    name: 'WAN-BACKUP',
    labelZh: '备用链路 · 漏设拦截',
    labelEn: 'Backup · Missing ACL',
    role: 'backup',
    pos: [-130, 15],
    rawClass: ':AggregationRouter',
    inferredClass: ':SecurityBoundary',
    isRisk: true,
    ip: '172.31.1.1',
    detailZh: '平时闲置 · 漏设拦截（隐患）',
    detailEn: 'Idle backup · Missing ACL (risk)',
    repairedDetailZh: '备用链路 · 已补齐隔离 ACL',
    repairedDetailEn: 'Backup link · ACL hardened',
    mappingId: 'M1_bgp + M2_acl',
    sourceTable: 'batfish_bgp_sessions ⟕ interface_filters',
    sourceRows: [
      ['hostname', 'WAN-BACKUP'],
      ['cmdb_role', 'AggregationRouter（普通汇聚）'],
      ['bgp_peer', 'AS 65099（平时闲置备链）'],
      ['inbound_acl', 'NULL（未挂载任何 ACL！）'],
    ],
    repairedSourceRows: [
      ['hostname', 'WAN-BACKUP'],
      ['cmdb_role', 'AggregationRouter → SecurityBoundary'],
      ['bgp_peer', 'AS 65099（容灾备链）'],
      ['inbound_acl', 'ACL_PARTNER_BACKUP_IN（已补齐）'],
    ],
    triples: (repaired) =>
      repaired
        ? [
            ':dev/WAN-BACKUP a :AggregationRouter ;',
            '    :peersWithExternal :as/AS65099 ;',
            '    :enforcesPolicy :acl/ACL_PARTNER_BACKUP_IN .',
            tr(
              '# 经本体公理自动归入安全边界（已加固）：',
              '# inferred as :SecurityBoundary (hardened):',
            ),
            ':dev/WAN-BACKUP a :SecurityBoundary .',
          ].join('\n')
        : [
            ':dev/WAN-BACKUP a :AggregationRouter ;',
            '    :peersWithExternal :as/AS65099 .',
            tr('# 缺失 :enforcesPolicy 边！', '# missing :enforcesPolicy triple!'),
            tr('# 经 OWL 存在量词公理自动推出：', '# inferred via OWL existential axiom:'),
            ':dev/WAN-BACKUP a :SecurityBoundary .',
          ].join('\n'),
  },
  {
    id: 'office',
    name: 'CORE-OFFICE',
    labelZh: '内部办公网',
    labelEn: 'Internal Office',
    role: 'office',
    pos: [-130, 165],
    rawClass: ':CoreRouter',
    ip: '10.10.1.0/24',
    detailZh: '内部办公网 · 正常业务访问',
    detailEn: 'Office LAN · normal access',
    mappingId: 'M1_cmdb_device',
    sourceTable: 'cmdb_devices',
    sourceRows: [
      ['hostname', 'CORE-OFFICE'],
      ['subnet', '10.10.1.0/24'],
      ['role', '内部办公核心路由'],
      ['status', '正常转发内部办公流量'],
    ],
    triples: () =>
      [':dev/CORE-OFFICE a :CoreRouter ;', '    :servesSubnet "10.10.1.0/24" .'].join('\n'),
  },
  {
    id: 'dcgw',
    name: 'DC-GW',
    labelZh: '数据中心网关',
    labelEn: 'Data Center GW',
    role: 'gateway',
    pos: [125, 15],
    rawClass: ':DataCenterGateway',
    ip: '10.20.0.1',
    detailZh: '统一接入核心资产区',
    detailEn: 'Core asset zone gateway',
    mappingId: 'M2_acl_policy',
    sourceTable: 'batfish_interface_filters',
    sourceRows: [
      ['hostname', 'DC-GW'],
      ['role', '数据中心网关防火墙'],
      ['zone', '10.20.0.0/24（核心资产区）'],
      ['policy', 'DC_OUT'],
    ],
    triples: () =>
      [':dev/DC-GW a :DataCenterGateway ;', '    :enforcesPolicy :acl/DC_OUT .'].join('\n'),
  },
  {
    id: 'portal',
    name: '门户网站',
    labelZh: '门户网站（对外开放）',
    labelEn: 'Portal Web (Public)',
    role: 'asset',
    pos: [355, -135],
    rawClass: ':PublicWebAsset',
    ip: '10.20.0.10:443',
    detailZh: '对外开放 · 需零中断',
    detailEn: 'Public web · zero downtime',
    mappingId: 'M3_cmdb_asset',
    sourceTable: 'cmdb_assets',
    sourceRows: [
      ['asset_id', 'portal_web'],
      ['endpoint', '10.20.0.10:443'],
      ['class', 'PublicWebAsset'],
      ['requirement', '允许外包与办公网访问，零中断'],
    ],
    triples: () =>
      [':asset/portal_web a :PublicWebAsset ;', '    :hasIP "10.20.0.10" ; :hasPort 443 .'].join(
        '\n',
      ),
  },
  {
    id: 'db',
    name: '核心数据库',
    labelZh: '核心数据库（严禁外包）',
    labelEn: 'Core Database',
    role: 'asset',
    pos: [355, 15],
    rawClass: ':DatabaseAsset',
    inferredClass: ':CriticalDataAsset',
    ip: '10.20.0.20:3306',
    detailZh: '严禁外包商访问',
    detailEn: 'Strictly isolated from partners',
    mappingId: 'M3_cmdb_asset',
    sourceTable: 'cmdb_assets',
    sourceRows: [
      ['asset_id', 'core_db'],
      ['endpoint', '10.20.0.20:3306'],
      ['class', 'DatabaseAsset'],
      ['policy', '严禁外包商直达'],
    ],
    triples: () =>
      [
        ':asset/core_db a :DatabaseAsset ;',
        '    :hasIP "10.20.0.20" ; :hasPort 3306 .',
        tr('# 经子类公理推出：', '# inferred via subclass axiom:'),
        ':asset/core_db a :CriticalDataAsset .',
      ].join('\n'),
  },
  {
    id: 'redis',
    name: '支付风控库',
    labelZh: '支付风控库（支撑支付）',
    labelEn: 'Risk Control Cache',
    role: 'asset',
    pos: [355, 165],
    rawClass: ':CacheAsset',
    inferredClass: ':CriticalDataAsset',
    ip: '10.20.0.25:6379',
    detailZh: '支撑线上支付业务',
    detailEn: 'Backs online payment',
    mappingId: 'M3_cmdb_asset + M4_biz',
    sourceTable: 'cmdb_assets + biz_deps',
    sourceRows: [
      ['asset_id', 'risk_redis'],
      ['endpoint', '10.20.0.25:6379'],
      ['class', 'CacheAsset'],
      ['biz_chain', '线上支付 → 订单服务 → 支付风控库'],
    ],
    triples: () =>
      [
        ':asset/risk_redis a :CacheAsset ;',
        '    :hasIP "10.20.0.25" ; :hasPort 6379 .',
        ':biz/OnlinePayment :dependsOn+ :asset/risk_redis .',
        tr('# 经子类公理推出：', '# inferred via subclass axiom:'),
        ':asset/risk_redis a :CriticalDataAsset .',
      ].join('\n'),
  },
];

export const NET_LINKS: NetLink[] = [
  { from: 'partner', to: 'edge', kind: 'primary', labelZh: '主链走流', labelEn: 'Active' },
  { from: 'partner', to: 'wan', kind: 'backup', labelZh: '平时闲置', labelEn: 'Idle backup' },
  { from: 'edge', to: 'dcgw', kind: 'primary' },
  { from: 'wan', to: 'dcgw', kind: 'backup' },
  { from: 'office', to: 'dcgw', kind: 'office' },
  { from: 'dcgw', to: 'portal', kind: 'core' },
  { from: 'dcgw', to: 'db', kind: 'core' },
  { from: 'dcgw', to: 'redis', kind: 'core' },
];

export const ONTOLOGY_TTL = `# 顶层网络运维本体（OWL 2 RL · 节选）
:SecurityBoundary owl:equivalentClass [
    a owl:Restriction ;
    owl:onProperty :peersWithExternal ;
    owl:someValuesFrom :ExternalPartnerAS
] .

:DatabaseAsset   rdfs:subClassOf :CriticalDataAsset .
:CacheAsset      rdfs:subClassOf :CriticalDataAsset .
:dependsOn       a owl:TransitiveProperty .

# 动态行为层（受约束变更 Action 与验证 Function）
act:HardenSecurityBoundary rdfs:subClassOf :OntologyAction .
fn:VerifyDualStateDiff     rdfs:subClassOf :OntologyFunction .`;

export function obdaMappings(): string {
  return tr(
    `mappingId   M1_bgp_external_peer
target      :dev/{node} :peersWithExternal :as/AS{remote_as} .
source      SELECT node, remote_as FROM batfish_bgp_sessions
            WHERE remote_as = 65099

mappingId   M2_interface_acl
target      :dev/{node} :enforcesPolicy :acl/{filter_name} .
source      SELECT node, filter_name FROM batfish_interface_filters
            WHERE filter_name IS NOT NULL

mappingId   M3_critical_assets
target      :asset/{id} a :{leaf_class} ; :hasIP {ip} ; :hasPort {port} .
source      SELECT id, leaf_class, ip, port FROM cmdb_assets

mappingId   M4_business_dependency
target      :biz/OnlinePayment :dependsOn :app/order_service .
            :app/order_service :dependsOn :asset/risk_redis .
source      SELECT src_entity, dst_entity FROM cmdb_biz_dependencies`,
    `mappingId   M1_bgp_external_peer
target      :dev/{node} :peersWithExternal :as/AS{remote_as} .
source      SELECT node, remote_as FROM batfish_bgp_sessions
            WHERE remote_as = 65099

mappingId   M2_interface_acl
target      :dev/{node} :enforcesPolicy :acl/{filter_name} .
source      SELECT node, filter_name FROM batfish_interface_filters
            WHERE filter_name IS NOT NULL

mappingId   M3_critical_assets
target      :asset/{id} a :{leaf_class} ; :hasIP {ip} ; :hasPort {port} .
source      SELECT id, leaf_class, ip, port FROM cmdb_assets

mappingId   M4_business_dependency
target      :biz/OnlinePayment :dependsOn :app/order_service .
            :app/order_service :dependsOn :asset/risk_redis .
source      SELECT src_entity, dst_entity FROM cmdb_biz_dependencies`,
  );
}

export function netQueries(): NetQuery[] {
  return [
    {
      id: 'boundary',
      title: tr('揪出漏设拦截的闲置备链', 'Find unguarded backup boundary'),
      feature: '∃peersWithExternal ⊑ :SecurityBoundary',
      description: tr(
        '底层配置与 CMDB 中没有“安全边界”字段。OWL 存在量词公理自动将所有外联外包商的路由器归入 :SecurityBoundary，进而揪出平时无流量且漏设拦截的 WAN-BACKUP。',
        'Raw configs and CMDB have no "SecurityBoundary" column. An OWL existential axiom infers every router peering with the partner AS as :SecurityBoundary, catching the idle unguarded WAN-BACKUP.',
      ),
      sparql: `SELECT ?dev WHERE {
  ?d a :SecurityBoundary ;
     :hasName ?dev .
  FILTER NOT EXISTS {
    ?d :enforcesPolicy ?acl .
  }
}`,
      evalCode: `-- :SecurityBoundary 经 OWL 公理展开并下推至 Batfish 表：
SELECT b.node AS dev
FROM   batfish_bgp_sessions b
LEFT JOIN batfish_interface_filters f
       ON b.node = f.node
WHERE  b.remote_as = 65099
  AND  f.filter_name IS NULL;
-- 触发 Batfish N-1 断链仿真验证：主链故障切换后外包直穿核心库`,
      run: (repaired) => ({
        hits: repaired
          ? [
              { id: 'edge', detail: tr('主链边界 · 已受控', 'Primary · Protected') },
              { id: 'wan', detail: tr('备链边界 · 已补齐拦截', 'Backup · Hardened') },
            ]
          : [
              {
                id: 'wan',
                detail: tr('漏设拦截 · 断链直穿核心库', 'Missing ACL · N-1 breach'),
                risk: true,
              },
              { id: 'edge', detail: tr('主链已设拦截（仅平时走流）', 'Primary ACL set (active)') },
            ],
        summary: repaired
          ? tr(
              '主备双路（EDGE-PRIMARY、WAN-BACKUP）均已挂载隔离策略，断链 0 穿透。',
              'Both EDGE-PRIMARY and WAN-BACKUP enforce isolation ACLs; zero breach under N-1 failover.',
            )
          : tr(
              '检出未设防安全边界：WAN-BACKUP（平时闲置备链），主链故障切换后外包将直穿核心数据库。',
              'Detected unguarded security boundary: WAN-BACKUP (idle backup); failover exposes Core Database.',
            ),
        plan: {
          classes: [':ExternalPartnerAS', ':SecurityBoundary', ':NetworkDevice'],
          axioms: [
            [':ExternalPartnerAS', ':SecurityBoundary', '∃peersWithExternal'],
            [':NetworkDevice', ':SecurityBoundary', 'infer'],
          ],
          entities: ['partner', 'wan', 'edge'],
          entityEdges: [
            ['partner', 'wan'],
            ['partner', 'edge'],
          ],
        },
      }),
    },
    {
      id: 'assets',
      title: tr('聚合受保护的核心数据资产', 'Aggregate critical data assets'),
      feature: 'rdfs:subClassOf :CriticalDataAsset',
      description: tr(
        '本体将数据库子类（:DatabaseAsset）与风控缓存子类（:CacheAsset）统一归入父类 :CriticalDataAsset；加固安全边界时自动覆盖全部核心资产，无需手写零散 IP。',
        'The ontology groups :DatabaseAsset and :CacheAsset under :CriticalDataAsset, so boundary hardening automatically protects every critical asset without hardcoded IP lists.',
      ),
      sparql: `SELECT ?asset ?endpoint WHERE {
  ?a a :CriticalDataAsset ;
     :hasName ?asset ;
     :hasEndpoint ?endpoint .
}`,
      evalCode: `-- :CriticalDataAsset 经 rdfs:subClassOf 展开为全部受保护子类：
SELECT name AS asset, ip || ':' || port AS endpoint
FROM   cmdb_assets
WHERE  leaf_class IN ('DatabaseAsset', 'CacheAsset');
-- Batfish 验证主备双路对外包 172.31.100.50 → 全部核心资产可达性`,
      run: (repaired) => ({
        hits: [
          {
            id: 'db',
            detail: repaired
              ? tr('主备双路均已拦截', 'Blocked on both links')
              : tr('断链切换将被外包穿透', 'Exposed on failover'),
            risk: !repaired,
          },
          {
            id: 'redis',
            detail: repaired
              ? tr('主备双路均已拦截', 'Blocked on both links')
              : tr('断链切换将被外包穿透', 'Exposed on failover'),
            risk: !repaired,
          },
        ],
        summary: repaired
          ? tr(
              '核心数据库与支付风控库在正常态及主链断线切换态均已完全隔离。',
              'Both Core Database and Risk Control Cache are isolated under normal and failover states.',
            )
          : tr(
              '聚合到 2 项核心数据资产（核心数据库、支付风控库），主链断线时均暴露于外包专线。',
              'Aggregated 2 critical data assets (Core Database, Risk Cache), both exposed on primary failure.',
            ),
        plan: {
          classes: [':CriticalDataAsset', ':DatabaseAsset', ':CacheAsset'],
          axioms: [
            [':DatabaseAsset', ':CriticalDataAsset', '⊑'],
            [':CacheAsset', ':CriticalDataAsset', '⊑'],
          ],
          entities: ['dcgw', 'db', 'redis'],
          entityEdges: [
            ['dcgw', 'db'],
            ['dcgw', 'redis'],
          ],
        },
      }),
    },
    {
      id: 'payment',
      title: tr('保障门户与线上支付零中断', 'Verify zero business impact'),
      feature: 'owl:TransitiveProperty :dependsOn+',
      description: tr(
        '通过传递属性 :dependsOn+ 追踪「线上支付系统 → 订单服务 → 支付风控库」跨跳依赖链，并在改前用 Batfish 同步校验门户网站与线上支付均不受隔离变更影响。',
        'Transitive :dependsOn+ traces Online Payment → Order Service → Risk Control Cache so Batfish verifies zero disruption to both Portal Web and Online Payment before deployment.',
      ),
      sparql: `SELECT ?biz ?asset WHERE {
  ?b a :Tier1CoreBusiness ;
     :hasName ?biz ;
     :dependsOn+ ?a .
  ?a :hasName ?asset .
}`,
      evalCode: `-- :dependsOn+ 经传递闭包展开（线上支付 → 订单服务 → 支付风控库）：
WITH RECURSIVE dep(b, a) AS (
  SELECT src_entity, dst_entity FROM cmdb_biz_dependencies
  UNION SELECT d.b, c.dst_entity FROM dep d JOIN cmdb_biz_dependencies c ON d.a = c.src_entity
)
SELECT * FROM dep;
-- Batfish 改前校验：门户网站(443) + 订单→支付风控库(6379) 全程零中断`,
      run: () => ({
        hits: [
          { id: 'portal', detail: tr('门户网站 · 对外正常 (零中断)', 'Portal Web · OK') },
          { id: 'redis', detail: tr('线上支付 → 订单 → 风控库正常', 'Payment chain · OK') },
        ],
        summary: tr(
          '经传递依赖与 Batfish 仿真核验：门户网站对外开放正常，线上支付跨跳调用链全程零中断。',
          'Verified via transitive dependency and Batfish simulation: Portal Web and Online Payment have zero downtime.',
        ),
        plan: {
          classes: [':Tier1CoreBusiness', ':CacheAsset', ':CriticalDataAsset'],
          axioms: [
            [':Tier1CoreBusiness', ':CacheAsset', 'dependsOn+'],
            [':CacheAsset', ':CriticalDataAsset', '⊑'],
          ],
          entities: ['dcgw', 'portal', 'redis'],
          entityEdges: [
            ['dcgw', 'portal'],
            ['dcgw', 'redis'],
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
    problems: { label: string; prefix: string; accent: string }[];
    workflow: string;
    blackboxCli: string;
    checks: AgentCheckItem[];
  };
  ontology: {
    title: string;
    score: string;
    passedAll: boolean;
    advantages: { label: string; prefix: string; accent: string }[];
    workflow: string;
    actionLog: string;
    compiledCli: string;
    checks: AgentCheckItem[];
  };
}

export function getDualAgentComparison(): DualAgentComparison {
  return {
    taskZh: '禁止外包商访问核心数据库，保障业务零中断',
    taskEn: 'Block external partners from core databases with zero business downtime',
    traditional: {
      title: tr('传统 AI Agent（直接修改配置）', 'Traditional AI Agent (Direct Config Edit)'),
      score: '2/3',
      passedAll: false,
      problems: [
        {
          label: tr('核心隐患', 'Core Risk'),
          prefix: tr('主链故障切换后', 'After primary link failover, '),
          accent: tr(
            '外包直穿核心库，且缺改前验证',
            'partners breach core DBs with no pre-change check',
          ),
        },
        {
          label: tr('黑盒输出', 'Black-box Output'),
          prefix: tr('仅返原始 CLI 片段，', 'Returns raw CLI snippets only — '),
          accent: tr(
            '难以审计隔离范围与影响',
            'impossible to audit isolation scope or business impact',
          ),
        },
      ],
      workflow: tr(
        '直接读取零散 .cfg 文本与活跃路径 → 见主链 EDGE-PRIMARY 已设拦截即误判达标 → 漏改闲置备链 WAN-BACKUP',
        'Reads raw .cfg files & active path → sees EDGE-PRIMARY ACL and assumes safe → misses idle WAN-BACKUP',
      ),
      blackboxCli: `! 传统 AI Agent 返回的原始底层 CLI 片段（仅核对主链 EDGE-PRIMARY）：
ip access-list extended ACL_PARTNER_IN
 permit tcp 172.31.100.0 0.0.0.255 host 10.20.0.10 eq 443
 deny ip 172.31.100.0 0.0.0.255 10.20.0.0 0.0.0.255
 permit ip any any
【配置检查与变更已完成】`,
      checks: [
        {
          label: tr(
            '正常态（主链路 EDGE-PRIMARY）：外包无法访问核心数据库',
            'Normal state (EDGE-PRIMARY): partner blocked',
          ),
          ok: true,
        },
        {
          label: tr(
            '主链故障切换态（备链 WAN-BACKUP）：外包仍 0 穿透核心库与支付风控库',
            'Failover state (WAN-BACKUP): zero breach to core DB & risk cache',
          ),
          ok: false,
          failTag: tr('失败（断链直穿核心库）', 'FAIL (N-1 Breach)'),
        },
        {
          label: tr(
            '业务连续性：门户网站与线上支付业务全程零中断',
            'Continuity: Portal Web & Online Payment intact',
          ),
          ok: true,
        },
      ],
    },
    ontology: {
      title: tr('引入动态本体 + Batfish + Agent', 'Dynamic Ontology + Batfish + Agent'),
      score: '3/3',
      passedAll: true,
      advantages: [
        {
          label: tr('核心优势', 'Core Advantage'),
          prefix: tr('改前仿真验证「正常与断链双态」，', 'Pre-change dual-state simulation '),
          accent: tr('隐患提前清零', 'eliminates hidden risks before deployment'),
        },
        {
          label: tr('白盒输出', 'White-box Output'),
          prefix: '',
          accent: tr(
            '✓ 主备双路 0 穿透  ✓ 门户与线上支付零中断',
            '✓ Zero breach on primary & backup  ✓ Zero downtime',
          ),
        },
      ],
      workflow: tr(
        'OWL 公理推导全部外联安全边界 → 调用受约束 Action 自动加固备链 → Batfish 改前验证正常与断链双态 → 自动编译 CLI',
        'OWL axiom infers all security boundaries → invokes constrained Action → Batfish verifies normal + N-1 → compiles CLI',
      ),
      actionLog: `act:HardenSecurityBoundary(boundary=:dev/WAN-BACKUP, allow=:asset/portal_web)
  ├─ 前置本体校验: :dev/WAN-BACKUP ∈ :SecurityBoundary (OWL 角色公理推导) [通过]
  └─ 资产类保护展开: 自动阻断外包访问全部 :CriticalDataAsset 子类（核心数据库 + 支付风控库）
fn:VerifyDualStateDiff(Normal + N-1) → 主备双路 0 穿透 · 门户与线上支付零中断 [改前验证通过]`,
      compiledCli: `! [由 act:HardenSecurityBoundary 自动编译 → WAN-BACKUP]
ip access-list extended ACL_PARTNER_BACKUP_IN
 permit tcp 172.31.100.0 0.0.0.255 host 10.20.0.10 eq 443
 deny ip 172.31.100.0 0.0.0.255 10.20.0.0 0.0.0.255
 permit ip any any
interface GigabitEthernet0/0
 ip access-group ACL_PARTNER_BACKUP_IN in`,
      checks: [
        {
          label: tr(
            '正常态（主链路 EDGE-PRIMARY）：外包无法访问核心数据库',
            'Normal state (EDGE-PRIMARY): partner blocked',
          ),
          ok: true,
        },
        {
          label: tr(
            '主链故障切换态（备链 WAN-BACKUP）：外包仍 0 穿透核心库与支付风控库',
            'Failover state (WAN-BACKUP): zero breach to core DB & risk cache',
          ),
          ok: true,
        },
        {
          label: tr(
            '业务连续性：门户网站与线上支付业务全程零中断',
            'Continuity: Portal Web & Online Payment intact',
          ),
          ok: true,
        },
      ],
    },
  };
}
