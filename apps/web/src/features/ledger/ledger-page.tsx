"use client";

import { api, mutate } from "@/platform/api/client";
import { formatDateTime } from "@/platform/i18n/format";
import { usePreferences } from "@/platform/providers";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App,
  Button,
  Card,
  Col,
  Drawer,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useState } from "react";

type EntryType = "INCOME" | "EXPENSE";

type LedgerEntry = {
  id: string;
  title: string;
  entryType: EntryType;
  amount: number;
  createdBy: string | null;
  createdByName: string;
  ownerId: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
};

type LedgerResponse = {
  items: LedgerEntry[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    totalIncome: number;
    totalExpense: number;
    balance: number;
  };
};

type LedgerFormValues = {
  title: string;
  entryType: EntryType;
  amount: number;
};

function formatCurrency(value: number | undefined | null) {
  const num = Number(value ?? 0);
  return `¥${num.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function LedgerPage({
  canCreate,
  canUpdate,
  canDelete,
}: {
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const { locale } = usePreferences();
  const { message } = App.useApp();
  const client = useQueryClient();
  const isZh = String(locale || "").toLowerCase().startsWith("zh");

  const [searchInput, setSearchInput] = useState("");
  const [typeFilterInput, setTypeFilterInput] = useState<string>("");
  const [queryParams, setQueryParams] = useState({ search: "", entryType: "", page: 1, pageSize: 10 });

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<LedgerEntry | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm<LedgerFormValues>();

  const listQuery = useQuery({
    queryKey: ["platform-ledger", queryParams],
    queryFn: ({ signal }) => {
      const sp = new URLSearchParams({
        page: String(queryParams.page),
        pageSize: String(queryParams.pageSize),
      });
      if (queryParams.search) sp.set("search", queryParams.search);
      if (queryParams.entryType) sp.set("entryType", queryParams.entryType);
      return api<LedgerResponse>(`/platform/ledger?${sp.toString()}`, { signal });
    },
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ entryType: "INCOME" });
    setDrawerOpen(true);
  };

  const openEdit = (record: LedgerEntry) => {
    setEditing(record);
    form.setFieldsValue({
      title: record.title,
      entryType: record.entryType,
      amount: Number(record.amount),
    });
    setDrawerOpen(true);
  };

  const handleSubmit = async (values: LedgerFormValues) => {
    setSubmitting(true);
    try {
      if (editing) {
        await mutate<LedgerEntry>(`/platform/ledger/${editing.id}`, "PUT", {
          title: values.title.trim(),
          entryType: values.entryType,
          amount: values.amount,
          version: editing.version,
        });
        message.success(isZh ? "台账已更新（服务端时间戳已刷新）" : "Ledger entry updated");
      } else {
        await mutate<LedgerEntry>("/platform/ledger", "POST", {
          title: values.title.trim(),
          entryType: values.entryType,
          amount: values.amount,
        });
        message.success(isZh ? "台账已新增" : "Ledger entry created");
      }
      setDrawerOpen(false);
      await client.invalidateQueries({ queryKey: ["platform-ledger"] });
    } catch {
      message.error(isZh ? "保存失败，请检查输入或权限" : "Failed to save entry");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await mutate<void>(`/platform/ledger/${id}`, "DELETE");
      message.success(isZh ? "台账已删除" : "Ledger entry deleted");
      await client.invalidateQueries({ queryKey: ["platform-ledger"] });
    } catch {
      message.error(isZh ? "删除失败，请检查权限" : "Failed to delete entry");
    }
  };

  const columns: ColumnsType<LedgerEntry> = [
    {
      title: isZh ? "序号" : "#",
      width: 68,
      render: (_, __, index) => (queryParams.page - 1) * queryParams.pageSize + index + 1,
    },
    {
      title: isZh ? "标题" : "Title",
      dataIndex: "title",
      ellipsis: true,
    },
    {
      title: isZh ? "类型" : "Type",
      dataIndex: "entryType",
      width: 96,
      render: (value: EntryType) => (
        <Tag color={value === "INCOME" ? "success" : "error"}>
          {value === "INCOME" ? (isZh ? "收入" : "Income") : isZh ? "支出" : "Expense"}
        </Tag>
      ),
    },
    {
      title: isZh ? "金额" : "Amount",
      dataIndex: "amount",
      width: 150,
      align: "right",
      render: (value: number, row) => (
        <Typography.Text
          style={{
            fontVariantNumeric: "tabular-nums",
            color: row.entryType === "INCOME" ? "#52c41a" : "#ff4d4f",
          }}
        >
          {row.entryType === "INCOME" ? "+" : "-"}
          {formatCurrency(value)}
        </Typography.Text>
      ),
    },
    {
      title: isZh ? "创建人" : "Created by",
      dataIndex: "createdByName",
      width: 120,
      render: (val: string) => val || "—",
    },
    {
      title: isZh ? "创建时间（服务端）" : "Created at (Server)",
      dataIndex: "createdAt",
      width: 190,
      render: (value: string) => formatDateTime(value, locale),
    },
    {
      title: isZh ? "更新时间（服务端）" : "Updated at (Server)",
      dataIndex: "updatedAt",
      width: 190,
      render: (value: string) => formatDateTime(value, locale),
    },
    ...(canUpdate || canDelete
      ? [
          {
            title: isZh ? "操作" : "Actions",
            key: "actions",
            width: 130,
            render: (_: unknown, record: LedgerEntry) => (
              <Space size="small">
                {canUpdate && (
                  <Button type="link" size="small" style={{ padding: 0 }} onClick={() => openEdit(record)}>
                    {isZh ? "编辑" : "Edit"}
                  </Button>
                )}
                {canDelete && (
                  <Popconfirm
                    title={isZh ? "确认删除这条台账吗？" : "Delete this ledger entry?"}
                    onConfirm={() => void handleDelete(record.id)}
                  >
                    <Button type="link" size="small" danger style={{ padding: 0 }}>
                      {isZh ? "删除" : "Delete"}
                    </Button>
                  </Popconfirm>
                )}
              </Space>
            ),
          },
        ]
      : []),
  ];

  const summary = listQuery.data?.summary ?? { totalIncome: 0, totalExpense: 0, balance: 0 };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title={isZh ? "收入合计" : "Total Income"}
              value={summary.totalIncome}
              precision={2}
              prefix="¥"
              styles={{ content: { color: "#52c41a" } }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title={isZh ? "支出合计" : "Total Expense"}
              value={summary.totalExpense}
              precision={2}
              prefix="¥"
              styles={{ content: { color: "#ff4d4f" } }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title={isZh ? "净结余" : "Net Balance"}
              value={summary.balance}
              precision={2}
              prefix="¥"
            />
          </Card>
        </Col>
      </Row>

      <Card size="small">
        <Space wrap style={{ width: "100%", justifyContent: "space-between" }}>
          <Space wrap>
            <Input
              allowClear
              style={{ width: 220 }}
              placeholder={isZh ? "搜索标题" : "Search title"}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onPressEnter={() =>
                setQueryParams((prev) => ({
                  ...prev,
                  search: searchInput.trim(),
                  entryType: typeFilterInput,
                  page: 1,
                }))
              }
            />
            <Select
              style={{ width: 130 }}
              value={typeFilterInput}
              onChange={(val) => setTypeFilterInput(val)}
              options={[
                { value: "", label: isZh ? "全部类型" : "All types" },
                { value: "INCOME", label: isZh ? "收入" : "Income" },
                { value: "EXPENSE", label: isZh ? "支出" : "Expense" },
              ]}
            />
            <Button
              type="primary"
              onClick={() =>
                setQueryParams((prev) => ({
                  ...prev,
                  search: searchInput.trim(),
                  entryType: typeFilterInput,
                  page: 1,
                }))
              }
            >
              {isZh ? "查询" : "Search"}
            </Button>
            <Button
              onClick={() => {
                setSearchInput("");
                setTypeFilterInput("");
                setQueryParams({ search: "", entryType: "", page: 1, pageSize: 10 });
              }}
            >
              {isZh ? "重置" : "Reset"}
            </Button>
          </Space>

          {canCreate && (
            <Button type="primary" onClick={openCreate}>
              {isZh ? "新增台账" : "New Entry"}
            </Button>
          )}
        </Space>
      </Card>

      <Card size="small">
        <Table<LedgerEntry>
          rowKey="id"
          loading={listQuery.isLoading}
          columns={columns}
          dataSource={listQuery.data?.items ?? []}
          scroll={{ x: 960 }}
          pagination={{
            current: queryParams.page,
            pageSize: queryParams.pageSize,
            total: listQuery.data?.total ?? 0,
            showSizeChanger: true,
            showTotal: (total) => (isZh ? `共 ${total} 条` : `${total} items`),
            onChange: (page, pageSize) => setQueryParams((prev) => ({ ...prev, page, pageSize })),
          }}
        />
      </Card>

      <Drawer
        title={editing ? (isZh ? "编辑台账" : "Edit Entry") : isZh ? "新增台账" : "New Entry"}
        open={drawerOpen}
        width={440}
        onClose={() => setDrawerOpen(false)}
        destroyOnHidden
        extra={
          <Space>
            <Button onClick={() => setDrawerOpen(false)}>{isZh ? "取消" : "Cancel"}</Button>
            <Button type="primary" loading={submitting} onClick={() => form.submit()}>
              {isZh ? "保存" : "Save"}
            </Button>
          </Space>
        }
      >
        <Form<LedgerFormValues>
          form={form}
          layout="vertical"
          onFinish={(values) => void handleSubmit(values)}
          initialValues={{ entryType: "INCOME" }}
        >
          <Form.Item
            name="title"
            label={isZh ? "标题" : "Title"}
            rules={[
              { required: true, whitespace: true, message: isZh ? "请输入标题" : "Title is required" },
              { max: 200, message: isZh ? "最多 200 个字符" : "Max 200 characters" },
            ]}
          >
            <Input maxLength={200} placeholder={isZh ? "例如：客户回款 / 服务器续费" : "e.g. Client payment"} />
          </Form.Item>

          <Form.Item
            name="entryType"
            label={isZh ? "类型" : "Type"}
            rules={[{ required: true, message: isZh ? "请选择类型" : "Type is required" }]}
          >
            <Radio.Group>
              <Radio value="INCOME">{isZh ? "收入" : "Income"}</Radio>
              <Radio value="EXPENSE">{isZh ? "支出" : "Expense"}</Radio>
            </Radio.Group>
          </Form.Item>

          <Form.Item
            name="amount"
            label={isZh ? "金额（元）" : "Amount"}
            rules={[
              { required: true, message: isZh ? "请输入金额" : "Amount is required" },
              {
                validator: (_, val) =>
                  typeof val === "number" && val > 0
                    ? Promise.resolve()
                    : Promise.reject(new Error(isZh ? "金额必须大于 0" : "Amount must be > 0")),
              },
            ]}
          >
            <InputNumber
              style={{ width: "100%" }}
              min={0.01}
              precision={2}
              prefix="¥"
              placeholder="0.00"
            />
          </Form.Item>

          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {isZh
              ? "创建人、创建时间与更新时间均由服务端自动写入，前端无法伪造或篡改。"
              : "Creator and timestamps are assigned strictly by the server."}
          </Typography.Text>
        </Form>
      </Drawer>
    </Space>
  );
}
