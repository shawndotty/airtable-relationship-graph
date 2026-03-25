---
description: Airtable Interface Extensions 开发规则（基于 Blocks SDK interface 版本）
globs:
  - "frontend/**/*.{ts,tsx,js,jsx}"
alwaysApply: true
---

你正在开发 Airtable 的 Interface Extension（为 Airtable Interfaces 提供自定义 UI）。

**SDK 导入**

- 只允许两个 import 路径：`@airtable/blocks/interface/ui` 与 `@airtable/blocks/interface/models`
- 所有 Blocks SDK 的 hooks 与函数（例如 `initializeBlock`, `useBase`, `useRecords`, `useCustomProperties`, `useColorScheme`, `expandRecord`）必须从 `@airtable/blocks/interface/ui` 导入，禁止从 `@airtable/blocks/ui` 导入
- `FieldType` 枚举必须从 `@airtable/blocks/interface/models` 导入，禁止从 `@airtable/blocks/models` 导入
- 比较字段类型时必须使用 `FieldType`（例如 `field.config.type === FieldType.NUMBER`），禁止与字符串字面量比较
- 不要导入 Airtable Blocks UI 组件（例如 `Box`），Interface Extension 不支持

**入口与渲染**

- Interface Extension 入口文件是 `frontend/index.tsx`
- `frontend/index.tsx` 文件末尾必须以 `initializeBlock({ interface: () => <RootComponent /> });` 结束

**读取 Airtable 数据**

- 通过 `useBase` 与 `useRecords` 访问数据：`const base = useBase(); const records = useRecords(table);`
- 访问字段必须使用 `table.getFieldIfExists(string)`，并处理字段不存在（返回 `null`）的情况
- 禁止使用：`table.getField(string)`, `table.getFieldByName(string)`, `table.getFieldById(string)`（这些会抛错）
- 禁止将硬编码字段名传给 `getFieldIfExists`；必须使用自定义属性（Custom Properties）让 Interface Builder 配置字段
- 在调用 `record.getCellValue(field)` 前必须确认 `field` 存在且可见，否则会抛错
- SELECT 字段的 cell value 形如 `{id, name, color}`，渲染时使用 `name`
- 如果只是展示内容，优先使用 `record.getCellValueAsString(field)`
- `useRecords(table)` 返回的 records 可能随时变化（增删改、权限变化），不要假设它稳定不变

**编辑 Airtable 数据（权限优先）**

- 创建记录前：用 `table.hasPermissionToCreateRecords(...)` 进行权限判断
- 更新记录前：用 `table.hasPermissionToUpdateRecords(...)` 进行权限判断
- 删除记录前：用 `table.hasPermissionToDeleteRecords(...)` 进行权限判断
- 创建：`table.createRecordAsync(...)` / `table.createRecordsAsync(...)`
- 更新：`table.updateRecordAsync(...)` / `table.updateRecordsAsync(...)`
- 删除：`table.deleteRecordAsync(...)` / `table.deleteRecordsAsync(...)`
- 批量操作单次最多 50 条，并且调用有速率限制（15 次/秒）；需要分批并逐批 `await`
- 对 `MULTIPLE_RECORD_LINKS` 字段可用 `record.fetchForeignRecordsAsync(field, filterString)` 做候选项搜索

**表（Table）与多表最佳实践**

- Table ID（例如 `tblXXXXXXXXXX`）更稳定；table name 可能被重命名
- 在实现代码中避免通过硬编码 table name / table id 访问表；优先用 Table 类型的自定义属性让 Builder 选择
- 仅当确实需要通过 ID/name 兜底时，使用更安全的 `base.getTableByIdIfExists(...)` / `base.getTableByNameIfExists(...)`
- 避免使用 `base.tables[1]` 这类位置索引（除非只用于 custom properties 的默认值推断）

**自定义属性（Custom Properties）**

- 所有“扩展能否工作所必需”的配置（表、字段、开关、字符串、枚举、凭证等）必须通过 `useCustomProperties` 提供为自定义属性，禁止硬编码在源码里
- 自定义属性定义函数需要稳定引用：用 `useCallback` 包裹或定义在组件外
- Field 类型的自定义属性必须包含 `table`，并通过 `shouldFieldBeAllowed` 用 `FieldType` 过滤可选字段，提升配置体验
- 如果某些自定义属性在当前页面未配置，UI 中只展示“去属性面板配置”的指引；一旦配置齐全，不要继续展示指引
- 第三方集成所需的凭证（API key / token / username / password 等）必须用自定义属性承载，禁止写进代码或提交到仓库

**Record Detail 页面**

- 需要打开 Record Detail 时使用 `expandRecord(record)`（传完整 `Record` 对象）
- 在提供“打开详情”的交互前先调用 `table.hasPermissionToExpandRecords()` 判断权限

**外部库**

- 未明确要求时，优先选择：`recharts`（图表）、`@google/model-viewer`（3D）、`mapbox-gl`（Mapbox 地图）、`marked`（Markdown）、`@phosphor-icons/react`（图标）、`@dnd-kit/core`（拖拽）
- 如果第三方库未声明 React 19 peer dependency，安装时使用 `--legacy-peer-deps`

**样式与外观**

- 默认使用 Tailwind（无需额外 import）
- 需要支持暗色/亮色：Tailwind 使用 `dark:` 前缀；如需 JS 判断，使用 `useColorScheme()` 得到 `{colorScheme: "dark" | "light"}`
- Interface Extension 默认应铺满容器（占满宽高），必要时允许滚动
- 需要用选择项颜色时，使用 `colorUtils.getHexForColor` 将 SDK color 转为 hex
