# watcher 按 include 裁剪监听树（设计记录，已实现）

> 对应提交 `ec09009`（feat(watch): cover only what the include patterns reach）。
> 解决的问题：job 用大根 + include 收窄范围时，watcher 仍给整侧每个文件夹上 watch。

## 1. 问题

手机的 job 两侧是 `/storage/emulated/0` ↔ Nextcloud 大目录，include 只取
`DCIM/**` 等少数子树。改动前 watcher 从同步根 walk 整棵树，只按 exclude 裁剪：

- 给 800+ 个文件夹逐个上 watch，手机上起一次 watcher 要好几秒；
- Android/data、obb 权限不够，每次 reload 打两条 "could not watch" 噪音；
- 而 include 之外的目录**根本不会同步**——它们的 watch 全是白上的。

## 2. 中间方案与为什么删掉

先做过一版显式的 `watchRoots` 配置（job 里手写要监听的根列表），能跑，但：

- 它和 include 表达的是同一件事——include 已经说了"只要哪些"；
- 手机 App 没有这个字段的编辑入口，等于一条写不出来的路。

后来**整个删掉**（revert），净效果为零，只保留 include 这一条路。教训：
两条路做同一件事时，删掉写不出来、又没人用的那条。

## 3. 现行机制

### 判定：filter.Set.ExcludesTree

目录级的裁剪判定复用 filter 里已有的 `ExcludesTree(dir)`，它叠加两层：

1. exclude 树遮蔽（`HidesFolder` 一族：模式指向的目录及其子树整体排除）；
2. **include 收窄**（`Narrows() && !mayReach(dir)`）：include 非空且没有任何
   include 模式可能命中该目录下的文件 ⇒ 目录整个跳过。

`mayReach` 的关键语义：

- 模式**没有斜杠**（如 `*.jpg`，匹配任意层）⇒ 恒可能命中 ⇒ **不裁任何目录**；
  这是有意的：名字模式的覆盖面没法静态判断，宁可多 watch。
- 模式**有斜杠**（如 `DCIM/**`、`/Pictures/Screenshots/**`）⇒ 按段级前缀匹配：
  目录的段序列与某条模式的头部段吻合 ⇒ 可能命中。

### 执行：watcher 的 addTree

`internal/watch` 的 `addTree` walk 同步根：

- 根本身**恒上 watch**（它是事件的人口）；
- walk 到的每个目录先问 `ExcludesTree(rel)`，命中 ⇒ `SkipDir`，不再下钻、
  不上 watch；
- 文件照旧按各自规则挂 watch，行为不变。

### 可观察性：日志按路径报

watcher 启动行不再报"几个文件夹"，而是**按路径列出** roots 和每一个被监听的
文件夹（两级：`watching /storage/emulated/0 (1 root(s), 21 folder(s): ...)`），
让人能拿文件管理器逐条对账——这行日志是当初发现"监听了整个 sdcard"的入口，
也是验证裁剪的验收手段。

### 与扫描的分工

include 外的目录没有 watch，那里面的变化靠每轮 run 的**扫描兜底**——扫描
（`engine.go:188` 传入的 Exclude 集合同样带 include 收窄）走到不可达目录直接跳过。
两层用**同一个判定函数**（`ExcludesTree`），所以"watch 不到的"与"扫不到的"
恒一致，不会出现 watcher 盯着但扫描不要、或扫描要但 watcher 没盯的组合。

## 4. 语义取舍

| 决策 | 理由 |
|---|---|
| 文件名模式（无斜杠）不裁 | 覆盖面静态不可知，多 watch 是安全的方向 |
| 根恒 watch | 侧本身的存在性/可达性要靠它感知（侧消失/失而复得） |
| include 外不上 watch | 事件对这些目录无意义；变化由每轮扫描兜底 |
| 权限拒绝仍逐条报错 | `Android/data` 等"裁不掉的读不了目录"继续可见，静音会掩盖真实问题 |

## 5. 测试与验证

- `TestAJobForSomeFilesWatchesEveryFolder`：名字模式（`*.jpg`）不裁——锁语义；
- include 锚定子树的用例：锚外目录不产生 watch、锚内照旧；
- 手机实测：815 folder(s) → 21 folder(s)，Android/data 噪音消失，
  watching 行可直接对照文件管理器。

## 6. 遗留与关联

- watcher 的**catch-up 列表**同样按裁剪后的树走，大侧的 catch-up 成本一并下降；
- 本机制与"目录 etag 增量扫描"（[incremental-scan.md](incremental-scan.md)）互补：
  watcher 解决"何时跑"，etag 增量解决"跑时列多少"。两者将来共用
  `ExcludesTree` 的同一份判定，无需另立配置。
