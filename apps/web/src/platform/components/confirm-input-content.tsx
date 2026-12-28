"use client";

import { useState, type ReactNode } from "react";
import { Input, Space, Typography } from "antd";

export function isConfirmInputMatched(
  value: string,
  expectedText: string,
  { trim = true, caseSensitive = true }: { trim?: boolean; caseSensitive?: boolean } = {},
) {
  const actual = trim ? value.trim() : value;
  const expected = trim ? expectedText.trim() : expectedText;
  if (!expected) return false;
  return caseSensitive
    ? actual === expected
    : actual.toLowerCase() === expected.toLowerCase();
}

export function ConfirmInputContent({
  content,
  expectedText,
  prompt,
  placeholder,
  trim = true,
  caseSensitive = true,
  onMatchChange,
  onSubmit,
}: {
  content?: ReactNode;
  expectedText: string;
  prompt: ReactNode;
  placeholder: string;
  trim?: boolean;
  caseSensitive?: boolean;
  onMatchChange: (matched: boolean) => void;
  onSubmit: () => void;
}) {
  const [value, setValue] = useState("");
  const matched = isConfirmInputMatched(value, expectedText, { trim, caseSensitive });

  return (
    <Space orientation="vertical" size="small" className="w-full">
      {content}
      <Typography.Text>{prompt}</Typography.Text>
      <Input
        autoFocus
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          onMatchChange(isConfirmInputMatched(next, expectedText, { trim, caseSensitive }));
        }}
        onPressEnter={() => {
          if (matched) onSubmit();
        }}
      />
    </Space>
  );
}
