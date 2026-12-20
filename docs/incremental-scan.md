# 目录 etag 增量扫描（已实现）

> 目标：万级文件的稳态 run 不再每轮全量列表。思路与 Nextcloud 桌面客户端一致——
> 每个文件夹的 etag 没变，整棵子树就不可能变，直接跳过。
>
> 前置结论：run 的扫描已经按 include 裁剪（`engine.go:188` 的 Exclude 集合带 include
> 收窄），本设计只优化"被 include 覆盖的那棵树"。 Pictures 平铺万文件的场景，
> 收益是"一个万条目的 PROPFIND"变成"一次 etag 比对"。

## 1. 现状与不变式

- 每轮 run：`readSide` → `scan.List` 全树 walk（webdav 无 ListR ⇒ 每目录一次 PROPFIND），
  产出**完整文件级 Listing**；plan 与 apply 只消费这个 Listing。
- `state.DB` 只存文件行（`state.Entry`），没有目录级记录。
- watch 只决定触发时机与 catch-up，不参与 run 的 listing。
- 不变式：**本轮 Listing 必须仍然是一棵完整的树**（缺一条就是误删）。增量扫描只改变
  "条目从哪来"，不改变"条目齐不齐"。

## 2. 增量原理

WebDAV 的 collection（目录）带 `getetag`。Nextcloud 的目录 etag 是**级联的**：
子树里任何文件的增删改、目录的移动改名，都会把 etag 一路上滚到祖先。

### ID 语义与适用范围（根基假设）

`fs.Directory.ID()` 在 rclone 里是**可选插槽、无语义承诺**（`fs/types.go:144`：
"internal ID of this directory if known, or '' otherwise"）：local 恒返回 `""`
（`backend/local/local.go:2276`），Google Drive 返回稳定的对象 ID
（`backend/drive/drive.go:4658`），webdav 原生不填。我们的补丁把 Nextcloud 的
`getetag` 塞进这个插槽——**"ID 随内容变化"不是 rclone 的约定，是 Nextcloud 特有的行为**。

⇒ 本设计**只对 Nextcloud 生效**。对其他后端不是"不优化"而是**静默漏文件**：
ID 恒空或恒定 ⇒ 所有目录都判为"未变" ⇒ 整棵树跳过，新增文件永远看不到。

⇒ 从根开始每层做一次 Depth:1 PROPFIND（这步省不掉），对每个子目录：

- etag 与上轮记录**相同** ⇒ 不递归、不发它的 PROPFIND，子树条目**用上一轮的行回填**；
- etag 变了或没有记录 ⇒ 正常递归；
- 删除语义自动成立：上轮有、这轮没有 = 删除；子树 etag 未变 ⇒ 子树内无删除，
  回填的行不会被当成"消失"。

任何不确定（etag 缺失、行缺失、后端不级联）都退回全量——宁可多列，不可漏列。

**外部变化与规则变化是两回事，这是本节最大的陷阱**：etag 只反映服务器上的数据
变化，规则变化（把子目录从 exclude 移除、include 加宽）不改变任何 etag。若仅靠
父目录 etag 未变就跳过整棵子树，一个排除期间没人动过的子目录在解禁后**永远扫不到**
——它的文件本该重新同步。desktop 对此有专门机制：`schedulePathForRemoteDiscovery`
（`syncjournaldb.cpp:2529`）把路径及所有祖先的 etag 改成 `_invalid_` 强制下轮重查，
但触发点是特定数据事件（重命名/加密变化等），**规则重载并不触发它**。desktop
自己也做目录 etag 跳过（`discovery.cpp:1382`：目录 etag 与 DB 相同 ⇒ 子目录
`recurseQueryServer = ParentNotChanged`，不再 PROPFIND、条目从 DB 读），所以它
在"规则解禁 + 父 etag 未变"这个组合上同样没有专门的失效——它靠本地侧每轮完整
发现（`_shouldDiscoverLocaly` 与 etag 无关）兜住一部分场景，纯服务端新增仍有盲区。
⇒ 我们要走得比 desktop 更严密：规则变化时显式作废，不能只靠 etag。

⇒ 规则变化时**按目录精确失效**，不整表清空：`folder_id` 每行加 `rules_sig` 列，存
"当时对这棵子树生效的 include/exclude 规则集合"的签名。扫描目录 D 时：

- 算 `want = 规则集里所有"可能触及 D 子树"的规则的签名`；
- 行里 `rules_sig == want` 且 etag 未变 ⇒ 跳过；任一不符 ⇒ 强制递归。

"可能触及"用 `filter.mayReach(pattern, dir)`（`filter.go:243`，已被 `ExcludesTree` 用于
include）：无斜杠的名字模式恒触及（任意深度都可能出现该名字），锚定模式按路径前缀
判定，`**`/`*` 视为通配。`rules_sig` 存的是**两字段 JSON 明文**，不是 hash：

```json
{"include":["/DCIM/**","*.jpg"],"exclude":["*.tmp"]}
```

`include`/`exclude` 各自按 `mayReach` 过滤后**排序**再序列化；Go 里用固定字段顺序的
struct 交给 `encoding/json`，输出确定，比对时直接比字符串相等，不必反序列化。明文
零碰撞，出错时还能直接看出新旧规则差在哪。

**include 必须进签名**。反例：上一轮 include `*.jpg`（只同步了 `a.jpg`），这一轮改成
`*.png`，服务器数据没动 ⇒ etag 未变。若签名不含 include ⇒ 跳过 `/DCIM`、种子只有
`a.jpg`；回填时过新 Excluded 会剔掉 `a.jpg`，但 `b.png` 从未扫过、不在种子里 ⇒
永远进不了同步。`Excluded` 只能删不能增，新规则才匹配的文件必须靠递归扫描发现。

**不需要 `none` 标记**（早期设计曾用哨兵 token）：`j.IncludesNothing()=true`（配了
includeSets 但共享列表展开后为空，`sharedlists_test.go:14` 钉住这个语义）会设 `s.none`，
使 `ExcludesTree` 对任何目录恒 true ⇒ 没有目录被记录 etag ⇒ `folder_id` 表里没有行
⇒ 签名无从比对。两个方向的切换靠整表替换自动正确：normal→none 时本轮见到的目录集合
为空、旧行清空；none→normal 时上轮表空、全量扫描。

**为什么祖先的签名能覆盖后代**：一条能匹配 D 某个后代的规则，其模式要么是无斜杠
名字（对 D 也恒触及），要么以 D 的路径为前缀（对 D 也触及）——所以"影响后代的规则
必影响 D"。D 的签名不变 ⇒ 后代不可能受规则变化影响，跳过安全；签名变 ⇒ D 被重扫，
逐层再比后代自己的签名。这正好解掉解禁场景：`Pictures/private/**` 移除后 `Pictures`
的签名变了 ⇒ 重扫 ⇒ 递归进 `private` ⇒ 解禁的文件被发现。

## 3. 关键联动：settle 必须同步豁免

只做 listing 省的一半会被吃回去：回填的"未变文件"会全部进 `plan.Agreed`，
`settleAgreed` 会对它们按目录重列（`84a73be` 的快速路径）——请求又花回去了，
而且 `AgreedAt` 被无谓刷新。

⇒ `scan.Entry` 加 `Seeded bool`，一路传到 `plan.Action`（alike 时保留）；
`settleAgreed` 对 Seeded 对**跳过 settle**：它的行本来就是最新写入的，
facts 又与扫描一致，直接计 passed。AgreedAt 不刷新，行的年龄语义不变。

## 4. 各模块改动

| 模块 | 改动 | 规模 |
|---|---|---|
| `internal/state` | **新加 `folder_id` 表**（schema 加一段 `CREATE TABLE IF NOT EXISTS folder_id (path TEXT PRIMARY KEY, left_id TEXT NOT NULL, right_id TEXT NOT NULL, rules_sig TEXT NOT NULL)`）：一行一个目录的左右 folder id 与规则签名。run 开始一次全表读成 `map[path]{id,sig}`；成功后在一个事务里 `DELETE FROM folder_id` + 批量 INSERT 整表替换（与"整写"语义相同，天然无残留）。**不 bump `version`**：加一张独立表不会被旧 build 误读，而 version 只是个裸整数（`PRAGMA user_version`），上游若也发 v2 但 layout 不同会静默错乱——把 2 留给真正改了既有表语义的那天。规则集合（两字段 JSON 明文）按目录存、随 etag 一起更新（§2），无 `meta` 表依赖。**不碰 `dirs` 表**（agreed 空目录的专属语义）与 `entries` 表（尺寸/维度都不合：etag 是目录属性，塞进文件行会重复 N 份且空目录无处放）。回退 = 清空 `folder_id` 表 | 小 |
| `internal/scan` | `Listing` 的目录条目带 etag；`Options` 加 `Incremental{PrevEtats, Seeds}`；walk 命中未变子树 → `SkipDir` + 用 Seeds 回填该子树的 `Entry`（`obj=nil`、`hashed=true`、`hashsum=行hash`、`Seeded=true`）；目录 etag 收进 Listing | 中 |
| `internal/plan` | `Seeded` 从 Entry 传到 Action（agreed/copy/delete 各分支照抄字段） | 小 |
| `internal/apply` | `settleAgreed` 对 Seeded 对跳过 settle；其余不动 | 小 |
| `internal/engine`/`daemon` | 装配：run 开始把上轮 etag 与文件行喂给 scan；run **成功结束后**把本轮目录 etag 与新行一起写库（失败的 run 不写，下轮自动全量核对） | 中 |
| 配置 | 无开关，逐侧自动生效：某侧是 `vendor=nextcloud` 的 WebDAV 才对该侧启用增量，其余后端（含手机本机存储、ownCloud、Drive）一律全量。rclone 没有独立 nextcloud 类型——Nextcloud/ownCloud/Drive 之外的 WebDAV 都共用 `webdav` 后端，靠 `vendor` 区分；fork 在 webdav Fs 上导出 `IsNextcloud()`，engine 用类型断言判断，只认 `vendor=nextcloud`（ownCloud 等虽同为 webdav 但 etag 级联未核，不信任）。两道硬守卫：① ID 为空 ⇒ 一律不跳过（挡住 local 的 `""`）；② 非 Nextcloud ⇒ 强制全量（挡住 Drive 的稳定 ID 和其他 WebDAV 静默漏文件）。因此"手机本机存储 ↔ Nextcloud"这类 job 自动只对 Nextcloud 侧省 PROPFIND，本机侧每轮全扫——这正是要的场景 | 小 |

合计估 600–900 行（含测试）。

## 5. 已核实的事实（2026-12-19，fork v1.76.1 源码）

1. **rclone webdav 不暴露目录 etag，且根本不请求**：PROPFIND 请求体
   （`backend/webdav/webdav.go:838-858` 的 `owncloudProps`/`standardProps`）没有
   `<d:getetag />`；`api.Prop`（`backend/webdav/api/types.go:71`）无 Etag 字段；
   目录构造处 `fs.NewDir(remote, modTime)`，`SetID` 是注释掉的死代码。全 backend
   搜 "etag" 为 0 处。**需要在 fork 里打补丁**（约 10 行）：
   `Prop` 加 `Etag` 字段（`xml:"DAV: prop>getetag,omitempty"`）、两个 PROPFIND
   模板加一行 `<d:getetag />`、目录构造 `.SetID(info.Etag)`；bump fork 版本。
   Nextcloud 对 collection 必答 getetag（RFC4918 标准属性）。
2. **Nextcloud 级联 etag 的机制与边界**（本地 NC 35.0.2 源码
   `lib/private/Files/Cache/Propagator.php`）：`getParents()`（`:157-166`）把路径逐级拆成
   从根到直接父目录的完整链，`propagateChange()`（`:43`）对链上**所有**目录执行同一个
   UPDATE，etag 全设成一个新 `uniqid()`（`:79`、`:89`）。写入/移动/删除 ✓ 会滚祖先。
   两个例外：`:88` 的 `IReliableEtagStorage`（存储自管 etag，NC 不滚祖先；本地存储属此类，
   但我们的 remote 是 WebDAV，走普通路径）；`:44-49` 的 `$ignore` 路径（改动不传播）。
   **单向判断**：一次传播给所有祖先的是同一个 etag，故"同一目录前后 etag 不同 ⇒ 子树
   变过"成立，反过来"两个目录 etag 相同 ⇒ 同一目录"不成立。
## 6. 正确性陷阱清单

- **回填条目没有 `obj`**：apply 侧本来就按路径现取对象（`asScanned` 用
  `f.NewObject`）；cheap hash 直接用行里存的 hash（`Entry.hashsum`+`hashed=true`，
  不再触发读文件）。需逐一核对 plan/apply 对 `obj` 的引用点。
- **行被手工清过**（用户删状态库）：Seeds 缺失 ⇒ 该子树不跳过，自动重建。
- **规则变化**（用户改 include/exclude）：每个目录用自己的 `rules_sig` 判定——签名
  变 ⇒ 该子树强制递归重扫（§2），不受 etag 跳过影响。种子行若与新规则不符，回填时
  再过一遍 `Set.Excluded` 丢弃，双保险。
- **重命名目录**：父层 etag 变 ⇒ 下钻，旧路径自然消失，新路径作为新目录递归 ✓。
- **存储量**：一行一个目录，万文件场景典型几百~几千行；目录 etag 几十字节，整表几百 KB 以内。每轮成功后事务内整表替换，本地毫秒级，比省下的万条目 PROPFIND 小三个数量级。表结构天然支持单条查改，没有单行大 value 或分片问题。
- **folder id 表的合并红线（防残留）**：新表内容 = 本轮直接见到的目录 ∪ 被跳过子树**整段继承**的上轮 etag，**绝不做"上轮 ∪ 本轮"的简单并集**。删除必然滚父层 etag ⇒ 父层被下钻 ⇒ 被删目录不在本轮子项里，也不在任何被跳过子树里，两头都进不了新表；整表替换后自然消失。图省事的并集写法会让删掉的文件夹在表里永生。
- **"整段继承"必须含所有后代层级，不只是被跳过的那一层**：`noteFolders` 跳过子树时若只写本层一行，稳态轮（全部顶层被跳过）就会把深层目录的 etag 行从表里挤掉。下一轮移动文件滚了源/目标目录及其祖先的 etag ⇒ 顶层被下钻 ⇒ 深层目录无记录（`!known`）⇒ 整棵子树全量 PROPFIND，这正是"移动一个文件却全量扫描"的根因。修法：跳过子树时把 `PrevEtags` 里以该目录为前缀的后代行一并结转。父 etag 未变 ⇒ 子树内无文件进出 ⇒ 结转的行仍有效，且这不是"并集"——被删目录的父层必被下钻、不在任何被跳过子树里，结转不到它，仍会自然消失。回归测试见 `TestSteadyRunKeepsDescendantEtags` 与 `TestDeepMoveListsOnlyTheChangedChain`（三层树）。
- **误报**（etag 变了内容没变）：只是多列一次，无正确性问题。
- **时钟与窗口**：回填行不做时间比较（etag 已担保），窗口逻辑不参与种子判定。

## 7. 落地顺序（两步，每步独立可回退）

1. **平铺场景先行**：只对"目录 etag 未变 ⇒ 整目录跳过"生效，回填仅覆盖
   无子目录的目录（Pictures 万文件平铺即此场景，收益最大、Seeds 最简单）。
   每目录 `rules_sig` 从一开始就做——它保证解禁子目录能被扫到，是正确性前提而非优化。
2. **递归回填**：嵌套子树的种子回填 + rclone etag 通路补齐。

每步都保持"任何缺失 ⇒ 全量"的回退性质；逐侧自动生效，仅 WebDAV 侧启用，无全局开关。

## 8. 验收

- 集成测试：timeless 后端框架里加一个"返回固定 etag 的假 webdav 目录"，
  断言：子树 etag 未变的第二轮，该子树发出的请求为 0（可用测试后端的请求计数），
  plan 结果与全量扫描逐条一致。
- 规则解禁测试：第一轮用 exclude 排除某个子目录并跑通；第二轮移除该 exclude
  （etag 全程不变），断言该子目录被重新 PROPFIND、里面的文件进了 plan——
  验证 `rules_sig` 变化能让 etag 未变的目录重扫。
- 手工验收：Pictures 第二轮 run 的日志里 listing 条目数 ≈ 0 增量、耗时 ≪ 第一轮。
