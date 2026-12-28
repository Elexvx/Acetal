"use client";

/** 组合资源列表与搜索表单，按已提交筛选同步控件而保留搜索草稿。
 * Compose resource listings and search forms, synchronizing committed filters while preserving search drafts. */

import { ProTable, type ProColumns, type ProFormInstance } from "@ant-design/pro-components";
import type { TableProps } from "antd";
import { Children, useRef } from "react";
import { useEffect } from "react";
import dayjs from "dayjs";
import { ApiError } from "../api/client";
import { TABLE_PAGE_SIZE_OPTIONS, type ListRequest, type PageResult } from "../api/pagination";
import { usePreferences } from "../providers";
import { FeedbackBubble } from "./feedback-bubble";
import { tableActionColumn } from "./table-actions";
import { resourceSearchSnapshot } from "./resource-search-sync";
import { useQueryFilterSpan } from "./use-query-filter-span";

export type { ListRequest, PageResult } from "../api/pagination";
export type { ProColumns } from "@ant-design/pro-components";
export type ResourceSearch = Pick<ListRequest, "filters" | "filterModes">;

function fieldValue(value: unknown): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && "toISOString" in value && typeof value.toISOString === "function") return value.toISOString();
  return undefined;
}

function readColumnSearch<T>(columns: ProColumns<T>[], values: Record<string, unknown>): ResourceSearch {
  const filters: Record<string, string> = {};
  const filterModes: NonNullable<ListRequest["filterModes"]> = {};
  for (const column of columns) {
    const name = typeof column.dataIndex === "string" ? column.dataIndex : undefined;
    if (!column.search || !name || !(name in values)) continue;
    const raw = values[name];
    if (raw === null || raw === undefined || raw === "") continue;
    const valueType = String(column.valueType ?? "text");
    const mode = valueType.toLowerCase().includes("range") ? "range"
      : valueType === "text" && !column.valueEnum ? "contains" : "exact";
    filterModes[name] = mode;
    if (Array.isArray(raw) && mode === "range") {
      const start = fieldValue(raw[0]);
      const end = fieldValue(raw[1]);
      if (start) filters[`${name}.from`] = start;
      if (end) filters[`${name}.to`] = end;
      continue;
    }
    if (mode === "range" && typeof raw === "object") {
      const range = raw as { from?: unknown; to?: unknown; start?: unknown; end?: unknown };
      const start = fieldValue(range.from ?? range.start);
      const end = fieldValue(range.to ?? range.end);
      if (start) filters[`${name}.from`] = start;
      if (end) filters[`${name}.to`] = end;
      continue;
    }
    const value = fieldValue(raw);
    if (value !== undefined) filters[name] = value;
  }
  return { filters, filterModes };
}

function requestSearchValues<T>(columns: ProColumns<T>[], request: ListRequest): Record<string, unknown> {
  const values: Record<string, unknown> = Object.create(null);
  for (const column of columns) {
    const name = typeof column.dataIndex === "string" ? column.dataIndex : undefined;
    if (!column.search || !name) continue;
    const valueType = String(column.valueType ?? "text");
    if (valueType.toLowerCase().includes("range")) {
      const from = request.filters?.[`${name}.from`];
      const to = request.filters?.[`${name}.to`];
      const parse = (value: string | undefined) => {
        if (value === undefined) return null;
        if (valueType.toLowerCase().includes("date") || valueType.toLowerCase().includes("time")) return dayjs(value);
        return value;
      };
      if (from !== undefined || to !== undefined) values[name] = [parse(from), parse(to)];
    } else if (request.filters?.[name] !== undefined) {
      values[name] = request.filters[name];
    } else {
      values[name] = null;
    }
  }
  return values;
}

const MIN_AUTO_COLUMN_PX = 108;
const MAX_AUTO_COLUMN_PX = 360;
const ISO_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

function estimateTextWidthPx(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x7f ? 14 : 8;
  }
  return width + 32;
}

function readCellValue(record: unknown, dataIndex: ProColumns<unknown>["dataIndex"]): unknown {
  if (!record || typeof record !== "object" || dataIndex === undefined) return undefined;
  const path = Array.isArray(dataIndex) ? dataIndex : [dataIndex];
  let current: unknown = record;
  for (const key of path) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[String(key)];
  }
  return current;
}

function resolveCellText<T>(column: ProColumns<T>, record: T): string | undefined {
  const raw = readCellValue(record, column.dataIndex);
  if (raw === null || raw === undefined || raw === "") return undefined;
  const rawStr = typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean" ? String(raw) : undefined;
  if (!rawStr) return undefined;
  if (column.valueEnum && typeof column.valueEnum === "object" && !(column.valueEnum instanceof Map)) {
    const entry = (column.valueEnum as Record<string, unknown>)[rawStr];
    if (typeof entry === "string") return entry;
    if (entry && typeof entry === "object" && "text" in entry && typeof entry.text === "string") return entry.text;
  }
  return rawStr;
}

function estimateColumnContentWidth<T>(column: ProColumns<T>, items: readonly T[]): number {
  const headerPx = typeof column.title === "string" ? estimateTextWidthPx(column.title) : MIN_AUTO_COLUMN_PX;
  let contentPx = headerPx;
  const sampleSize = Math.min(items.length, 50);
  for (let i = 0; i < sampleSize; i++) {
    const text = resolveCellText(column, items[i]);
    if (!text) continue;
    const cellPx = ISO_DATETIME_PATTERN.test(text) ? 184 : estimateTextWidthPx(text);
    if (cellPx > contentPx) contentPx = cellPx;
  }
  return Math.max(MIN_AUTO_COLUMN_PX, Math.min(MAX_AUTO_COLUMN_PX, contentPx));
}

export function ResourceTable<T extends { id: string }>({ result, loading, error, request, onChange, onRetry, columns, actions, onSearch, searchInitialValues, rowSelection, expandable, searchable = true, embedded = false, scroll = { x: "max-content" } }: {
  searchable?: boolean; rowSelection?: TableProps<T>["rowSelection"]; actions?: React.ReactNode;
  expandable?: TableProps<T>["expandable"];
  embedded?: boolean; scroll?: TableProps<T>["scroll"];
  onSearch?: (search: ResourceSearch) => void;
  searchInitialValues?: Record<string, unknown>;
  result?: PageResult<T>; loading: boolean; error: Error | null; request: ListRequest;
  onChange: (request: ListRequest) => void; onRetry: () => void; columns: ProColumns<T>[];
}) {
  const { t } = usePreferences();
  const tableRef = useRef<HTMLDivElement>(null);
  const searchFormRef = useRef<ProFormInstance | undefined>(undefined);
  const requestSearch = requestSearchValues(columns, request);
  const searchSnapshot = resourceSearchSnapshot(requestSearch, searchInitialValues);
  const committedSearchValues = useRef(searchSnapshot.values);
  // 只使用已提交渲染的真实值；JSON 签名不得替换日期实例或重置未提交搜索草稿。
  // Use values from committed renders; the JSON signature must not replace date instances or reset unsubmitted search drafts.
  useEffect(() => { committedSearchValues.current = searchSnapshot.values; });
  const appliedSearchKey = useRef<string | null>(null);
  useEffect(() => {
    if (appliedSearchKey.current === searchSnapshot.key) return;
    searchFormRef.current?.setFieldsValue(committedSearchValues.current);
    appliedSearchKey.current = searchSnapshot.key;
  }, [searchSnapshot.key]);
  const searchSpan = useQueryFilterSpan(tableRef);
  // 仅页面显式选择的字段成为搜索控件；动作列共享固定键和右侧布局。
  // Search only fields deliberately selected by each page; data columns alone
  // do not automatically become query controls.
  // Use a stable actions key across pages; option columns follow the same right-edge policy.
  const rows = result?.items ?? [];
  const isActionColumn = (column: ProColumns<T>) => column.key === "actions" || column.valueType === "option";
  const hasActionColumn = columns.some(column => !column.hideInTable && isActionColumn(column));
  const fixedColumnPx = columns.reduce((sum, column) => (
    !column.hideInTable && !isActionColumn(column) && typeof column.width === "number"
      ? sum + column.width
      : sum
  ), 0);
  const reservedChromePx = fixedColumnPx
    + (hasActionColumn ? 132 : 0)
    + (rowSelection ? 48 : 0)
    + (expandable ? 48 : 0);
  const flexibleWeights = columns.map(column =>
    !column.hideInTable && !isActionColumn(column) && column.width === undefined
      ? estimateColumnContentWidth(column, rows)
      : 0,
  );
  const totalFlexibleWeight = flexibleWeights.reduce((sum, weight) => sum + weight, 0);
  const totalTableWeight = totalFlexibleWeight + reservedChromePx;
  const tableColumns = columns.map((column, index) => {
    if (isActionColumn(column)) {
      return {
        ...column,
        ...tableActionColumn,
        className: [column.className, tableActionColumn.className].filter(Boolean).join(" "),
        search: column.search ?? false,
      };
    }
    const weight = flexibleWeights[index];
    const autoWidth = weight > 0 && totalTableWeight > 0
      ? `${((weight / totalTableWeight) * 100).toFixed(4)}%`
      : undefined;
    const shouldAutoEllipsis = !column.hideInTable
      && column.ellipsis === undefined
      && !(typeof column.className === "string" && column.className.includes("navigation-label-cell"));
    const originalOnCell = column.onCell;
    const maxCellPx = typeof column.width === "number" ? column.width : MAX_AUTO_COLUMN_PX;
    return {
      ...column,
      ...(autoWidth ? { width: autoWidth } : {}),
      ...(shouldAutoEllipsis ? {
        className: [column.className, "resource-table-cell-ellipsis"].filter(Boolean).join(" "),
        onCell: (record: T, rowIndex?: number) => {
          const base = originalOnCell ? originalOnCell(record, rowIndex) : undefined;
          const cellText = resolveCellText(column, record);
          return {
            ...base,
            title: base?.title ?? cellText,
            style: { maxWidth: maxCellPx, ...base?.style },
          };
        },
      } : {}),
      search: column.search ?? false,
    };
  });
  const submitSearch = (values: Record<string, unknown>) => {
    const search = readColumnSearch(columns, values);
    if (onSearch) onSearch(search);
    else onChange({ ...request, page: 1, search: "", ...search });
  };
  const resetSearch = () => {
    const search: ResourceSearch = { filters: {}, filterModes: {} };
    if (onSearch) onSearch(search);
    else onChange({ ...request, page: 1, search: "", ...search });
    const clearedValues = Object.fromEntries(columns.flatMap(column =>
      column.search && typeof column.dataIndex === "string" ? [[column.dataIndex, null]] : [],
    ));
    searchFormRef.current?.setFieldsValue(clearedValues);
  };
  return <div className={embedded ? "resource-table resource-table--embedded" : "resource-table"} ref={tableRef} data-search-span={searchSpan}>
    <FeedbackBubble content={error ? t(error instanceof ApiError && error.status === 403 ? "forbidden" : "unavailable") : undefined}/>
    <ProTable<T>
      className="resource-data"
      formRef={searchFormRef}
      rowSelection={rowSelection}
      tableAlertRender={false}
      expandable={expandable}
      rowKey="id"
      loading={loading}
      dataSource={result?.items ?? []}
      search={searchable ? { className: "resource-search", defaultCollapsed: true, span: searchSpan, labelWidth: "auto" } : false}
      form={{ initialValues: { ...requestSearch, ...searchInitialValues } }}
      onSubmit={submitSearch}
      onReset={resetSearch}
      columns={tableColumns}
      cardBordered={!embedded}
      cardProps={embedded ? { styles: { body: { padding: 0 } } } : undefined}
      defaultSize="middle"
      options={{ reload: onRetry, density: true, setting: true }}
      toolBarRender={() => Children.toArray(actions)}
      scroll={scroll}
      pagination={{ current: request.page, pageSize: request.pageSize, total: result?.total ?? 0,
        showSizeChanger: true, pageSizeOptions: [...TABLE_PAGE_SIZE_OPTIONS],
        showTotal: total => t("totalRecords", { count: total }),
        onChange: (page, pageSize) => onChange({ ...request, page: pageSize === request.pageSize ? page : 1, pageSize }) }} />
  </div>;
}
